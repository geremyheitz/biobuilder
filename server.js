import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.use(express.json({ limit: '15mb' }));

const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const TTS_MODEL_NAME = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts';
const CHILD_COLLECTIONS = ['sections', 'interviews', 'ideas', 'outlineItems', 'comments'];
const MAX_PROJECT_MEMBERS = 50;
const ALLOWED_VOICES = new Set(['Aoede', 'Kore', 'Puck', 'Charon', 'Fenrir']);
const ttsCache = new Map();
const MAX_TTS_CACHE_ITEMS = 40;

function nowIso() {
  return new Date().toISOString();
}

function createId(prefix = '') {
  return `${prefix}${crypto.randomBytes(8).toString('hex')}`;
}

function safeString(value, maxLen = 2000, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

function safeStringArray(value, maxItems = 20, maxItemLen = 120) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string' && item.trim().length > 0)
    .slice(0, maxItems)
    .map((item) => item.trim().slice(0, maxItemLen));
}

function getNormalizedMemberIds(project) {
  const list = Array.isArray(project.memberIds) ? project.memberIds : [];
  const set = new Set([project.ownerId, ...list.filter((id) => typeof id === 'string' && id)]);
  return Array.from(set).slice(0, MAX_PROJECT_MEMBERS);
}

function isProjectMember(project, uid) {
  if (!project || !uid) return false;
  if (project.ownerId === uid) return true;
  return Array.isArray(project.memberIds) && project.memberIds.includes(uid);
}

function toneLabel(tone) {
  const map = {
    warm_memoir: 'Warm, intimate memoir with vivid sensory detail and emotional honesty',
    conversational: 'Natural, conversational, approachable storytelling voice',
    literary: 'Rich, reflective literary prose with lyrical cadence',
    journalistic: 'Clear, crisp, grounded narrative journalism',
    reflective: 'Thoughtful, contemplative, and deeply introspective',
  };
  return map[tone] || map.warm_memoir;
}

function povLabel(pov, subjectName) {
  if (pov === 'third_person') {
    return `Third-person biography about ${subjectName || 'the subject'} (using their name and appropriate pronouns)`;
  }
  return `First-person memoir written from ${subjectName || 'the narrator'}'s perspective ("I", "my", "we")`;
}

function scopeLabel(scope) {
  if (scope === 'period') return 'a particular period of life';
  if (scope === 'event') return 'a key life event or episode';
  return 'an entire life story';
}

async function commitBatchedUpdates(updates) {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const batch = adminDb.batch();
    for (const item of updates.slice(i, i + CHUNK_SIZE)) {
      batch.update(item.ref, item.data);
    }
    await batch.commit();
  }
}

async function syncMemberIdsToProjectChildren(projectId, memberIds) {
  const updates = [];
  for (const colName of CHILD_COLLECTIONS) {
    const snap = await adminDb
      .collection(colName)
      .where('projectId', '==', projectId)
      .get();
    for (const doc of snap.docs) {
      updates.push({ ref: doc.ref, data: { memberIds } });
    }
  }
  if (updates.length > 0) {
    await commitBatchedUpdates(updates);
  }
}

async function callGeminiJSON(systemInstruction, userPrompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.status = 503;
    throw err;
  }
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      temperature: 0.65,
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('The AI returned an empty response. Please try again.');
  }
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch (parseErr) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error(`Could not parse structured AI output: ${parseErr.message}`);
  }
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const token = header.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing authentication token.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.uid = decoded.uid;
    req.userName = safeString(decoded.name || (decoded.email ? decoded.email.split('@')[0] : ''), 120, 'Contributor');
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

async function loadProjectContext(projectId, uid, { requireOwner = false } = {}) {
  const projectSnap = await adminDb.collection('projects').doc(projectId).get();
  if (!projectSnap.exists) {
    const err = new Error('Project not found.');
    err.status = 404;
    throw err;
  }
  const project = { id: projectSnap.id, ...projectSnap.data() };
  if (requireOwner) {
    if (project.ownerId !== uid) {
      const err = new Error('Only the biography owner can perform this action.');
      err.status = 403;
      throw err;
    }
  } else if (!isProjectMember(project, uid)) {
    const err = new Error('You do not have access to this project.');
    err.status = 403;
    throw err;
  }

  const memberIds = getNormalizedMemberIds(project);

  const [sectionsSnap, interviewsSnap, ideasSnap, outlineSnap, commentsSnap] =
    await Promise.all([
      adminDb.collection('sections').where('projectId', '==', projectId).get(),
      adminDb.collection('interviews').where('projectId', '==', projectId).get(),
      adminDb.collection('ideas').where('projectId', '==', projectId).get(),
      adminDb.collection('outlineItems').where('projectId', '==', projectId).get(),
      adminDb.collection('comments').where('projectId', '==', projectId).get(),
    ]);

  const sections = sectionsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const interviews = interviewsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const ideas = ideasSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  const outlineItems = outlineSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const comments = commentsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  return { project, memberIds, sections, interviews, ideas, outlineItems, comments };
}

function summarizeContextForPrompt({ project, sections, interviews, ideas, outlineItems, comments }) {
  const membersList = project.members
    ? Object.values(project.members).map((m) => ({
        name: m.name,
        role: m.role,
        relationship: m.relationship,
      }))
    : [];

  return {
    project: {
      title: project.title,
      description: project.description,
      scope: scopeLabel(project.scope),
      scopeDescription: project.scopeDescription,
      subjectName: project.subjectName,
      subjectRelationship: project.subjectRelationship,
      pov: povLabel(project.pov, project.subjectName),
      tone: toneLabel(project.tone),
      collaborators: membersList,
    },
    sections: sections.map((s) => ({
      id: s.id,
      order: s.order,
      title: s.title,
      timeLabel: s.timeLabel,
      authorType: s.authorType,
      protectedFromDirectAiEdit: s.authorType === 'user',
      content: s.content,
    })),
    outlineItems: outlineItems.map((item) => ({
      id: item.id,
      kind: item.kind,
      title: item.title,
      dateLabel: item.dateLabel,
      summary: item.summary,
      people: item.people,
      sortOrder: item.sortOrder,
      relatedSectionIds: item.relatedSectionIds,
    })),
    queuedIdeas: ideas
      .filter((i) => i.status !== 'covered')
      .map((i) => ({
        id: i.id,
        category: i.category,
        title: i.title,
        timeHint: i.timeHint,
        notes: i.notes,
        status: i.status,
        suggestedBy: i.createdByName || '',
      })),
    openUserComments: comments
      .filter((c) => c.author === 'user' && c.status === 'open')
      .map((c) => ({
        id: c.id,
        targetType: c.targetType,
        targetId: c.targetId,
        category: c.category,
        excerpt: c.excerpt,
        body: c.body,
        commentBy: c.createdByName || '',
      })),
    recentInterviews: interviews.slice(-15).map((t) => ({
      id: t.id,
      questionType: t.questionType,
      question: t.question,
      answer: t.answer,
      answeredBy: t.answeredByName
        ? `${t.answeredByName}${t.answeredByRelationship ? ` (${t.answeredByRelationship})` : ''}`
        : '',
      status: t.status,
    })),
  };
}

