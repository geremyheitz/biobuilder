import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Feather,
  Flag,
  Lightbulb,
  MessageSquare,
  Share2,
  Users,
} from 'lucide-react';
import type {
  IdeaCategory,
  IdeaItem,
  InterviewTurn,
  OutlineItem,
  Project,
  ProjectPrivateAccess,
  RewritePreview,
  StoryComment,
  StorySection,
  StoryViewMode,
  StudioMode,
} from '../types';
import {
  acceptAiRewriteOnSection,
  addIdeaItem,
  addUserComment,
  createManualSection,
  deleteIdeaItem,
  deleteSection,
  saveInterviewAnswer,
  saveManualSectionEdit,
  subscribeProjectData,
  subscribeProjectPrivateAccess,
  updateCommentStatus,
} from '../lib/firestoreService';
import {
  applyReviewComments,
  fetchNextQuestion,
  removeProjectMemberApi,
  requestSectionRewrite,
  triggerEditorialReview,
  triggerStoryGeneration,
  updateProjectInvitesApi,
  updateProjectSharingApi,
} from '../lib/api';
import { StoryView } from './StoryView';
import { OutlineView } from './OutlineView';
import { InterviewPanel } from './InterviewPanel';
import { EditPanel } from './EditPanel';
import { ReviewPanel } from './ReviewPanel';
import { IdeaPanel } from './IdeaPanel';
import { ShareModal } from './ShareModal';
import { CollaboratorsModal } from './CollaboratorsModal';

interface StudioProps {
  uid: string;
  project: Project;
  onBackToLibrary: () => void;
}

