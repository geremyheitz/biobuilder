import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  CommentCategory,
  CommentTargetType,
  IdeaCategory,
  IdeaItem,
  InterviewTurn,
  NarrativePov,
  NarrativeTone,
  OutlineItem,
  Project,
  ProjectPrivateAccess,
  ProjectScope,
  StoryComment,
  StorySection,
} from '../types';

function nowIso(): string {
  return new Date().toISOString();
}

function requireUser() {
  const u = auth.currentUser;
  if (!u) {
    throw new Error('Authentication required.');
  }
  return u;
}

function getDisplayName(): string {
  const u = auth.currentUser;
  return (u?.displayName || u?.email?.split('@')[0] || 'Author').trim().slice(0, 120);
}

function projectMemberIds(project: Project): string[] {
  if (Array.isArray(project.memberIds) && project.memberIds.length > 0) {
    return project.memberIds;
  }
  return [project.ownerId];
}

function resolveMemberIdentity(project: Project, uid: string): {
  name: string;
  relationship: string;
} {
  const rec = project.members?.[uid];
  if (rec && rec.name && rec.relationship) {
    return { name: rec.name, relationship: rec.relationship };
  }
  return {
    name: getDisplayName(),
    relationship: project.ownerId === uid ? 'Biography Owner' : 'Contributor',
  };
}

function subscribeMerged<T extends { id: string }>(
  queries: Query[],
  pathLabel: string,
  sortAndFilter: (items: T[]) => T[],
  onData: (items: T[]) => void
): Unsubscribe {
  const buckets = queries.map(() => new Map<string, T>());
  const emit = () => {
    const merged = new Map<string, T>();
    for (const bucket of buckets) {
      for (const [id, item] of bucket.entries()) {
        merged.set(id, item);
      }
    }
    onData(sortAndFilter(Array.from(merged.values())));
  };

  const unsubs = queries.map((q, idx) =>
    onSnapshot(
      q,
      (snap) => {
        const nextMap = new Map<string, T>();
        snap.docs.forEach((d) => {
          nextMap.set(d.id, { id: d.id, ...(d.data() as Omit<T, 'id'>) } as T);
        });
        buckets[idx] = nextMap;
        emit();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, pathLabel)
    )
  );

  return () => unsubs.forEach((u) => u());
}

// --- Projects ---

export function subscribeUserProjects(
  uid: string,
  onData: (projects: Project[]) => void
): Unsubscribe {
  return subscribeMerged<Project>(
    [
      query(collection(db, 'projects'), where('ownerId', '==', uid)),
      query(collection(db, 'projects'), where('memberIds', 'array-contains', uid)),
    ],
    'projects',
    (items) => items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    onData
  );
}

export function subscribeProjectPrivateAccess(
  projectId: string,
  onData: (access: ProjectPrivateAccess | null) => void
): Unsubscribe {
  const ref = doc(db, 'projects', projectId, 'private', 'access');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({
          isShared: false,
          shareId: '',
          invitesEnabled: false,
          inviteId: '',
          updatedAt: '',
        });
        return;
      }
      onData(snap.data() as ProjectPrivateAccess);
    },
    (err) =>
      handleFirestoreError(err, OperationType.GET, `projects/${projectId}/private/access`)
  );
}

export interface CreateProjectInput {
  title: string;
  description: string;
  scope: ProjectScope;
  scopeDescription: string;
  subjectName: string;
  subjectRelationship: string;
  pov: NarrativePov;
  tone: NarrativeTone;
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  const u = requireUser();
  const uid = u.uid;
  const ts = nowIso();
  const ownerName = getDisplayName();
  const payload = {
    ownerId: uid,
    memberIds: [uid],
    members: {
      [uid]: {
        name: ownerName,
        role: 'owner' as const,
        relationship:
          input.subjectRelationship.trim() === 'Myself'
            ? 'Subject & Author'
            : 'Biography Owner',
        joinedAt: ts,
      },
    },
    title: input.title.trim().slice(0, 120),
    description: input.description.trim().slice(0, 1000),
    scope: input.scope,
    scopeDescription: input.scopeDescription.trim().slice(0, 2000),
    subjectName: input.subjectName.trim().slice(0, 120) || 'Me',
    subjectRelationship: input.subjectRelationship.trim().slice(0, 80) || 'Myself',
    pov: input.pov,
    tone: input.tone,
    isShared: false,
    pendingAnswersCount: 0,
    recentSectionIds: [] as string[],
    createdAt: ts,
    updatedAt: ts,
  };
  try {
    const ref = await addDoc(collection(db, 'projects'), payload);
    return { id: ref.id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'projects');
  }
}