async function replaceOutlineItems(ownerId, memberIds, projectId, rawItems, validSectionIds) {
  if (!Array.isArray(rawItems)) return;
  const existingSnap = await adminDb
    .collection('outlineItems')
    .where('projectId', '==', projectId)
    .get();

  const batch = adminDb.batch();
  for (const doc of existingSnap.docs) {
    batch.delete(doc.ref);
  }

  const ts = nowIso();
  const validKinds = new Set(['period', 'event', 'person']);
  rawItems.slice(0, 60).forEach((item, idx) => {
    const kind = validKinds.has(item.kind) ? item.kind : 'event';
    const title = safeString(item.title, 200);
    if (!title) return;
    const ref = adminDb.collection('outlineItems').doc();
    const linked = Array.isArray(item.relatedSectionIds)
      ? item.relatedSectionIds.filter((sid) => validSectionIds.has(sid)).slice(0, 20)
      : [];
    batch.set(ref, {
      ownerId,
      memberIds,
      projectId,
      kind,
      title,
      summary: safeString(item.summary, 1500),
      dateLabel: safeString(item.dateLabel, 120),
      sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : (idx + 1) * 10,
      people: safeStringArray(item.people, 30, 80),
      relatedSectionIds: linked,
      createdAt: ts,
      updatedAt: ts,
    });
  });

  await batch.commit();
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

function privateAccessRef(projectId) {
  return adminDb.collection('projects').doc(projectId).collection('private').doc('access');
}

// Idempotent non-destructive backfill for existing single-author projects & child docs
app.post('/api/projects/backfill', requireAuth, async (req, res) => {
  try {
    const projectsSnap = await adminDb
      .collection('projects')
      .where('ownerId', '==', req.uid)
      .get();

    const updates = [];
    let migratedProjects = 0;
    const ts = nowIso();

    for (const pDoc of projectsSnap.docs) {
      const p = pDoc.data();
      const memberIds = getNormalizedMemberIds(p);
      const existingMembers = p.members && typeof p.members === 'object' ? { ...p.members } : {};

      const ownerName =
        safeString(existingMembers[p.ownerId]?.name, 120) || req.userName || 'Author';
      const ownerRel =
        safeString(existingMembers[p.ownerId]?.relationship, 80) ||
        (p.subjectRelationship === 'Myself' ? 'Subject & Author' : 'Biography Owner');

      let projectNeedsUpdate = false;
      if (!Array.isArray(p.memberIds) || !p.memberIds.includes(p.ownerId)) {
        projectNeedsUpdate = true;
      }
      if (
        !existingMembers[p.ownerId] ||
        !existingMembers[p.ownerId].name ||
        !existingMembers[p.ownerId].relationship
      ) {
        existingMembers[p.ownerId] = {
          name: ownerName,
          role: 'owner',
          relationship: ownerRel,
          joinedAt: existingMembers[p.ownerId]?.joinedAt || p.createdAt || ts,
        };
        projectNeedsUpdate = true;
      }

      const hasLegacySecretsOnProject =
        'shareId' in p || 'inviteId' in p || 'invitesEnabled' in p;
      if (hasLegacySecretsOnProject) {
        projectNeedsUpdate = true;
      }

      // Ensure owner-only private/access doc exists and preserves any legacy shareId/inviteId
      const accessRef = privateAccessRef(pDoc.id);
      const accessSnap = await accessRef.get();
      if (!accessSnap.exists || hasLegacySecretsOnProject) {
        const curAccess = accessSnap.exists ? accessSnap.data() : {};
        await accessRef.set(
          {
            isShared:
              typeof curAccess.isShared === 'boolean'
                ? curAccess.isShared
                : Boolean(p.isShared),
            shareId:
              typeof curAccess.shareId === 'string' && curAccess.shareId
                ? curAccess.shareId
                : typeof p.shareId === 'string'
                ? p.shareId
                : '',
            invitesEnabled:
              typeof curAccess.invitesEnabled === 'boolean'
                ? curAccess.invitesEnabled
                : Boolean(p.invitesEnabled),
            inviteId:
              typeof curAccess.inviteId === 'string' && curAccess.inviteId
                ? curAccess.inviteId
                : typeof p.inviteId === 'string'
                ? p.inviteId
                : '',
            updatedAt: ts,
          },
          { merge: true }
        );
      }

      if (projectNeedsUpdate) {
        migratedProjects += 1;
        const patch = {
          memberIds,
          members: existingMembers,
        };
        if ('shareId' in p) patch.shareId = FieldValue.delete();
        if ('inviteId' in p) patch.inviteId = FieldValue.delete();
        if ('invitesEnabled' in p) patch.invitesEnabled = FieldValue.delete();
        updates.push({ ref: pDoc.ref, data: patch });
      }

      // Backfill child docs so memberIds and attribution fields exist cleanly
      for (const colName of CHILD_COLLECTIONS) {
        const snap = await adminDb
          .collection(colName)
          .where('projectId', '==', pDoc.id)
          .get();

        for (const cDoc of snap.docs) {
          const d = cDoc.data();
          const patch = {};
          if (!Array.isArray(d.memberIds) || !d.memberIds.includes(p.ownerId)) {
            patch.memberIds = memberIds;
          }
          if (colName === 'interviews') {
            if (typeof d.answeredByUid !== 'string') {
              patch.answeredByUid =
                d.status === 'answered' || d.status === 'incorporated' ? p.ownerId : '';
            }
            if (typeof d.answeredByName !== 'string') {
              patch.answeredByName =
                d.status === 'answered' || d.status === 'incorporated' ? ownerName : '';
            }
            if (typeof d.answeredByRelationship !== 'string') {
              patch.answeredByRelationship =
                d.status === 'answered' || d.status === 'incorporated' ? ownerRel : '';
            }
          }
          if (colName === 'ideas') {
            if (typeof d.createdByUid !== 'string') patch.createdByUid = p.ownerId;
            if (typeof d.createdByName !== 'string') patch.createdByName = ownerName;
          }
          if (colName === 'comments') {
            if (typeof d.createdByUid !== 'string') {
              patch.createdByUid = d.author === 'ai' ? '' : p.ownerId;
            }
            if (typeof d.createdByName !== 'string') {
              patch.createdByName = d.author === 'ai' ? 'AI Editor' : ownerName;
            }
          }

          if (Object.keys(patch).length > 0) {
            updates.push({ ref: cDoc.ref, data: patch });
          }
        }
      }
    }

    if (updates.length > 0) {
      await commitBatchedUpdates(updates);
    }

    return res.json({ ok: true, migratedProjects, updatedDocs: updates.length });
  } catch (err) {
    console.error('Error in /api/projects/backfill:', err);
    return res.status(500).json({ error: 'Could not migrate existing projects.' });
  }
});

// Public read-only shared story endpoint (serves only safe manuscript & outline fields)
// Verifies shareId against owner-only private/access document (never exposed to contributors)
app.get('/api/shared/:shareId', async (req, res) => {
  const shareId = safeString(req.params.shareId, 64);
  const sepIndex = shareId.lastIndexOf('_');
  if (!shareId || sepIndex <= 0 || shareId.length < 16) {
    return res.status(404).json({ error: 'Shared story not found.' });
  }
  const projectId = shareId.slice(0, sepIndex);
  try {
    const [projectDoc, accessDoc] = await Promise.all([
      adminDb.collection('projects').doc(projectId).get(),
      privateAccessRef(projectId).get(),
    ]);
    if (!projectDoc.exists) {
      return res.status(404).json({ error: 'This story is private or no longer shared.' });
    }

    const p = projectDoc.data();
    const access = accessDoc.exists ? accessDoc.data() : null;
    const validViaAccess =
      access && access.isShared === true && access.shareId === shareId;
    const validViaLegacy =
      !access && p && p.isShared === true && p.shareId === shareId;

    if (!p || (!validViaAccess && !validViaLegacy)) {
      return res.status(404).json({ error: 'This story is private or no longer shared.' });
    }

    const [sectionsSnap, outlineSnap] = await Promise.all([
      adminDb.collection('sections').where('projectId', '==', projectDoc.id).get(),
      adminDb.collection('outlineItems').where('projectId', '==', projectDoc.id).get(),
    ]);

    const sections = sectionsSnap.docs
      .map((d) => {
        const s = d.data();
        return {
          id: d.id,
          title: s.title,
          content: s.content,
          order: s.order ?? 0,
          timeLabel: s.timeLabel || '',
        };
      })
      .sort((a, b) => a.order - b.order);

    const outlineItems = outlineSnap.docs
      .map((d) => {
        const item = d.data();
        return {
          id: d.id,
          kind: item.kind,
          title: item.title,
          summary: item.summary,
          dateLabel: item.dateLabel || '',
          sortOrder: item.sortOrder ?? 0,
          people: item.people || [],
          relatedSectionIds: item.relatedSectionIds || [],
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);

    return res.json({
      story: {
        title: p.title,
        description: p.description,
        scope: p.scope,
        scopeDescription: p.scopeDescription,
        subjectName: p.subjectName,
        pov: p.pov,
        tone: p.tone,
        updatedAt: p.updatedAt,
      },
      sections,
      outlineItems,
    });
  } catch (err) {
    console.error('Error loading shared story:', err);
    return res.status(500).json({ error: 'Unable to load shared story right now.' });
  }
});

// Server-managed sharing toggle & collision-proof shareId generation (Owner-only, stored in private/access)
app.post('/api/projects/:projectId/sharing', requireAuth, async (req, res) => {
  const projectId = safeString(req.params.projectId, 128);
  const regenerate = Boolean(req.body?.regenerate);
  const requestedShared =
    typeof req.body?.isShared === 'boolean' ? req.body.isShared : undefined;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required.' });
  }

  try {
    const projRef = adminDb.collection('projects').doc(projectId);
    const accessRef = privateAccessRef(projectId);
    const [projSnap, accessSnap] = await Promise.all([projRef.get(), accessRef.get()]);
    if (!projSnap.exists) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    const data = projSnap.data();
    if (!data || data.ownerId !== req.uid) {
      return res.status(403).json({ error: 'Only the biography owner can manage sharing.' });
    }

    const cur = accessSnap.exists ? accessSnap.data() : {};
    const currentShareId = typeof cur.shareId === 'string' ? cur.shareId : '';
    const nextIsShared =
      requestedShared !== undefined ? requestedShared : Boolean(cur.isShared ?? data.isShared);
    const hasValidExisting =
      currentShareId.startsWith(`${projectId}_`) &&
      currentShareId.length >= projectId.length + 17;

    const nextShareId =
      regenerate || (nextIsShared && !hasValidExisting)
        ? `${projectId}_${crypto.randomBytes(12).toString('hex')}`
        : currentShareId;

    const ts = nowIso();
    const batch = adminDb.batch();
    batch.set(
      accessRef,
      {
        isShared: nextIsShared,
        shareId: nextShareId,
        invitesEnabled: Boolean(cur.invitesEnabled),
        inviteId: typeof cur.inviteId === 'string' ? cur.inviteId : '',
        updatedAt: ts,
      },
      { merge: true }
    );
    batch.update(projRef, {
      isShared: nextIsShared,
      updatedAt: ts,
    });
    await batch.commit();

    return res.json({ isShared: nextIsShared, shareId: nextShareId });
  } catch (err) {
    console.error('Error updating project sharing:', err);
    return res.status(500).json({ error: 'Could not update sharing settings.' });
  }
});

// Server-managed collaborator invite link toggle & regeneration (Owner-only, stored in private/access)
app.post('/api/projects/:projectId/invites', requireAuth, async (req, res) => {
  const projectId = safeString(req.params.projectId, 128);
  const regenerate = Boolean(req.body?.regenerate);
  const requestedEnabled =
    typeof req.body?.invitesEnabled === 'boolean' ? req.body.invitesEnabled : undefined;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required.' });
  }

  try {
    const projRef = adminDb.collection('projects').doc(projectId);
    const accessRef = privateAccessRef(projectId);
    const [projSnap, accessSnap] = await Promise.all([projRef.get(), accessRef.get()]);
    if (!projSnap.exists) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    const data = projSnap.data();
    if (!data || data.ownerId !== req.uid) {
      return res.status(403).json({ error: 'Only the biography owner can manage collaborator invites.' });
    }

    const cur = accessSnap.exists ? accessSnap.data() : {};
    const currentInviteId = typeof cur.inviteId === 'string' ? cur.inviteId : '';
    const nextEnabled =
      requestedEnabled !== undefined ? requestedEnabled : Boolean(cur.invitesEnabled);
    const hasValidExisting =
      currentInviteId.startsWith(`${projectId}_`) &&
      currentInviteId.length >= projectId.length + 17;

    const nextInviteId =
      regenerate || (nextEnabled && !hasValidExisting)
        ? `${projectId}_${crypto.randomBytes(12).toString('hex')}`
        : currentInviteId;

    const ts = nowIso();
    await accessRef.set(
      {
        isShared: Boolean(cur.isShared ?? data.isShared),
        shareId: typeof cur.shareId === 'string' ? cur.shareId : '',
        invitesEnabled: nextEnabled,
        inviteId: nextInviteId,
        updatedAt: ts,
      },
      { merge: true }
    );

    return res.json({ invitesEnabled: nextEnabled, inviteId: nextInviteId });
  } catch (err) {
    console.error('Error updating collaborator invites:', err);
    return res.status(500).json({ error: 'Could not update invite settings.' });
  }
});

// Public non-PII invite preview for /invite/:inviteId (verified against private/access)
app.get('/api/invites/:inviteId', async (req, res) => {
  const inviteId = safeString(req.params.inviteId, 64);
  const sepIndex = inviteId.lastIndexOf('_');
  if (!inviteId || sepIndex <= 0 || inviteId.length < 16) {
    return res.status(404).json({ error: 'This collaborator invite link is invalid.' });
  }
  const projectId = inviteId.slice(0, sepIndex);
  try {
    const [projSnap, accessSnap] = await Promise.all([
      adminDb.collection('projects').doc(projectId).get(),
      privateAccessRef(projectId).get(),
    ]);
    if (!projSnap.exists || !accessSnap.exists) {
      return res.status(404).json({ error: 'This collaborator invite link is no longer active.' });
    }
    const p = projSnap.data();
    const access = accessSnap.data();
    if (!p || !access || access.invitesEnabled !== true || access.inviteId !== inviteId) {
      return res.status(404).json({ error: 'This collaborator invite link is disabled or expired.' });
    }

    const ownerInfo = p.members?.[p.ownerId];
    return res.json({
      projectTitle: p.title,
      description: p.description || '',
      subjectName: p.subjectName,
      scope: p.scope,
      ownerName: ownerInfo?.name || 'The biography owner',
      memberCount: getNormalizedMemberIds(p).length,
    });
  } catch (err) {
    console.error('Error loading invite preview:', err);
    return res.status(500).json({ error: 'Unable to load invitation details.' });
  }
});

// Accept an invite link and join project as a Contributor (verified against private/access)
app.post('/api/invites/:inviteId/join', requireAuth, async (req, res) => {
  const inviteId = safeString(req.params.inviteId, 64);
  const relationship = safeString(req.body?.relationship, 80, 'Contributor') || 'Contributor';
  const displayName = safeString(req.body?.name, 120, req.userName || 'Contributor') || 'Contributor';
  const sepIndex = inviteId.lastIndexOf('_');
  if (!inviteId || sepIndex <= 0 || inviteId.length < 16) {
    return res.status(404).json({ error: 'This collaborator invite link is invalid.' });
  }
  const projectId = inviteId.slice(0, sepIndex);

  try {
    const ref = adminDb.collection('projects').doc(projectId);
    const [snap, accessSnap] = await Promise.all([ref.get(), privateAccessRef(projectId).get()]);
    if (!snap.exists || !accessSnap.exists) {
      return res.status(404).json({ error: 'This biography project no longer exists.' });
    }
    const p = snap.data();
    const access = accessSnap.data();
    if (!p || !access || access.invitesEnabled !== true || access.inviteId !== inviteId) {
      return res.status(403).json({ error: 'This collaborator invite link is no longer active.' });
    }

    if (p.ownerId === req.uid) {
      return res.json({ projectId, role: 'owner', alreadyMember: true });
    }

    const existingMemberIds = getNormalizedMemberIds(p);
    const alreadyMember = existingMemberIds.includes(req.uid);

    if (!alreadyMember && existingMemberIds.length >= MAX_PROJECT_MEMBERS) {
      return res.status(400).json({ error: 'This biography has reached its contributor limit.' });
    }

    const nextMemberIds = alreadyMember
      ? existingMemberIds
      : [...existingMemberIds, req.uid];

    const ts = nowIso();
    const existingMembers = p.members && typeof p.members === 'object' ? { ...p.members } : {};
    existingMembers[req.uid] = {
      name: displayName,
      role: 'contributor',
      relationship,
      joinedAt: existingMembers[req.uid]?.joinedAt || ts,
    };

    await ref.update({
      memberIds: nextMemberIds,
      members: existingMembers,
      updatedAt: ts,
    });

    await syncMemberIdsToProjectChildren(projectId, nextMemberIds);

    return res.json({ projectId, role: 'contributor', alreadyMember });
  } catch (err) {
    console.error('Error joining project via invite:', err);
    return res.status(500).json({ error: 'Could not join this biography right now.' });
  }
});

// Remove a collaborator (Owner can remove any collaborator & auto-rotates inviteId; collaborator can leave)
app.delete('/api/projects/:projectId/members/:memberUid', requireAuth, async (req, res) => {
  const projectId = safeString(req.params.projectId, 128);
  const memberUid = safeString(req.params.memberUid, 128);
  if (!projectId || !memberUid) {
    return res.status(400).json({ error: 'projectId and memberUid are required.' });
  }

  try {
    const ref = adminDb.collection('projects').doc(projectId);
    const accessRef = privateAccessRef(projectId);
    const [snap, accessSnap] = await Promise.all([ref.get(), accessRef.get()]);
    if (!snap.exists) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    const p = snap.data();
    if (!p) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    if (memberUid === p.ownerId) {
      return res.status(400).json({ error: 'The project owner cannot be removed.' });
    }
    if (req.uid !== p.ownerId && req.uid !== memberUid) {
      return res.status(403).json({ error: 'Only the biography owner can remove other collaborators.' });
    }

    const ts = nowIso();
    const nextMemberIds = getNormalizedMemberIds(p).filter((id) => id !== memberUid);
    const nextMembers = p.members && typeof p.members === 'object' ? { ...p.members } : {};
    delete nextMembers[memberUid];

    const batch = adminDb.batch();
    batch.update(ref, {
      memberIds: nextMemberIds,
      members: nextMembers,
      updatedAt: ts,
    });

    // When owner removes a contributor, rotate inviteId so the old invite link cannot re-admit them
    if (req.uid === p.ownerId && accessSnap.exists) {
      const access = accessSnap.data();
      if (access && access.invitesEnabled) {
        batch.update(accessRef, {
          inviteId: `${projectId}_${crypto.randomBytes(12).toString('hex')}`,
          updatedAt: ts,
        });
      }
    }
    await batch.commit();

    await syncMemberIdsToProjectChildren(projectId, nextMemberIds);

    return res.json({ ok: true, memberIds: nextMemberIds });
  } catch (err) {
    console.error('Error removing collaborator:', err);
    return res.status(500).json({ error: 'Could not remove collaborator.' });
  }
});

// 1. Ask the next AI interview question (Owner OR invited Contributor)
app.post('/api/ai/next-question', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  const focusIdeaId = safeString(req.body?.focusIdeaId, 128);
  const focusCommentId = safeString(req.body?.focusCommentId, 128);
  const skipTurnId = safeString(req.body?.skipTurnId, 128);

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required.' });
  }

  try {
    const ctx = await loadProjectContext(projectId, req.uid, { requireOwner: false });
    const ts = nowIso();

    if (skipTurnId) {
      const targetTurn = ctx.interviews.find((t) => t.id === skipTurnId);
      if (targetTurn && targetTurn.status === 'pending') {
        await adminDb.collection('interviews').doc(skipTurnId).update({
          status: 'skipped',
          updatedAt: ts,
        });
        targetTurn.status = 'skipped';
      }
    }

    const existingPending = ctx.interviews.find((t) => t.status === 'pending');
    if (existingPending && !focusIdeaId && !focusCommentId && !skipTurnId) {
      return res.json({ turn: existingPending });
    }

    if (existingPending && (focusIdeaId || focusCommentId)) {
      await adminDb.collection('interviews').doc(existingPending.id).update({
        status: 'skipped',
        updatedAt: ts,
      });
    }

    const focusIdea = focusIdeaId
      ? ctx.ideas.find((i) => i.id === focusIdeaId)
      : null;
    const focusComment = focusCommentId
      ? ctx.comments.find((c) => c.id === focusCommentId)
      : null;

    const callerMember = ctx.project.members?.[req.uid];
    const callerDesc = callerMember
      ? `${callerMember.name} (${callerMember.role === 'owner' ? 'Biography Owner' : callerMember.relationship || 'Contributor'})`
      : req.userName;

    const systemInstruction = `You are a warm, perceptive, world-class biographical interviewer helping an author and invited family/friends craft a life story.
Ask ONE clear, evocative, open-ended question at a time. Never ask multiple stacked questions in one turn.
Balance four roles across the interview:
1. "detail": Draw out vivid memories, scenes, sensory details, turning points, motivations, and important people.
2. "clarify": Gently verify dates, chronology, relationships, assumptions, or differing recollections between contributors.
3. "idea_followup": Explore an item from the Idea Bank.
4. "review_followup": Clarify an open review or outline comment.

Never repeat a question that was already asked or skipped. Keep questions concise (1-3 sentences), warm, and tailored to the biography's scope, subject, and who is currently answering (${callerDesc}).

Return JSON with this exact shape:
{
  "question": "string",
  "questionType": "detail" | "clarify" | "idea_followup" | "review_followup",
  "relatedIdeaId": "string (idea id if exploring one, else empty string)",
  "relatedCommentId": "string (comment id if clarifying one, else empty string)"
}`;

    const summary = summarizeContextForPrompt(ctx);
    let directive = `Choose the most natural, engaging next interview question for ${callerDesc} based on the story so far, timeline gaps, queued ideas, or open review comments.`;
    if (focusIdea) {
      directive = `${callerDesc} explicitly asked to explore this Idea Bank item next: ${JSON.stringify(focusIdea)}. Ask an engaging "idea_followup" question about it and set relatedIdeaId to "${focusIdea.id}".`;
    } else if (focusComment) {
      directive = `${callerDesc} explicitly asked to clarify this Review/Outline comment in interview mode: ${JSON.stringify(focusComment)}. Ask a helpful "review_followup" question to get the details needed to resolve it, and set relatedCommentId to "${focusComment.id}".`;
    } else if (ctx.interviews.length === 0) {
      directive = `This is the very first question of the biography interview. Welcome the subject's story warmly and ask a grounded, inspiring opening question suited to the chosen scope (${summary.project.scope}).`;
    }

    const aiResult = await callGeminiJSON(
      systemInstruction,
      `Context:\n${JSON.stringify(summary, null, 2)}\n\nDirective:\n${directive}`
    );

    const validTypes = new Set(['detail', 'clarify', 'idea_followup', 'review_followup']);
    const questionType = validTypes.has(aiResult.questionType)
      ? aiResult.questionType
      : focusIdea
      ? 'idea_followup'
      : focusComment
      ? 'review_followup'
      : 'detail';

    const relatedIdeaId = safeString(
      aiResult.relatedIdeaId || (focusIdea ? focusIdea.id : ''),
      64
    );
    const relatedCommentId = safeString(
      aiResult.relatedCommentId || (focusComment ? focusComment.id : ''),
      64
    );

    const nextOrder =
      ctx.interviews.reduce((max, t) => Math.max(max, t.order ?? 0), 0) + 1;

    const newTurnData = {
      ownerId: ctx.project.ownerId,
      memberIds: ctx.memberIds,
      projectId,
      question: safeString(
        aiResult.question,
        2000,
        'What memory from this chapter of the story stands out most vividly when you look back?'
      ),
      questionType,
      answer: '',
      answeredByUid: '',
      answeredByName: '',
      answeredByRelationship: '',
      status: 'pending',
      relatedIdeaId,
      relatedCommentId,
      batchId: '',
      order: nextOrder,
      createdAt: ts,
      updatedAt: ts,
    };

    const ref = await adminDb.collection('interviews').add(newTurnData);

    if (relatedIdeaId) {
      const matchedIdea = ctx.ideas.find((i) => i.id === relatedIdeaId);
      if (matchedIdea && matchedIdea.status === 'queued') {
        await adminDb.collection('ideas').doc(relatedIdeaId).update({
          status: 'exploring',
          updatedAt: ts,
        });
      }
    }

    return res.json({ turn: { id: ref.id, ...newTurnData } });
  } catch (err) {
    console.error('Error in /api/ai/next-question:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Failed to generate the next question.' });
  }
});