export const Studio: React.FC<StudioProps> = ({ uid, project, onBackToLibrary }) => {
  const isOwner = project.ownerId === uid;
  const memberCount = project.memberIds?.length || 1;

  const [viewMode, setViewMode] = useState<StoryViewMode>('story');
  const [mode, setMode] = useState<StudioMode>('interview');
  const [showRecentOnly, setShowRecentOnly] = useState(false);
  const [highlightedSectionId, setHighlightedSectionId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [privateAccess, setPrivateAccess] = useState<ProjectPrivateAccess | null>(null);

  const [sections, setSections] = useState<StorySection[]>([]);
  const [interviews, setInterviews] = useState<InterviewTurn[]>([]);
  const [ideas, setIdeas] = useState<IdeaItem[]>([]);
  const [outlineItems, setOutlineItems] = useState<OutlineItem[]>([]);
  const [comments, setComments] = useState<StoryComment[]>([]);
  const [loadedInterviews, setLoadedInterviews] = useState(false);

  const [loadingQuestion, setLoadingQuestion] = useState(false);
  const [generatingStory, setGeneratingStory] = useState(false);
  const [reviewingWriting, setReviewingWriting] = useState(false);
  const [applyingComments, setApplyingComments] = useState(false);
  const [rewritingSectionId, setRewritingSectionId] = useState<string | null>(null);
  const [rewritePreview, setRewritePreview] = useState<RewritePreview | null>(null);

  const [studioError, setStudioError] = useState<string | null>(null);
  const [lastUpdateSummary, setLastUpdateSummary] = useState<string | null>(null);
  const [editorialMessage, setEditorialMessage] = useState<string | null>(null);
  const [reviewResultMessage, setReviewResultMessage] = useState<string | null>(null);

  const autoAskedRef = useRef(false);

  useEffect(() => {
    autoAskedRef.current = false;
    setLoadedInterviews(false);
    const unsub = subscribeProjectData(uid, project.id, isOwner, {
      onSections: setSections,
      onInterviews: (turns) => {
        setInterviews(turns);
        setLoadedInterviews(true);
      },
      onIdeas: setIdeas,
      onOutline: setOutlineItems,
      onComments: setComments,
    });
    const unsubAccess = isOwner
      ? subscribeProjectPrivateAccess(project.id, setPrivateAccess)
      : () => {};
    return () => {
      unsub();
      unsubAccess();
    };
  }, [uid, project.id, isOwner]);

  useEffect(() => {
    if (!loadedInterviews || autoAskedRef.current || loadingQuestion) return;
    const hasPending = interviews.some((t) => t.status === 'pending');
    if (!hasPending) {
      autoAskedRef.current = true;
      handleAskNextQuestion();
    }
  }, [loadedInterviews, interviews]);

  const handleAskNextQuestion = async (options?: {
    focusIdeaId?: string;
    focusCommentId?: string;
    skipTurnId?: string;
  }) => {
    setStudioError(null);
    setLoadingQuestion(true);
    try {
      await fetchNextQuestion({
        projectId: project.id,
        ...options,
      });
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Failed to ask next question.');
    } finally {
      setLoadingQuestion(false);
    }
  };

  const handleSubmitAnswer = async (turn: InterviewTurn, answerText: string) => {
    setStudioError(null);
    const currentQueued = interviews.filter((t) => t.status === 'answered').length;
    const nextQueued = currentQueued + 1;
    try {
      await saveInterviewAnswer(project, turn.id, answerText);

      if (nextQueued >= 3 && isOwner) {
        setGeneratingStory(true);
        try {
          const result = await triggerStoryGeneration(project.id);
          setLastUpdateSummary(result.summaryOfChanges);
          setShowRecentOnly(false);
        } finally {
          setGeneratingStory(false);
        }
      } else if (nextQueued >= 3 && !isOwner) {
        setLastUpdateSummary(
          'Thank you for sharing! Your answers are queued and ready for the biography owner to weave into the next chapter.'
        );
      }

      await handleAskNextQuestion();
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not submit your answer.');
    }
  };

  const handleGenerateStoryNow = async () => {
    if (!isOwner) return;
    setStudioError(null);
    setGeneratingStory(true);
    try {
      const result = await triggerStoryGeneration(project.id);
      setLastUpdateSummary(result.summaryOfChanges);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not update the story.');
    } finally {
      setGeneratingStory(false);
    }
  };

  const handleRunEditorialReview = async () => {
    if (!isOwner) return;
    setStudioError(null);
    setEditorialMessage(null);
    setReviewingWriting(true);
    try {
      const result = await triggerEditorialReview(project.id);
      setEditorialMessage(result.message);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not review your writing.');
    } finally {
      setReviewingWriting(false);
    }
  };

  const handleRequestRewrite = async (sectionId: string, instructions?: string) => {
    if (!isOwner) return;
    setStudioError(null);
    setRewritingSectionId(sectionId);
    setViewMode('story');
    setMode('edit');
    try {
      const preview = await requestSectionRewrite(project.id, sectionId, instructions);
      setRewritePreview(preview);
      setHighlightedSectionId(sectionId);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not draft AI rewrite.');
    } finally {
      setRewritingSectionId(null);
    }
  };

  const handleAcceptRewrite = async (preview: RewritePreview) => {
    if (!isOwner) return;
    setStudioError(null);
    const openAiComments = comments
      .filter(
        (c) =>
          c.targetType === 'section' &&
          c.targetId === preview.sectionId &&
          c.author === 'ai' &&
          c.status === 'open'
      )
      .map((c) => c.id);
    try {
      await acceptAiRewriteOnSection(
        project.id,
        preview.sectionId,
        {
          title: preview.proposedTitle,
          timeLabel: preview.proposedTimeLabel,
          content: preview.proposedContent,
        },
        openAiComments
      );
      setRewritePreview(null);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not apply rewrite.');
    }
  };

  const handleApplyReviewComments = async () => {
    if (!isOwner) return;
    setStudioError(null);
    setReviewResultMessage(null);
    setApplyingComments(true);
    try {
      const result = await applyReviewComments(project.id);
      const clarifyNote =
        result.needsInterviewCommentIds.length > 0
          ? ` ${result.needsInterviewCommentIds.length} comment${
              result.needsInterviewCommentIds.length === 1 ? ' needs' : 's need'
            } more context—click "Clarify in Interview" on them.`
          : '';
      setReviewResultMessage(`${result.summaryOfChanges}${clarifyNote}`);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not apply review comments.');
    } finally {
      setApplyingComments(false);
    }
  };

  const handleClarifyCommentInInterview = async (commentId: string) => {
    setMode('interview');
    await handleAskNextQuestion({ focusCommentId: commentId });
  };

  const handleExploreIdeaInInterview = async (ideaId: string) => {
    setMode('interview');
    await handleAskNextQuestion({ focusIdeaId: ideaId });
  };

  const handleJumpToSection = (sectionId: string) => {
    setViewMode('story');
    setShowRecentOnly(false);
    setHighlightedSectionId(sectionId);
    setTimeout(() => {
      document.getElementById(`section-${sectionId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  const openUserCommentCount = comments.filter(
    (c) => c.author === 'user' && c.status === 'open'
  ).length;
  const openAiCommentCount = comments.filter(
    (c) => c.author === 'ai' && c.status === 'open'
  ).length;
  const queuedIdeaCount = ideas.filter((i) => i.status !== 'covered').length;

  return (
    <div className="studio-shell">
      <div className="studio-toolbar">
        <div className="studio-toolbar-inner">
          <div className="studio-title-group">
            <button
              id="back-to-library-btn"
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onBackToLibrary}
            >
              <ArrowLeft size={15} />
              Library
            </button>
            <span className="studio-project-title" title={project.title}>
              {project.title}
            </span>
            {!isOwner && (
              <span className="badge badge-indigo">Contributor</span>
            )}
          </div>

          <div className="segmented-control" role="tablist" aria-label="Story views">
            <button
              id="view-tab-story"
              type="button"
              role="tab"
              aria-selected={viewMode === 'story'}
              className={`segmented-btn ${viewMode === 'story' ? 'active' : ''}`}
              onClick={() => setViewMode('story')}
            >
              <BookOpen size={14} />
              Story View
            </button>
            <button
              id="view-tab-outline"
              type="button"
              role="tab"
              aria-selected={viewMode === 'outline'}
              className={`segmented-btn ${viewMode === 'outline' ? 'active' : ''}`}
              onClick={() => setViewMode('outline')}
            >
              <Calendar size={14} />
              Outline View
            </button>
          </div>

          <div className="segmented-control" role="tablist" aria-label="Creative modes">
            <button
              id="mode-tab-interview"
              type="button"
              role="tab"
              aria-selected={mode === 'interview'}
              className={`segmented-btn ${mode === 'interview' ? 'active' : ''}`}
              onClick={() => setMode('interview')}
            >
              <MessageSquare size={14} />
              Interview
            </button>
            <button
              id="mode-tab-edit"
              type="button"
              role="tab"
              aria-selected={mode === 'edit'}
              className={`segmented-btn ${mode === 'edit' ? 'active' : ''}`}
              onClick={() => {
                setMode('edit');
                setViewMode('story');
              }}
            >
              <Feather size={14} />
              Edit
              {isOwner && openAiCommentCount > 0 && (
                <span className="count-dot">{openAiCommentCount}</span>
              )}
            </button>
            <button
              id="mode-tab-review"
              type="button"
              role="tab"
              aria-selected={mode === 'review'}
              className={`segmented-btn ${mode === 'review' ? 'active' : ''}`}
              onClick={() => setMode('review')}
            >
              <Flag size={14} />
              Review
              {openUserCommentCount > 0 && (
                <span className="count-dot">{openUserCommentCount}</span>
              )}
            </button>
            <button
              id="mode-tab-idea"
              type="button"
              role="tab"
              aria-selected={mode === 'idea'}
              className={`segmented-btn ${mode === 'idea' ? 'active' : ''}`}
              onClick={() => setMode('idea')}
            >
              <Lightbulb size={14} />
              Ideas
              {queuedIdeaCount > 0 && <span className="count-dot">{queuedIdeaCount}</span>}
            </button>
          </div>

          {isOwner && (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <button
                id="open-collab-modal-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCollabOpen(true)}
              >
                <Users size={14} />
                Collaborators{memberCount > 1 ? ` (${memberCount})` : ''}
              </button>
              <button
                id="open-share-modal-btn"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShareOpen(true)}
              >
                <Share2 size={14} />
                {project.isShared ? 'Shared' : 'Share'}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="studio-body">
        <div className="studio-canvas">
          {studioError && (
            <div className="banner banner-error" role="alert">
              <span>{studioError}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setStudioError(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {viewMode === 'story' ? (
            <StoryView
              project={project}
              sections={sections}
              comments={comments}
              mode={mode}
              isOwner={isOwner}
              currentUid={uid}
              showRecentOnly={showRecentOnly}
              onToggleRecentOnly={setShowRecentOnly}
              highlightedSectionId={highlightedSectionId}
              rewritePreview={rewritePreview}
              rewritingSectionId={rewritingSectionId}
              onSaveSectionEdit={async (sectionId, input) => {
                await saveManualSectionEdit(project.id, sectionId, input);
              }}
              onCreateManualSection={async (input) => {
                await createManualSection(project, input);
              }}
              onDeleteSection={async (sectionId) => {
                if (window.confirm('Remove this section from your biography?')) {
                  await deleteSection(sectionId);
                }
              }}
              onRequestRewrite={handleRequestRewrite}
              onAcceptRewrite={handleAcceptRewrite}
              onDiscardRewrite={() => setRewritePreview(null)}
              onAddComment={async ({ targetId, category, excerpt, body }) => {
                await addUserComment(project, {
                  targetType: 'section',
                  targetId,
                  category,
                  excerpt,
                  body,
                });
              }}
              onResolveComment={async (commentId, status) => {
                await updateCommentStatus(commentId, status);
              }}
              onClarifyCommentInInterview={handleClarifyCommentInInterview}
            />
          ) : (
            <OutlineView
              outlineItems={outlineItems}
              sections={sections}
              comments={comments}
              isOwner={isOwner}
              currentUid={uid}
              onJumpToSection={handleJumpToSection}
              onAddOutlineComment={async (input) => {
                await addUserComment(project, input);
              }}
              onResolveComment={async (commentId, status) => {
                await updateCommentStatus(commentId, status);
              }}
              onClarifyCommentInInterview={handleClarifyCommentInInterview}
            />
          )}
        </div>

        {mode === 'interview' && (
          <InterviewPanel
            project={project}
            interviews={interviews}
            ideas={ideas}
            isOwner={isOwner}
            loadingQuestion={loadingQuestion}
            generatingStory={generatingStory}
            lastUpdateSummary={lastUpdateSummary}
            onSubmitAnswer={handleSubmitAnswer}
            onSkipQuestion={(turnId) => handleAskNextQuestion({ skipTurnId: turnId })}
            onAskNextQuestion={(opts) => handleAskNextQuestion(opts)}
            onGenerateStoryNow={handleGenerateStoryNow}
            onViewRecentUpdates={() => {
              setViewMode('story');
              setShowRecentOnly(true);
            }}
            onViewFullStory={() => {
              setViewMode('story');
              setShowRecentOnly(false);
            }}
          />
        )}

        {mode === 'edit' && (
          <EditPanel
            sections={sections}
            comments={comments}
            isOwner={isOwner}
            reviewingWriting={reviewingWriting}
            editorialMessage={editorialMessage}
            onRunEditorialReview={handleRunEditorialReview}
            onJumpToSection={handleJumpToSection}
            onRequestRewrite={(secId) => handleRequestRewrite(secId)}
          />
        )}

        {mode === 'review' && (
          <ReviewPanel
            sections={sections}
            outlineItems={outlineItems}
            comments={comments}
            isOwner={isOwner}
            currentUid={uid}
            applyingComments={applyingComments}
            reviewResultMessage={reviewResultMessage}
            onApplyReviewComments={handleApplyReviewComments}
            onClarifyInInterview={handleClarifyCommentInInterview}
            onResolveComment={async (commentId, status) => {
              await updateCommentStatus(commentId, status);
            }}
            onJumpToSection={handleJumpToSection}
            onSwitchToOutline={() => setViewMode('outline')}
          />
        )}

        {mode === 'idea' && (
          <IdeaPanel
            ideas={ideas}
            isOwner={isOwner}
            currentUid={uid}
            onAddIdea={async (input: {
              category: IdeaCategory;
              title: string;
              timeHint: string;
              notes: string;
            }) => {
              await addIdeaItem(project, input);
            }}
            onDeleteIdea={async (ideaId) => {
              await deleteIdeaItem(ideaId);
            }}
            onExploreIdeaInInterview={handleExploreIdeaInInterview}
          />
        )}
      </div>

      {shareOpen && isOwner && (
        <ShareModal
          project={project}
          privateAccess={privateAccess}
          onClose={() => setShareOpen(false)}
          onToggleSharing={async (nextShared) => {
            await updateProjectSharingApi(project.id, { isShared: nextShared });
          }}
          onRegenerateLink={async () => {
            await updateProjectSharingApi(project.id, { regenerate: true });
          }}
        />
      )}

      {collabOpen && isOwner && (
        <CollaboratorsModal
          project={project}
          privateAccess={privateAccess}
          onClose={() => setCollabOpen(false)}
          onToggleInvites={async (enabled) => {
            await updateProjectInvitesApi(project.id, { invitesEnabled: enabled });
          }}
          onRegenerateInvite={async () => {
            await updateProjectInvitesApi(project.id, { regenerate: true });
          }}
          onRemoveMember={async (memberUid) => {
            await removeProjectMemberApi(project.id, memberUid);
          }}
        />
      )}
    </div>
  );
};
