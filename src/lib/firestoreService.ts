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
  ProjectScope,
  StoryComment,
  StorySection,
} from '../types';

function nowIso(): string {
  return new Date().toISOString();
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  return uid;
}

// --- Projects ---

export function subscribeUserProjects(
  uid: string,
  onData: (projects: Project[]) => void
): Unsubscribe {
  const q = query(collection(db, 'projects'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<Project, 'id'>) }))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'projects')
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
  const uid = requireUid();
  const ts = nowIso();
  const payload = {
    ownerId: uid,
    title: input.title.trim().slice(0, 120),
    description: input.description.trim().slice(0, 1000),
    scope: input.scope,
    scopeDescription: input.scopeDescription.trim().slice(0, 2000),
    subjectName: input.subjectName.trim().slice(0, 120) || 'Me',
    subjectRelationship: input.subjectRelationship.trim().slice(0, 80) || 'Myself',
    pov: input.pov,
    tone: input.tone,
    isShared: false,
    shareId: '',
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
  const uid = requireUid();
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
    batch.delete(doc(db, 'projects', projectId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
  }
}

// --- Studio Subscriptions ---

export interface ProjectWorkspaceData {
  sections: StorySection[];
  interviews: InterviewTurn[];
  ideas: IdeaItem[];
  outlineItems: OutlineItem[];
  comments: StoryComment[];
}

export function subscribeProjectData(
  uid: string,
  projectId: string,
  handlers: {
    onSections: (items: StorySection[]) => void;
    onInterviews: (items: InterviewTurn[]) => void;
    onIdeas: (items: IdeaItem[]) => void;
    onOutline: (items: OutlineItem[]) => void;
    onComments: (items: StoryComment[]) => void;
  }
): () => void {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'sections'),
        where('ownerId', '==', uid),
        where('projectId', '==', projectId)
      ),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StorySection, 'id'>) }))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        handlers.onSections(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'sections')
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'interviews'),
        where('ownerId', '==', uid),
        where('projectId', '==', projectId)
      ),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<InterviewTurn, 'id'>) }))
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        handlers.onInterviews(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'interviews')
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'ideas'),
        where('ownerId', '==', uid),
        where('projectId', '==', projectId)
      ),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<IdeaItem, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        handlers.onIdeas(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ideas')
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'outlineItems'),
        where('ownerId', '==', uid),
        where('projectId', '==', projectId)
      ),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<OutlineItem, 'id'>) }))
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        handlers.onOutline(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'outlineItems')
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'comments'),
        where('ownerId', '==', uid),
        where('projectId', '==', projectId)
      ),
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<StoryComment, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        handlers.onComments(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'comments')
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

// --- Interview Answers ---

export async function saveInterviewAnswer(
  projectId: string,
  turnId: string,
  answer: string,
  nextPendingCount: number
): Promise<void> {
  const ts = nowIso();
  try {
    await updateDoc(doc(db, 'interviews', turnId), {
      answer: answer.trim().slice(0, 10000),
      status: 'answered',
      updatedAt: ts,
    });
    await updateDoc(doc(db, 'projects', projectId), {
      pendingAnswersCount: nextPendingCount,
      updatedAt: ts,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `interviews/${turnId}`);
  }
}

// --- Sections (Edit Mode) ---

export async function createManualSection(
  projectId: string,
  input: { title: string; timeLabel: string; content: string; order: number }
): Promise<void> {
  const uid = requireUid();
  const ts = nowIso();
  try {
    await addDoc(collection(db, 'sections'), {
      ownerId: uid,
      projectId,
      title: input.title.trim().slice(0, 200),
      timeLabel: input.timeLabel.trim().slice(0, 120),
      content: input.content.trim().slice(0, 20000),
      order: input.order,
      authorType: 'user',
      sourceBatchId: 'manual',
      createdAt: ts,
      updatedAt: ts,
    });
    await updateDoc(doc(db, 'projects', projectId), { updatedAt: ts });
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
    // Editing any section converts/keeps it as authorType: 'user' (protected from direct AI edits)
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

// --- Idea Bank (Idea Mode) ---

export async function addIdeaItem(
  projectId: string,
  input: { category: IdeaCategory; title: string; timeHint: string; notes: string }
): Promise<void> {
  const uid = requireUid();
  const ts = nowIso();
  try {
    await addDoc(collection(db, 'ideas'), {
      ownerId: uid,
      projectId,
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

// --- Comments & Flags (Review Mode & Outline View) ---

export async function addUserComment(
  projectId: string,
  input: {
    targetType: CommentTargetType;
    targetId: string;
    category: CommentCategory;
    excerpt?: string;
    body: string;
  }
): Promise<void> {
  const uid = requireUid();
  const ts = nowIso();
  try {
    await addDoc(collection(db, 'comments'), {
      ownerId: uid,
      projectId,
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