// 2. Draft/update story sections + sync outline from answered interview turns (Owner-only)
app.post('/api/ai/generate-story', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required.' });
  }

  try {
    const ctx = await loadProjectContext(projectId, req.uid, { requireOwner: true });
    const pendingTurns = ctx.interviews.filter(
      (t) => t.status === 'answered' && t.answer && t.answer.trim().length > 0
    );

    if (pendingTurns.length === 0) {
      return res
        .status(400)
        .json({ error: 'Answer at least one interview question before updating the story.' });
    }

    const systemInstruction = `You are a master biographer collaborating with an author and their invited family/friends.
Your job is to weave newly answered interview questions into rich, publication-quality biography prose AND keep the visual Outline timeline 100% internally consistent with the full story.

CRITICAL RULES:
1. NEVER invent major life facts not supported by the project description or interview answers. Stay deeply faithful to the biography's perspective (${povLabel(ctx.project.pov, ctx.project.subjectName)}) and tone (${toneLabel(ctx.project.tone)}).
   Notice who answered each interview question (answeredBy). When family or friends share recollections, integrate them naturally and respectfully—and if two contributors remember a date or detail differently, note the discrepancy thoughtfully rather than silently guessing.
2. ABSOLUTE PROTECTION FOR MANUALLY WRITTEN SECTIONS: Any existing section where "authorType" is "user" (protectedFromDirectAiEdit: true) MUST NOT be modified or overwritten. Do NOT include any "user" section ID in "sectionUpdates".
   Instead, if you notice a factual inconsistency between a "user" section and the new interview answers, or a prose suggestion that could help, add an entry in "aiCommentsOnUserSections".
3. You may either create 1-2 new AI sections (in "newSections") and/or refine existing "ai" sections (in "sectionUpdates") so the narrative flows naturally in chronological or thematic order.
4. Return a complete, refreshed "outlineItems" array covering EVERY important period, event, and person present across ALL sections (both existing sections, user-written sections, and your new/updated sections).
   - Use fuzzy/approximate date labels when exact dates aren't known (e.g. "Early Childhood", "Summer 1998", "College Years").
   - Assign increasing "sortOrder" integers (10, 20, 30...) in chronological order.
   - Include "relatedSectionKeys" referencing existing section IDs OR tempKey strings from your "newSections".

Return JSON with this exact schema:
{
  "summaryOfChanges": "1-2 sentence warm summary of what was added or updated",
  "newSections": [
    {
      "tempKey": "new_1",
      "title": "Chapter or section title",
      "timeLabel": "Fuzzy or exact date label",
      "order": 10,
      "content": "Multi-paragraph narrative prose separated by blank lines"
    }
  ],
  "sectionUpdates": [
    {
      "id": "existing_ai_section_id_only",
      "title": "Updated title",
      "timeLabel": "Updated time label",
      "order": 10,
      "content": "Updated full prose for this AI section"
    }
  ],
  "outlineItems": [
    {
      "kind": "period" | "event" | "person",
      "title": "Label",
      "summary": "1-2 sentence high-level summary",
      "dateLabel": "Fuzzy or exact date label (or role/era for a person)",
      "sortOrder": 10,
      "people": ["Person Name"],
      "relatedSectionKeys": ["existing_section_id_or_tempKey"]
    }
  ],
  "aiCommentsOnUserSections": [
    {
      "sectionId": "existing_user_section_id",
      "category": "ai_consistency" | "ai_prose",
      "excerpt": "short quoted snippet from the user section",
      "body": "Respectful, constructive note explaining the inconsistency or prose opportunity",
      "suggestedText": "Optional revised phrasing"
    }
  ],
  "coveredIdeaIds": ["idea_id"]
}`;

    const summary = summarizeContextForPrompt(ctx);
    const aiResult = await callGeminiJSON(
      systemInstruction,
      `Project & Story Context:\n${JSON.stringify(summary, null, 2)}\n\nNewly Answered Interview Questions to Incorporate:\n${JSON.stringify(
        pendingTurns.map((t) => ({
          id: t.id,
          question: t.question,
          answer: t.answer,
          answeredBy: t.answeredByName
            ? `${t.answeredByName}${t.answeredByRelationship ? ` (${t.answeredByRelationship})` : ''}`
            : 'Author',
          relatedIdeaId: t.relatedIdeaId,
          relatedCommentId: t.relatedCommentId,
        })),
        null,
        2
      )}`
    );

    const ts = nowIso();
    const batchId = createId('batch_');
    const existingMap = new Map(ctx.sections.map((s) => [s.id, s]));
    const tempKeyToRealId = new Map();
    const touchedSectionIds = [];

    const writeBatch = adminDb.batch();

    if (Array.isArray(aiResult.sectionUpdates)) {
      for (const upd of aiResult.sectionUpdates) {
        const existing = existingMap.get(upd.id);
        if (!existing) continue;
        if (existing.authorType === 'user') {
          const commentRef = adminDb.collection('comments').doc();
          writeBatch.set(commentRef, {
            ownerId: ctx.project.ownerId,
            memberIds: ctx.memberIds,
            projectId,
            createdByUid: '',
            createdByName: 'AI Editor',
            targetType: 'section',
            targetId: existing.id,
            author: 'ai',
            category: 'ai_consistency',
            excerpt: safeString(existing.content, 160),
            body: 'New interview details relate to this section you wrote. Because this section is protected in your own words, review whether you want to incorporate the new details or use "Rewrite with AI".',
            suggestedText: safeString(upd.content, 4000),
            status: 'open',
            resolutionNote: '',
            createdAt: ts,
            updatedAt: ts,
          });
          continue;
        }
        const nextContent = safeString(upd.content, 20000);
        if (!nextContent) continue;
        writeBatch.update(adminDb.collection('sections').doc(existing.id), {
          title: safeString(upd.title, 200, existing.title),
          timeLabel: safeString(upd.timeLabel, 120, existing.timeLabel),
          order: typeof upd.order === 'number' ? upd.order : existing.order,
          content: nextContent,
          memberIds: ctx.memberIds,
          sourceBatchId: batchId,
          updatedAt: ts,
        });
        touchedSectionIds.push(existing.id);
      }
    }

    let maxOrder = ctx.sections.reduce((m, s) => Math.max(m, s.order ?? 0), 0);
    if (Array.isArray(aiResult.newSections)) {
      for (const sec of aiResult.newSections.slice(0, 4)) {
        const content = safeString(sec.content, 20000);
        const title = safeString(sec.title, 200);
        if (!content || !title) continue;
        const ref = adminDb.collection('sections').doc();
        maxOrder += 10;
        const order = typeof sec.order === 'number' ? sec.order : maxOrder;
        writeBatch.set(ref, {
          ownerId: ctx.project.ownerId,
          memberIds: ctx.memberIds,
          projectId,
          title,
          content,
          order,
          timeLabel: safeString(sec.timeLabel, 120),
          authorType: 'ai',
          sourceBatchId: batchId,
          createdAt: ts,
          updatedAt: ts,
        });
        if (sec.tempKey) {
          tempKeyToRealId.set(sec.tempKey, ref.id);
        }
        touchedSectionIds.push(ref.id);
      }
    }

    if (Array.isArray(aiResult.aiCommentsOnUserSections)) {
      for (const note of aiResult.aiCommentsOnUserSections.slice(0, 8)) {
        const target = existingMap.get(note.sectionId);
        if (!target || target.authorType !== 'user') continue;
        const body = safeString(note.body, 2000);
        if (!body) continue;
        const ref = adminDb.collection('comments').doc();
        writeBatch.set(ref, {
          ownerId: ctx.project.ownerId,
          memberIds: ctx.memberIds,
          projectId,
          createdByUid: '',
          createdByName: 'AI Editor',
          targetType: 'section',
          targetId: target.id,
          author: 'ai',
          category: note.category === 'ai_consistency' ? 'ai_consistency' : 'ai_prose',
          excerpt: safeString(note.excerpt, 500),
          body,
          suggestedText: safeString(note.suggestedText, 4000),
          status: 'open',
          resolutionNote: '',
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }

    const coveredIdeaSet = new Set(
      Array.isArray(aiResult.coveredIdeaIds) ? aiResult.coveredIdeaIds : []
    );
    const resolvedCommentSet = new Set();
    for (const turn of pendingTurns) {
      writeBatch.update(adminDb.collection('interviews').doc(turn.id), {
        status: 'incorporated',
        batchId,
        updatedAt: ts,
      });
      if (turn.relatedIdeaId) coveredIdeaSet.add(turn.relatedIdeaId);
      if (turn.relatedCommentId) resolvedCommentSet.add(turn.relatedCommentId);
    }

    for (const ideaId of coveredIdeaSet) {
      if (ctx.ideas.some((i) => i.id === ideaId)) {
        writeBatch.update(adminDb.collection('ideas').doc(ideaId), {
          status: 'covered',
          updatedAt: ts,
        });
      }
    }

    for (const commentId of resolvedCommentSet) {
      const c = ctx.comments.find((item) => item.id === commentId);
      if (c && c.status === 'open') {
        writeBatch.update(adminDb.collection('comments').doc(commentId), {
          status: 'resolved',
          resolutionNote: 'Addressed via interview follow-up and story update.',
          updatedAt: ts,
        });
      }
    }

    writeBatch.update(adminDb.collection('projects').doc(projectId), {
      pendingAnswersCount: 0,
      recentSectionIds: touchedSectionIds.slice(0, 20),
      updatedAt: ts,
    });

    await writeBatch.commit();

    const validSectionIds = new Set([
      ...ctx.sections.map((s) => s.id),
      ...touchedSectionIds,
    ]);
    const normalizedOutline = Array.isArray(aiResult.outlineItems)
      ? aiResult.outlineItems.map((item) => ({
          ...item,
          relatedSectionIds: (item.relatedSectionKeys || []).map(
            (key) => tempKeyToRealId.get(key) || key
          ),
        }))
      : null;

    if (normalizedOutline && normalizedOutline.length > 0) {
      await replaceOutlineItems(
        ctx.project.ownerId,
        ctx.memberIds,
        projectId,
        normalizedOutline,
        validSectionIds
      );
    }

    return res.json({
      batchId,
      recentSectionIds: touchedSectionIds,
      summaryOfChanges: safeString(
        aiResult.summaryOfChanges,
        500,
        'Your latest answers have been woven into the story and timeline.'
      ),
    });
  } catch (err) {
    console.error('Error in /api/ai/generate-story:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Failed to update the story.' });
  }
});

