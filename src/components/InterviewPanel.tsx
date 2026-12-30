import React, { useState } from 'react';
import {
  BookOpen,
  Lightbulb,
  Send,
  SkipForward,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import type { IdeaItem, InterviewTurn, Project } from '../types';

interface InterviewPanelProps {
  project: Project;
  interviews: InterviewTurn[];
  ideas: IdeaItem[];
  isOwner: boolean;
  loadingQuestion: boolean;
  generatingStory: boolean;
  lastUpdateSummary: string | null;
  onSubmitAnswer: (turn: InterviewTurn, answer: string) => Promise<void>;
  onSkipQuestion: (turnId: string) => Promise<void>;
  onAskNextQuestion: (options?: { focusIdeaId?: string }) => Promise<void>;
  onGenerateStoryNow: () => Promise<void>;
  onViewRecentUpdates: () => void;
  onViewFullStory: () => void;
}

const QUESTION_TYPE_META: Record<
  InterviewTurn['questionType'],
  { label: string; badgeClass: string }
> = {
  detail: { label: 'Adding Detail', badgeClass: 'badge-accent' },
  clarify: { label: 'Clarifying Detail', badgeClass: 'badge-indigo' },
  idea_followup: { label: 'From Idea Bank', badgeClass: 'badge-sage' },
  review_followup: { label: 'Clarifying Review Note', badgeClass: 'badge-ochre' },
};

export const InterviewPanel: React.FC<InterviewPanelProps> = ({
  project,
  interviews,
  ideas,
  isOwner,
  loadingQuestion,
  generatingStory,
  lastUpdateSummary,
  onSubmitAnswer,
  onSkipQuestion,
  onAskNextQuestion,
  onGenerateStoryNow,
  onViewRecentUpdates,
  onViewFullStory,
}) => {
  const [answer, setAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const pendingTurn = interviews.find((t) => t.status === 'pending') || null;
  const queuedAnswered = interviews.filter((t) => t.status === 'answered');
  const answeredCount = Math.min(queuedAnswered.length, 3);
  const historyTurns = interviews
    .filter((t) => t.status === 'answered' || t.status === 'incorporated')
    .slice()
    .reverse();
  const queuedIdeas = ideas.filter((i) => i.status !== 'covered');

  const handleAnswerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTurn || !answer.trim() || submitting || generatingStory) return;
    setSubmitting(true);
    try {
      const text = answer.trim();
      setAnswer('');
      await onSubmitAnswer(pendingTurn, text);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside className="studio-panel" aria-label="Interview Mode Panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
        <div>
          <h2 style={{ fontSize: '1.3rem' }}>Interview Mode</h2>
          <p className="field-hint">
            {isOwner
              ? 'Every 3 answers weaves a new chapter & updates your timeline.'
              : 'Share your memories and perspective—the biography owner will weave answers into upcoming chapters.'}
          </p>
        </div>
      </div>

      {/* Progress toward next 3-answer story update */}
      <div
        style={{
          background: 'var(--bg-linen)',
          borderRadius: 'var(--radius-md)',
          padding: '0.75rem 0.9rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div className="progress-dots" aria-label={`${answeredCount} of 3 answers ready`}>
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className={`progress-dot ${idx < answeredCount ? 'filled' : ''}`}
              />
            ))}
          </div>
          <span style={{ fontSize: '0.83rem', fontWeight: 500 }}>
            {queuedAnswered.length} answer{queuedAnswered.length === 1 ? '' : 's'} queued
            {queuedAnswered.length < 3 ? ' (3 per chapter)' : ' · ready to weave'}
          </span>
        </div>

        {isOwner && queuedAnswered.length > 0 && (
          <button
            id="update-story-now-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={generatingStory}
            onClick={onGenerateStoryNow}
          >
            {generatingStory ? (
              <>
                <span className="spinner" /> Writing...
              </>
            ) : (
              <>
                <Sparkles size={13} /> Update Now
              </>
            )}
          </button>
        )}
      </div>

      {generatingStory && (
        <div className="banner banner-info">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
            <span className="spinner" />
            Weaving answers into the biography and syncing the timeline...
          </span>
        </div>
      )}

      {lastUpdateSummary && !generatingStory && (
        <div className="banner banner-success" style={{ flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem' }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{lastUpdateSummary}</span>
          </div>
          {isOwner && project.recentSectionIds && project.recentSectionIds.length > 0 && (
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sage btn-sm"
                onClick={onViewRecentUpdates}
              >
                Read Recent Updates
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onViewFullStory}
              >
                <BookOpen size={13} /> Full Story
              </button>
            </div>
          )}
        </div>
      )}

      {/* Current question */}
      {loadingQuestion ? (
        <div className="question-box" style={{ alignItems: 'center', padding: '2rem 1rem' }}>
          <span className="spinner" />
          <span className="field-hint">Thinking of the next question...</span>
        </div>
      ) : pendingTurn ? (
        <form className="question-box" onSubmit={handleAnswerSubmit}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              className={`badge ${
                QUESTION_TYPE_META[pendingTurn.questionType]?.badgeClass || 'badge-accent'
              }`}
            >
              {QUESTION_TYPE_META[pendingTurn.questionType]?.label || 'Interview'}
            </span>
            <button
              id="skip-question-btn"
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={submitting || generatingStory}
              onClick={() => onSkipQuestion(pendingTurn.id)}
              title="Skip and ask a different question"
            >
              <SkipForward size={13} />
              Skip
            </button>
          </div>

          <p className="question-text">{pendingTurn.question}</p>

          <div className="field">
            <label htmlFor="interview-answer-input" style={{ display: 'none' }}>
              Your answer
            </label>
            <textarea
              id="interview-answer-input"
              className="textarea"
              rows={4}
              maxLength={10000}
              placeholder="Share whatever comes to mind—names, small details, feelings, approximate dates..."
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              disabled={submitting || generatingStory}
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              id="submit-answer-btn"
              type="submit"
              className="btn btn-primary"
              disabled={!answer.trim() || submitting || generatingStory}
            >
              {submitting ? (
                <>
                  <span className="spinner" /> Saving...
                </>
              ) : (
                <>
                  <Send size={14} />
                  {isOwner && queuedAnswered.length >= 2
                    ? 'Submit Answer & Draft Chapter'
                    : 'Submit Answer'}
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="question-box" style={{ alignItems: 'center', textAlign: 'center' }}>
          <p className="field-hint">Ready for your next interview question?</p>
          <button
            id="ask-next-question-btn"
            type="button"
            className="btn btn-primary btn-sm"
            disabled={loadingQuestion || generatingStory}
            onClick={() => onAskNextQuestion()}
          >
            <Sparkles size={14} /> Ask Next Question
          </button>
        </div>
      )}

      {/* Quick Idea Bank Topic Picker */}
      {queuedIdeas.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <span
            className="field-hint"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}
          >
            <Lightbulb size={13} color="var(--accent)" />
            Steer interview to an Idea Bank topic:
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {queuedIdeas.slice(0, 6).map((idea) => (
              <button
                key={idea.id}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '0.78rem', padding: '0.28rem 0.6rem' }}
                disabled={loadingQuestion || generatingStory}
                onClick={() => onAskNextQuestion({ focusIdeaId: idea.id })}
              >
                {idea.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Recent Q&A History with Contributor Attribution */}
      {historyTurns.length > 0 && (
        <div className="history-list">
          <span className="field-hint" style={{ fontWeight: 600 }}>
            Recent Answers ({historyTurns.length})
          </span>
          {historyTurns.slice(0, 8).map((turn) => (
            <div key={turn.id} className="history-turn">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.4rem' }}>
                <span className="history-q">{turn.question}</span>
                <span
                  className={`badge ${
                    turn.status === 'incorporated' ? 'badge-sage' : 'badge-ochre'
                  }`}
                  style={{ flexShrink: 0, height: 'fit-content' }}
                >
                  {turn.status === 'incorporated' ? 'In Story' : 'Queued'}
                </span>
              </div>
              <p className="history-a">{turn.answer}</p>
              {turn.answeredByName && (
                <span className="field-hint" style={{ fontSize: '0.75rem' }}>
                  Answered by <strong>{turn.answeredByName}</strong>
                  {turn.answeredByRelationship ? ` · ${turn.answeredByRelationship}` : ''}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
};