export async function deleteProjectCascade(projectId: string): Promise<void> {
  const u = requireUser();
  const uid = u.uid;
  const relatedCollections = [
    'sections',
    'interviews',
    'ideas',
    'outlineItems',
    'comments',
  ];
  try {
    const batch = writeBatch(db);
    for (const colName of relatedCollections) {
      const snap = await getDocs(
        query(
          collection(db, colName),
          where('ownerId', '==', uid),
          where('projectId', '==', projectId)
        )
      );
      snap.docs.forEach((d) => batch.delete(d.ref));
    }
    batch.delete(doc(db, 'projects', projectId, 'private', 'access'));
    batch.delete(doc(db, 'projects', projectId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
  }
}

// --- Studio Subscriptions ---

export function subscribeProjectData(
  uid: string,
  projectId: string,
  isOwner: boolean,
  handlers: {
    onSections: (items: StorySection[]) => void;
    onInterviews: (items: InterviewTurn[]) => void;
    onIdeas: (items: IdeaItem[]) => void;
    onOutline: (items: OutlineItem[]) => void;
    onComments: (items: StoryComment[]) => void;
  }
): () => void {
  const makeQueries = (colName: string): Query[] => {
    const qs: Query[] = [
      query(collection(db, colName), where('memberIds', 'array-contains', uid)),
    ];
    if (isOwner) {
      qs.push(
        query(
          collection(db, colName),
          where('ownerId', '==', uid),
          where('projectId', '==', projectId)
        )
      );
    }
    return qs;
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    subscribeMerged<StorySection>(
      makeQueries('sections'),
      'sections',
      (items) =>
        items
          .filter((d) => d.projectId === projectId)
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      handlers.onSections
    )
  );

  unsubs.push(
    subscribeMerged<InterviewTurn>(
      makeQueries('interviews'),
      'interviews',
      (items) =>
        items
          .filter((d) => d.projectId === projectId)
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
      handlers.onInterviews
    )
  );

  unsubs.push(
    subscribeMerged<IdeaItem>(
      makeQueries('ideas'),
      'ideas',
      (items) =>
        items
          .filter((d) => d.projectId === projectId)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      handlers.onIdeas
    )
  );

  unsubs.push(
    subscribeMerged<OutlineItem>(
      makeQueries('outlineItems'),
      'outlineItems',
      (items) =>
        items
          .filter((d) => d.projectId === projectId)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
      handlers.onOutline
    )
  );

  unsubs.push(
    subscribeMerged<StoryComment>(
      makeQueries('comments'),
      'comments',
      (items) =>
        items
          .filter((d) => d.projectId === projectId)
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      handlers.onComments
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

// --- Interview Answers (Owner OR Contributor) ---

export async function saveInterviewAnswer(
  project: Project,
  turnId: string,
  answer: string
): Promise<void> {
  const u = requireUser();
  const ts = nowIso();
  const identity = resolveMemberIdentity(project, u.uid);

  try {
    await updateDoc(doc(db, 'interviews', turnId), {
      answer: answer.trim().slice(0, 10000),
      answeredByUid: u.uid,
      answeredByName: identity.name.slice(0, 120),
      answeredByRelationship: identity.relationship.slice(0, 80),
      status: 'answered',
      updatedAt: ts,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `interviews/${turnId}`);
  }
}

// --- Sections (Owner-only Edit Mode) ---

export async function createManualSection(
  project: Project,
  input: { title: string; timeLabel: string; content: string; order: number }
): Promise<void> {
  requireUser();
  const ts = nowIso();
  try {
    await addDoc(collection(db, 'sections'), {
      ownerId: project.ownerId,
      memberIds: projectMemberIds(project),
      projectId: project.id,
      title: input.title.trim().slice(0, 200),
      timeLabel: input.timeLabel.trim().slice(0, 120),
      content: input.content.trim().slice(0, 20000),
      order: input.order,
      authorType: 'user',
      sourceBatchId: 'manual',
      createdAt: ts,
      updatedAt: ts,
    });
    await updateDoc(doc(db, 'projects', project.id), { updatedAt: ts });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'sections');
  }
}

export async function saveManualSectionEdit(
  projectId: string,
  sectionId: string,
  input: { title: string; timeLabel: string; content: string }
): Promise<void> {
  const ts = nowIso();
  try {
    await updateDoc(doc(db, 'sections', sectionId), {
      title: input.title.trim().slice(0, 200),
      timeLabel: input.timeLabel.trim().slice(0, 120),
      content: input.content.trim().slice(0, 20000),
      authorType: 'user',
      updatedAt: ts,
    });
    await updateDoc(doc(db, 'projects', projectId), { updatedAt: ts });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sections/${sectionId}`);
  }
}

export async function acceptAiRewriteOnSection(
  projectId: string,
  sectionId: string,
  input: { title: string; timeLabel: string; content: string },
  relatedAiCommentIds: string[]
): Promise<void> {
  const ts = nowIso();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'sections', sectionId), {
      title: input.title.trim().slice(0, 200),
      timeLabel: input.timeLabel.trim().slice(0, 120),
      content: input.content.trim().slice(0, 20000),
      authorType: 'ai',
      sourceBatchId: 'ai_rewrite',
      updatedAt: ts,
    });
    for (const cid of relatedAiCommentIds) {
      batch.update(doc(db, 'comments', cid), {
        status: 'resolved',
        resolutionNote: 'Accepted AI rewrite for this section.',
        updatedAt: ts,
      });
    }
    batch.update(doc(db, 'projects', projectId), { updatedAt: ts });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sections/${sectionId}`);
  }
}

export async function deleteSection(sectionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sections', sectionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `sections/${sectionId}`);
  }
}

// --- Idea Bank (Owner OR Contributor) ---

export async function addIdeaItem(
  project: Project,
  input: { category: IdeaCategory; title: string; timeHint: string; notes: string }
): Promise<void> {
  const u = requireUser();
  const ts = nowIso();
  const identity = resolveMemberIdentity(project, u.uid);
  try {
    await addDoc(collection(db, 'ideas'), {
      ownerId: project.ownerId,
      memberIds: projectMemberIds(project),
      projectId: project.id,
      createdByUid: u.uid,
      createdByName: identity.name.slice(0, 120),
      category: input.category,
      title: input.title.trim().slice(0, 200),
      timeHint: input.timeHint.trim().slice(0, 120),
      notes: input.notes.trim().slice(0, 2000),
      status: 'queued',
      createdAt: ts,
      updatedAt: ts,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'ideas');
  }
}

export async function deleteIdeaItem(ideaId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'ideas', ideaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ideas/${ideaId}`);
  }
}

// --- Comments & Flags (Owner OR Contributor) ---

export async function addUserComment(
  project: Project,
  input: {
    targetType: CommentTargetType;
    targetId: string;
    category: CommentCategory;
    excerpt?: string;
    body: string;
  }
): Promise<void> {
  const u = requireUser();
  const ts = nowIso();
  const identity = resolveMemberIdentity(project, u.uid);
  try {
    await addDoc(collection(db, 'comments'), {
      ownerId: project.ownerId,
      memberIds: projectMemberIds(project),
      projectId: project.id,
      createdByUid: u.uid,
      createdByName: identity.name.slice(0, 120),
      targetType: input.targetType,
      targetId: input.targetId.slice(0, 128),
      author: 'user',
      category: input.category,
      excerpt: (input.excerpt || '').trim().slice(0, 500),
      body: input.body.trim().slice(0, 2000),
      suggestedText: '',
      status: 'open',
      resolutionNote: '',
      createdAt: ts,
      updatedAt: ts,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'comments');
  }
}

export async function updateCommentStatus(
  commentId: string,
  status: 'open' | 'resolved' | 'dismissed',
  resolutionNote = ''
): Promise<void> {
  try {
    await updateDoc(doc(db, 'comments', commentId), {
      status,
      resolutionNote: resolutionNote.slice(0, 1000),
      updatedAt: nowIso(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `comments/${commentId}`);
  }
}

export async function deleteComment(commentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'comments', commentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `comments/${commentId}`);
  }
}