// 3. AI Editorial Review of manually written sections (Owner-only; NEVER edits them)
app.post('/api/ai/editorial-review', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  const targetSectionId = safeString(req.body?.sectionId, 128);
  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required.' });
  }

  try {
    const ctx = await loadProjectContext(projectId, req.uid, { requireOwner: true });
    const userSections = ctx.sections.filter(
      (s) =>
        s.authorType === 'user' &&
        (!targetSectionId || s.id === targetSectionId)
    );

    if (userSections.length === 0) {
      return res.json({
        createdCount: 0,
        message: 'No manually written sections found to review yet.',
      });
    }

    const systemInstruction = `You are a thoughtful, respectful literary editor reviewing sections written directly by the author in their own words.
NEVER rewrite the whole story—instead, inspect ONLY the author's manually written sections ("userSectionsToReview") and compare them against the full story and timeline.
Identify specific passages that could benefit from:
1. "ai_consistency": Potential inconsistencies in dates, names, relationships, places, or chronology compared to other sections or the outline.
2. "ai_prose": Specific prose polish opportunities (pacing, clarity, sensory richness, or voice consistency) while honoring the author's authentic voice.

Be selective and high-signal (at most 2-3 comments per section). If a section already reads cleanly and consistently, return zero comments for it.

Return JSON:
{
  "comments": [
    {
      "sectionId": "string",
      "category": "ai_prose" | "ai_consistency",
      "excerpt": "exact short phrase or sentence from the section",
      "body": "Clear, respectful editorial observation",
      "suggestedText": "Optional concrete alternative phrasing"
    }
  ]
}`;

    const summary = summarizeContextForPrompt(ctx);
    const aiResult = await callGeminiJSON(
      systemInstruction,
      `Full Story & Timeline Context:\n${JSON.stringify(summary, null, 2)}\n\nManually Written Sections to Review:\n${JSON.stringify(
        userSections.map((s) => ({
          id: s.id,
          title: s.title,
          timeLabel: s.timeLabel,
          content: s.content,
        })),
        null,
        2
      )}`
    );

    const ts = nowIso();
    const userSectionIds = new Set(userSections.map((s) => s.id));
    const batch = adminDb.batch();
    let createdCount = 0;

    if (Array.isArray(aiResult.comments)) {
      for (const item of aiResult.comments.slice(0, 10)) {
        if (!userSectionIds.has(item.sectionId)) continue;
        const body = safeString(item.body, 2000);
        if (!body) continue;
        const ref = adminDb.collection('comments').doc();
        batch.set(ref, {
          ownerId: ctx.project.ownerId,
          memberIds: ctx.memberIds,
          projectId,
          createdByUid: '',
          createdByName: 'AI Editor',
          targetType: 'section',
          targetId: item.sectionId,
          author: 'ai',
          category: item.category === 'ai_consistency' ? 'ai_consistency' : 'ai_prose',
          excerpt: safeString(item.excerpt, 500),
          body,
          suggestedText: safeString(item.suggestedText, 4000),
          status: 'open',
          resolutionNote: '',
          createdAt: ts,
          updatedAt: ts,
        });
        createdCount += 1;
      }
    }

    if (createdCount > 0) {
      await batch.commit();
    }

    const outlineSync = await callGeminiJSON(
      `Extract an up-to-date, chronologically ordered timeline outline from the full biography story below. Return JSON: { "outlineItems": [ { "kind": "period" | "event" | "person", "title": "string", "summary": "string", "dateLabel": "string", "sortOrder": 10, "people": ["string"], "relatedSectionIds": ["sectionId"] } ] }`,
      JSON.stringify({
        project: summary.project,
        sections: summary.sections,
      })
    );
    if (Array.isArray(outlineSync.outlineItems) && outlineSync.outlineItems.length > 0) {
      await replaceOutlineItems(
        ctx.project.ownerId,
        ctx.memberIds,
        projectId,
        outlineSync.outlineItems,
        new Set(ctx.sections.map((s) => s.id))
      );
    }

    return res.json({
      createdCount,
      message:
        createdCount > 0
          ? `Added ${createdCount} editorial suggestion${createdCount === 1 ? '' : 's'} on your writing and synced the timeline.`
          : 'Your manually written sections look consistent and well-crafted! Timeline synced.',
    });
  } catch (err) {
    console.error('Error in /api/ai/editorial-review:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Failed to review your writing.' });
  }
});

