import { auth } from './firebase';
import type {
  InterviewTurn,
  InvitePreview,
  RewritePreview,
  SharedStoryPayload,
} from '../types';

async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in first.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

async function deleteJson<T>(url: string): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(url, {
    method: 'DELETE',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function backfillMyProjects(): Promise<{
  ok: boolean;
  migratedProjects: number;
  updatedDocs: number;
}> {
  return postJson('/api/projects/backfill', {});
}

export async function fetchNextQuestion(params: {
  projectId: string;
  focusIdeaId?: string;
  focusCommentId?: string;
  skipTurnId?: string;
}): Promise<{ turn: InterviewTurn }> {
  return postJson('/api/ai/next-question', params);
}

export async function triggerStoryGeneration(projectId: string): Promise<{
  batchId: string;
  recentSectionIds: string[];
  summaryOfChanges: string;
}> {
  return postJson('/api/ai/generate-story', { projectId });
}

export async function triggerEditorialReview(
  projectId: string,
  sectionId?: string
): Promise<{ createdCount: number; message: string }> {
  return postJson('/api/ai/editorial-review', { projectId, sectionId });
}

export async function requestSectionRewrite(
  projectId: string,
  sectionId: string,
  instructions?: string
): Promise<RewritePreview> {
  const data = await postJson<{
    proposedTitle: string;
    proposedTimeLabel: string;
    proposedContent: string;
    explanation: string;
  }>('/api/ai/rewrite-section', { projectId, sectionId, instructions });
  return {
    sectionId,
    ...data,
  };
}

export async function applyReviewComments(
  projectId: string,
  commentIds?: string[]
): Promise<{
  resolvedCount: number;
  needsInterviewCommentIds: string[];
  recentSectionIds: string[];
  summaryOfChanges: string;
}> {
  return postJson('/api/ai/apply-review-comments', { projectId, commentIds });
}

export async function updateProjectSharingApi(
  projectId: string,
  options: { isShared?: boolean; regenerate?: boolean }
): Promise<{ isShared: boolean; shareId: string }> {
  return postJson(`/api/projects/${encodeURIComponent(projectId)}/sharing`, options);
}

export async function updateProjectInvitesApi(
  projectId: string,
  options: { invitesEnabled?: boolean; regenerate?: boolean }
): Promise<{ invitesEnabled: boolean; inviteId: string }> {
  return postJson(`/api/projects/${encodeURIComponent(projectId)}/invites`, options);
}

export async function fetchInvitePreview(inviteId: string): Promise<InvitePreview> {
  const res = await fetch(`/api/invites/${encodeURIComponent(inviteId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not load invitation.');
  }
  return data as InvitePreview;
}

export async function joinProjectByInvite(
  inviteId: string,
  input: { name?: string; relationship?: string }
): Promise<{ projectId: string; role: 'owner' | 'contributor'; alreadyMember: boolean }> {
  return postJson(`/api/invites/${encodeURIComponent(inviteId)}/join`, input);
}

export async function removeProjectMemberApi(
  projectId: string,
  memberUid: string
): Promise<{ ok: boolean; memberIds: string[] }> {
  return deleteJson(
    `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(memberUid)}`
  );
}

export async function synthesizeSpeech(params: {
  projectId: string;
  text: string;
  voiceName?: string;
}): Promise<Blob> {
  const headers = await authHeaders();
  const res = await fetch('/api/ai/speak', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Could not voice question (${res.status})`);
  }
  return res.blob();
}

export async function transcribeAudio(params: {
  projectId: string;
  audioBase64: string;
  mimeType: string;
  question?: string;
}): Promise<{ transcript: string }> {
  return postJson('/api/ai/transcribe', params);
}

export async function fetchSharedStory(shareId: string): Promise<SharedStoryPayload> {
  const res = await fetch(`/api/shared/${encodeURIComponent(shareId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not load this shared story.');
  }
  return data as SharedStoryPayload;
}
