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
} from 'lucide-react';
import type {
  CommentCategory,
  IdeaCategory,
  IdeaItem,
  InterviewTurn,
  OutlineItem,
  Project,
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
  updateCommentStatus,
} from '../lib/firestoreService';
import {
  applyReviewComments,
  fetchNextQuestion,
  requestSectionRewrite,
  triggerEditorialReview,
  triggerStoryGeneration,
  updateProjectSharingApi,
} from '../lib/api';
import { StoryView } from './StoryView';
import { OutlineView } from './OutlineView';
import { InterviewPanel } from './InterviewPanel';
import { EditPanel } from './EditPanel';
import { ReviewPanel } from './ReviewPanel';
import { IdeaPanel } from './IdeaPanel';
import { ShareModal } from './ShareModal';

interface StudioProps {
  uid: string;
  project: Project;
  onBackToLibrary: () => void;
}

export const Studio: React.FC<StudioProps> = ({ uid, project, onBackToLibrary }) => {
  const [viewMode, setViewMode] = useState<StoryViewMode>('story');
  const [mode, setMode] = useState<StudioMode>('interview');
  const [showRecentOnly, setShowRecentOnly] = useState(false);
  const [highlightedSectionId, setHighlightedSectionId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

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
    const unsub = subscribeProjectData(uid, project.id, {
      onSections: setSections,
      onInterviews: (turns) => {
        setInterviews(turns);
        setLoadedInterviews(true);
      },
      onIdeas: setIdeas,
      onOutline: setOutlineItems,
      onComments: setComments,
    });
    return () => unsub();
  }, [uid, project.id]);

  // Automatically ask the opening question if a brand-new project has no pending turn yet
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
      await saveInterviewAnswer(project.id, turn.id, answerText, nextQueued);

      if (nextQueued >= 3) {
        // After every 3 answers, write/update a section of the story + sync outline
        setGeneratingStory(true);
        try {
          const result = await triggerStoryGeneration(project.id);
          setLastUpdateSummary(result.summaryOfChanges);
          setShowRecentOnly(false);
        } finally {
          setGeneratingStory(false);
        }
      }

      // Queue the next interview question
      await handleAskNextQuestion();
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Could not submit your answer.');
    }
  };

  const handleGenerateStoryNow = async () => {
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
          </div>

          {/* View Switcher: Story View vs Outline View */}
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

          {/* 4 Modes */}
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
              {openAiCommentCount > 0 && (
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
              showRecentOnly={showRecentOnly}
              onToggleRecentOnly={setShowRecentOnly}
              highlightedSectionId={highlightedSectionId}
              rewritePreview={rewritePreview}
              rewritingSectionId={rewritingSectionId}
              onSaveSectionEdit={async (sectionId, input) => {
                await saveManualSectionEdit(project.id, sectionId, input);
              }}
              onCreateManualSection={async (input) => {
                await createManualSection(project.id, input);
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
                await addUserComment(project.id, {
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
              onJumpToSection={handleJumpToSection}
              onAddOutlineComment={async (input) => {
                await addUserComment(project.id, input);
              }}
              onResolveComment={async (commentId, status) => {
                await updateCommentStatus(commentId, status);
              }}
              onClarifyCommentInInterview={handleClarifyCommentInInterview}
            />
          )}
        </div>

        {/* Mode Companion Panel */}
        {mode === 'interview' && (
          <InterviewPanel
            project={project}
            interviews={interviews}
            ideas={ideas}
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
            onAddIdea={async (input: {
              category: IdeaCategory;
              title: string;
              timeHint: string;
              notes: string;
            }) => {
              await addIdeaItem(project.id, input);
            }}
            onDeleteIdea={async (ideaId) => {
              await deleteIdeaItem(ideaId);
            }}
            onExploreIdeaInInterview={handleExploreIdeaInInterview}
          />
        )}
      </div>

      {shareOpen && (
        <ShareModal
          project={project}
          onClose={() => setShareOpen(false)}
          onToggleSharing={async (nextShared) => {
            await updateProjectSharingApi(project.id, { isShared: nextShared });
          }}
          onRegenerateLink={async () => {
            await updateProjectSharingApi(project.id, { regenerate: true });
          }}
        />
      )}
    </div>
  );
};