// 4. Opt-in "Rewrite with AI" for a manually written section (Owner-only)
app.post('/api/ai/rewrite-section', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  const sectionId = safeString(req.body?.sectionId, 128);
  const instructions = safeString(req.body?.instructions, 1000);

  if (!projectId || !sectionId) {
    return res.status(400).json({ error: 'projectId and sectionId are required.' });
  }

  try {
    const ctx = await loadProjectContext(projectId, req.uid, { requireOwner: true });
    const target = ctx.sections.find((s) => s.id === sectionId);
    if (!target) {
      return res.status(404).json({ error: 'Section not found.' });
    }

    const sectionComments = ctx.comments.filter(
      (c) => c.targetType === 'section' && c.targetId === sectionId && c.status === 'open'
    );

    const systemInstruction = `You are a master biographer asked by the author to polish and rewrite ONE specific section they wrote.
Preserve every core fact, memory, and emotional truth from the author's original text.
Align the prose smoothly with the biography's POV (${povLabel(ctx.project.pov, ctx.project.subjectName)}) and tone (${toneLabel(ctx.project.tone)}), and address any open editorial comments or custom instructions provided.

Return JSON:
{
  "proposedTitle": "string",
  "proposedTimeLabel": "string",
  "proposedContent": "Full rewritten prose with paragraphs separated by blank lines",
  "explanation": "1-2 sentence explanation of what was improved"
}`;

    const aiResult = await callGeminiJSON(
      systemInstruction,
      JSON.stringify(
        {
          project: summarizeContextForPrompt(ctx).project,
          targetSection: {
            title: target.title,
            timeLabel: target.timeLabel,
            content: target.content,
          },
          openCommentsOnSection: sectionComments.map((c) => ({
            author: c.author,
            createdByName: c.createdByName || '',
            category: c.category,
            excerpt: c.excerpt,
            body: c.body,
            suggestedText: c.suggestedText,
          })),
          customInstructions: instructions || 'Polish prose flow, clarity, and consistency with the rest of the biography.',
          otherSectionsSummary: ctx.sections
            .filter((s) => s.id !== sectionId)
            .map((s) => ({ title: s.title, timeLabel: s.timeLabel, excerpt: s.content.slice(0, 300) })),
        },
        null,
        2
      )
    );

    return res.json({
      proposedTitle: safeString(aiResult.proposedTitle, 200, target.title),
      proposedTimeLabel: safeString(aiResult.proposedTimeLabel, 120, target.timeLabel),
      proposedContent: safeString(aiResult.proposedContent, 20000, target.content),
      explanation: safeString(
        aiResult.explanation,
        600,
        'Polished the prose while keeping your memories and meaning intact.'
      ),
    });
  } catch (err) {
    console.error('Error in /api/ai/rewrite-section:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Failed to generate rewrite preview.' });
  }
});

