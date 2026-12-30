export type ProjectScope = 'entire_life' | 'period' | 'event';
export type NarrativePov = 'first_person' | 'third_person';
export type NarrativeTone =
  | 'warm_memoir'
  | 'conversational'
  | 'literary'
  | 'journalistic'
  | 'reflective';

export type StudioMode = 'interview' | 'edit' | 'review' | 'idea';
export type StoryViewMode = 'story' | 'outline';

export interface Project {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  scope: ProjectScope;
  scopeDescription: string;
  subjectName: string;
  subjectRelationship: string;
  pov: NarrativePov;
  tone: NarrativeTone;
  isShared: boolean;
  shareId: string;
  pendingAnswersCount: number;
  recentSectionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StorySection {
  id: string;
  ownerId: string;
  projectId: string;
  title: string;
  content: string;
  order: number;
  timeLabel: string;
  authorType: 'ai' | 'user';
  sourceBatchId: string;
  createdAt: string;
  updatedAt: string;
}

export type QuestionType = 'detail' | 'clarify' | 'idea_followup' | 'review_followup';
export type InterviewStatus = 'pending' | 'answered' | 'skipped' | 'incorporated';

export interface InterviewTurn {
  id: string;
  ownerId: string;
  projectId: string;
  question: string;
  questionType: QuestionType;
  answer: string;
  status: InterviewStatus;
  relatedIdeaId: string;
  relatedCommentId: string;
  batchId: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export type IdeaCategory = 'event' | 'period' | 'person';
export type IdeaStatus = 'queued' | 'exploring' | 'covered';

export interface IdeaItem {
  id: string;
  ownerId: string;
  projectId: string;
  category: IdeaCategory;
  title: string;
  notes: string;
  timeHint: string;
  status: IdeaStatus;
  createdAt: string;
  updatedAt: string;
}

export type OutlineKind = 'period' | 'event' | 'person';

export interface OutlineItem {
  id: string;
  ownerId: string;
  projectId: string;
  kind: OutlineKind;
  title: string;
  summary: string;
  dateLabel: string;
  sortOrder: number;
  people: string[];
  relatedSectionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type CommentTargetType = 'section' | 'outline_item' | 'outline_general';
export type CommentCategory =
  | 'inaccurate'
  | 'unclear'
  | 'style'
  | 'add'
  | 'remove'
  | 'edit'
  | 'ai_prose'
  | 'ai_consistency';

export interface StoryComment {
  id: string;
  ownerId: string;
  projectId: string;
  targetType: CommentTargetType;
  targetId: string;
  author: 'user' | 'ai';
  category: CommentCategory;
  excerpt: string;
  body: string;
  suggestedText: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface RewritePreview {
  sectionId: string;
  proposedTitle: string;
  proposedTimeLabel: string;
  proposedContent: string;
  explanation: string;
}

export interface SharedStoryPayload {
  story: {
    title: string;
    description: string;
    scope: ProjectScope;
    scopeDescription: string;
    subjectName: string;
    pov: NarrativePov;
    tone: NarrativeTone;
    updatedAt: string;
  };
  sections: Array<{
    id: string;
    title: string;
    content: string;
    order: number;
    timeLabel: string;
  }>;
  outlineItems: Array<{
    id: string;
    kind: OutlineKind;
    title: string;
    summary: string;
    dateLabel: string;
    sortOrder: number;
    people: string[];
    relatedSectionIds: string[];
  }>;
}