// 5. Apply open Review & Outline comments with AI (Owner-only; respects user-written section protection)
app.post('/api/ai/apply-review-comments', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  const specificIds = Array.isArray(req.body?.commentIds)
    ? new Set(req.body.commentIds.filter((id) => typeof id === 'string'))
    : null;

  if (!projectId) {
    return res.status(400).json({ error: 'projectId is required.' });
  }

  try {
    const ctx = await loadProjectContext(projectId, req.uid, { requireOwner: true });
    const openComments = ctx.comments.filter(
      (c) =>
        c.author === 'user' &&
        c.status === 'open' &&
        (!specificIds || specificIds.has(c.id))
    );

    if (openComments.length === 0) {
      return res.status(400).json({ error: 'There are no open review comments to apply.' });
    }

    const systemInstruction = `You are a master biographer revising a biography and its visual timeline based on Review Mode & Outline View comments from the author and invited contributors.

CRITICAL RULES:
1. Comments may target Story sections ("section") OR Outline items ("outline_item" / "outline_general") with categories like inaccurate, unclear, style, add, remove, or edit.
2. You MUST keep Story View and Outline View internally consistent:
   - If an outline comment asks to REMOVE an event/period/person, remove it from "outlineItems" AND update any AI-authored sections that mention it (or flag user-authored sections).
   - If an outline comment asks to ADD an event/period/person, add it to "outlineItems" AND incorporate it into an AI section (or create a new AI section if enough detail is given).
   - If an outline or story comment asks to EDIT/FIX something inaccurate, unclear, or stylistically off, update the affected AI section(s) AND the outline.
3. ABSOLUTE PROTECTION FOR MANUALLY WRITTEN SECTIONS: NEVER include any section with "authorType": "user" in "sectionUpdates" or "deleteSectionIds". Instead, if a review comment affects a user-written section, put a helpful proposal in "proposalsForUserSections" so the author can decide whether to accept it via "Rewrite with AI".
4. If a comment lacks enough factual detail to apply safely without guessing, put it in "needsInterviewCommentIds" instead of inventing facts.

Return JSON:
{
  "summaryOfChanges": "1-2 sentence summary of revisions applied",
  "sectionUpdates": [
    {
      "id": "existing_ai_section_id",
      "title": "Updated title",
      "timeLabel": "Updated time label",
      "order": 10,
      "content": "Updated full prose"
    }
  ],
  "newSections": [
    {
      "tempKey": "rev_1",
      "title": "New section title",
      "timeLabel": "Time label",
      "order": 20,
      "content": "New section prose"
    }
  ],
  "deleteSectionIds": ["existing_ai_section_id_if_removed"],
  "proposalsForUserSections": [
    {
      "sectionId": "existing_user_section_id",
      "sourceCommentId": "comment_id",
      "body": "Explanation of proposed change for your protected section",
      "suggestedText": "Suggested revised prose"
    }
  ],
  "outlineItems": [
    {
      "kind": "period" | "event" | "person",
      "title": "Label",
      "summary": "Summary",
      "dateLabel": "Fuzzy or exact date label",
      "sortOrder": 10,
      "people": ["Name"],
      "relatedSectionKeys": ["sectionId_or_tempKey"]
    }
  ],
  "resolvedComments": [
    {
      "id": "comment_id",
      "resolutionNote": "Short explanation of how it was addressed"
    }
  ],
  "needsInterviewCommentIds": ["comment_id_that_needs_clarification"]
}`;

    const summary = summarizeContextForPrompt(ctx);
    const aiResult = await callGeminiJSON(
      systemInstruction,
      `Project & Story Context:\n${JSON.stringify(summary, null, 2)}\n\nOpen User Review/Outline Comments to Resolve:\n${JSON.stringify(
        openComments,
        null,
        2
      )}`
    );

    const ts = nowIso();
    const batchId = createId('rev_');
    const existingMap = new Map(ctx.sections.map((s) => [s.id, s]));
    const deletedIds = new Set();
    const tempKeyToRealId = new Map();
    const touchedSectionIds = [];

    const writeBatch = adminDb.batch();

    if (Array.isArray(aiResult.sectionUpdates)) {
      for (const upd of aiResult.sectionUpdates) {
        const existing = existingMap.get(upd.id);
        if (!existing || existing.authorType === 'user') continue;
        const content = safeString(upd.content, 20000);
        if (!content) continue;
        writeBatch.update(adminDb.collection('sections').doc(existing.id), {
          title: safeString(upd.title, 200, existing.title),
          timeLabel: safeString(upd.timeLabel, 120, existing.timeLabel),
          order: typeof upd.order === 'number' ? upd.order : existing.order,
          content,
          memberIds: ctx.memberIds,
          sourceBatchId: batchId,
          updatedAt: ts,
        });
        touchedSectionIds.push(existing.id);
      }
    }

    if (Array.isArray(aiResult.deleteSectionIds)) {
      for (const secId of aiResult.deleteSectionIds) {
        const existing = existingMap.get(secId);
        if (!existing || existing.authorType === 'user') continue;
        writeBatch.delete(adminDb.collection('sections').doc(secId));
        deletedIds.add(secId);
      }
    }

    let maxOrder = ctx.sections.reduce((m, s) => Math.max(m, s.order ?? 0), 0);
    if (Array.isArray(aiResult.newSections)) {
      for (const sec of aiResult.newSections.slice(0, 3)) {
        const title = safeString(sec.title, 200);
        const content = safeString(sec.content, 20000);
        if (!title || !content) continue;
        const ref = adminDb.collection('sections').doc();
        maxOrder += 10;
        writeBatch.set(ref, {
          ownerId: ctx.project.ownerId,
          memberIds: ctx.memberIds,
          projectId,
          title,
          content,
          order: typeof sec.order === 'number' ? sec.order : maxOrder,
          timeLabel: safeString(sec.timeLabel, 120),
          authorType: 'ai',
          sourceBatchId: batchId,
          createdAt: ts,
          updatedAt: ts,
        });
        if (sec.tempKey) tempKeyToRealId.set(sec.tempKey, ref.id);
        touchedSectionIds.push(ref.id);
      }
    }

    if (Array.isArray(aiResult.proposalsForUserSections)) {
      for (const prop of aiResult.proposalsForUserSections.slice(0, 8)) {
        const existing = existingMap.get(prop.sectionId);
        if (!existing || existing.authorType !== 'user') continue;
        const ref = adminDb.collection('comments').doc();
        writeBatch.set(ref, {
          ownerId: ctx.project.ownerId,
          memberIds: ctx.memberIds,
          projectId,
          createdByUid: '',
          createdByName: 'AI Editor',
          targetType: 'section',
          targetId: existing.id,
          author: 'ai',
          category: 'ai_prose',
          excerpt: '',
          body: safeString(
            prop.body,
            2000,
            'Suggested update for your protected section based on a review note.'
          ),
          suggestedText: safeString(prop.suggestedText, 4000),
          status: 'open',
          resolutionNote: '',
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }

    const openCommentIdSet = new Set(openComments.map((c) => c.id));
    const needsInterviewSet = new Set(
      Array.isArray(aiResult.needsInterviewCommentIds)
        ? aiResult.needsInterviewCommentIds
        : []
    );

    let resolvedCount = 0;
    if (Array.isArray(aiResult.resolvedComments)) {
      for (const rc of aiResult.resolvedComments) {
        if (!openCommentIdSet.has(rc.id) || needsInterviewSet.has(rc.id)) continue;
        writeBatch.update(adminDb.collection('comments').doc(rc.id), {
          status: 'resolved',
          resolutionNote: safeString(rc.resolutionNote, 1000, 'Applied by AI revision.'),
          updatedAt: ts,
        });
        resolvedCount += 1;
      }
    }

    const projectUpdate = { updatedAt: ts };
    if (touchedSectionIds.length > 0) {
      projectUpdate.recentSectionIds = touchedSectionIds.slice(0, 20);
    }
    writeBatch.update(adminDb.collection('projects').doc(projectId), projectUpdate);

    await writeBatch.commit();

    const remainingSectionIds = new Set([
      ...ctx.sections.filter((s) => !deletedIds.has(s.id)).map((s) => s.id),
      ...touchedSectionIds,
    ]);
    if (Array.isArray(aiResult.outlineItems) && aiResult.outlineItems.length > 0) {
      const mappedOutline = aiResult.outlineItems.map((item) => ({
        ...item,
        relatedSectionIds: (item.relatedSectionKeys || []).map(
          (key) => tempKeyToRealId.get(key) || key
        ),
      }));
      await replaceOutlineItems(
        ctx.project.ownerId,
        ctx.memberIds,
        projectId,
        mappedOutline,
        remainingSectionIds
      );
    }

    return res.json({
      resolvedCount,
      needsInterviewCommentIds: Array.from(needsInterviewSet).filter((id) =>
        openCommentIdSet.has(id)
      ),
      recentSectionIds: touchedSectionIds,
      summaryOfChanges: safeString(
        aiResult.summaryOfChanges,
        500,
        'Applied review notes and synchronized the timeline.'
      ),
    });
  } catch (err) {
    console.error('Error in /api/ai/apply-review-comments:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Failed to apply review comments.' });
  }
});

function ensureWavBuffer(rawBuf, mimeType) {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('wav')) {
    return { buffer: rawBuf, contentType: 'audio/wav' };
  }
  if (lower.includes('pcm') || lower.includes('l16')) {
    const rateMatch = lower.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + rawBuf.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(rawBuf.length, 40);
    return { buffer: Buffer.concat([header, rawBuf]), contentType: 'audio/wav' };
  }
  return { buffer: rawBuf, contentType: mimeType || 'audio/wav' };
}

// 6. Synthesize natural AI voice audio for an interview question (Owner or Contributor)
app.post('/api/ai/speak', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  const text = safeString(req.body?.text, 1200);
  const requestedVoice = safeString(req.body?.voiceName, 32, 'Aoede');
  const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Aoede';

  if (!projectId || !text) {
    return res.status(400).json({ error: 'projectId and text are required.' });
  }

  try {
    // Verify caller is a project member
    const projSnap = await adminDb.collection('projects').doc(projectId).get();
    if (!projSnap.exists) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    if (!isProjectMember(projSnap.data(), req.uid)) {
      return res.status(403).json({ error: 'You do not have access to this project.' });
    }

    const cacheKey = `${voiceName}:${text}`;
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.send(cached.buffer);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: TTS_MODEL_NAME,
      contents: text,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const audioPart = response.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data
    );
    if (!audioPart?.inlineData?.data) {
      return res.status(502).json({ error: 'The voice service did not return audio.' });
    }

    const rawBuf = Buffer.from(audioPart.inlineData.data, 'base64');
    const { buffer, contentType } = ensureWavBuffer(rawBuf, audioPart.inlineData.mimeType);

    if (ttsCache.size >= MAX_TTS_CACHE_ITEMS) {
      const oldestKey = ttsCache.keys().next().value;
      if (oldestKey) ttsCache.delete(oldestKey);
    }
    ttsCache.set(cacheKey, { buffer, contentType });

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(buffer);
  } catch (err) {
    console.error('Error in /api/ai/speak:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Could not synthesize speech right now.' });
  }
});

// 7. Transcribe a recorded voice answer using Gemini with biography name/place context
app.post('/api/ai/transcribe', requireAuth, async (req, res) => {
  const projectId = safeString(req.body?.projectId, 128);
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
  const rawMime = safeString(req.body?.mimeType, 100, 'audio/webm');
  const question = safeString(req.body?.question, 1000);

  if (!projectId || !audioBase64) {
    return res.status(400).json({ error: 'projectId and audio recording are required.' });
  }

  // ~10MB binary ceiling (~13.5MB base64)
  if (audioBase64.length > 14_000_000) {
    return res.status(413).json({ error: 'Recording is too long. Please keep each clip under 4 minutes.' });
  }

  const baseMime = rawMime.split(';')[0].trim().toLowerCase();
  const allowedMimes = new Set([
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/aac',
    'audio/x-m4a',
    'audio/m4a',
  ]);
  const mimeType = allowedMimes.has(baseMime) ? baseMime : 'audio/webm';

  try {
    const ctx = await loadProjectContext(projectId, req.uid, { requireOwner: false });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
    }

    // Gather names & terms from the biography to improve proper-noun spelling accuracy
    const vocabSet = new Set();
    if (ctx.project.subjectName) vocabSet.add(ctx.project.subjectName);
    if (ctx.project.members) {
      Object.values(ctx.project.members).forEach((m) => {
        if (m?.name) vocabSet.add(m.name);
      });
    }
    ctx.outlineItems.forEach((item) => {
      if (item.title) vocabSet.add(item.title);
      (item.people || []).forEach((p) => vocabSet.add(p));
    });
    ctx.ideas.slice(0, 20).forEach((idea) => {
      if (idea.title) vocabSet.add(idea.title);
    });
    const vocabHint = Array.from(vocabSet).slice(0, 40).join(', ');

    const promptLines = [
      'Transcribe this spoken biography interview answer accurately into clean, natural written text with proper punctuation and paragraph breaks where appropriate.',
      'Stay completely faithful to the speaker’s own words and meaning—do not invent or embellish facts.',
      'If the recording is silent or contains no intelligible speech, return an empty string.',
    ];
    if (question) {
      promptLines.push(`Interview question being answered: "${question}"`);
    }
    if (vocabHint) {
      promptLines.push(`Relevant names/topics in this biography (for spelling reference only): ${vocabHint}`);
    }
    promptLines.push('Return ONLY the transcript text with no preamble or commentary.');

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: [
        { text: promptLines.join('\n') },
        {
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        },
      ],
      config: {
        temperature: 0.1,
      },
    });

    const transcript = safeString(response.text || '', 10000);
    return res.json({ transcript });
  } catch (err) {
    console.error('Error in /api/ai/transcribe:', err);
    return res
      .status(err.status || 500)
      .json({ error: err.message || 'Could not transcribe your recording.' });
  }
});

// Serve built frontend in production
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(PORT, host, () => {
  console.log(`BioBuilder server listening on http://localhost:${PORT}`);
});
