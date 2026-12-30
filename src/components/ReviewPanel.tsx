import React, { useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Flag,
  MessageSquare,
  Sparkles,
  X,
} from 'lucide-react';
import type { OutlineItem, StoryComment, StorySection } from '../types';

interface ReviewPanelProps {
  sections: StorySection[];
  outlineItems: OutlineItem[];
  comments: StoryComment[];
  isOwner: boolean;
  currentUid: string;
  applyingComments: boolean;
  reviewResultMessage: string | null;
  onApplyReviewComments: () => Promise<void>;
  onClarifyInInterview: (commentId: string) => Promise<void>;
  onResolveComment: (commentId: string, status: 'resolved' | 'dismissed') => Promise<void>;
  onJumpToSection: (sectionId: string) => void;
  onSwitchToOutline: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  inaccurate: 'Inaccurate',
  unclear: 'Unclear',
  style: 'Style / Voice',
  add: 'Add',
  remove: 'Remove',
  edit: 'Edit',
};

export const ReviewPanel: React.FC<ReviewPanelProps> = ({
  sections,
  outlineItems,
  comments,
  isOwner,
  currentUid,
  applyingComments,
  reviewResultMessage,
  onApplyReviewComments,
  onClarifyInInterview,
  onResolveComment,
  onJumpToSection,
  onSwitchToOutline,
}) => {
  const [showResolved, setShowResolved] = useState(false);

  const userComments = comments.filter((c) => c.author === 'user');
  const openComments = userComments.filter((c) => c.status === 'open');
  const closedComments = userComments.filter((c) => c.status !== 'open');

  const sectionMap = new Map(sections.map((s) => [s.id, s]));
  const outlineMap = new Map(outlineItems.map((i) => [i.id, i]));

  const list = showResolved ? closedComments : openComments;

  return (
    <aside className="studio-panel" aria-label="Review Mode Panel">
      <div>
        <h2 style={{ fontSize: '1.3rem' }}>Review Mode</h2>
        <p className="field-hint">
          {isOwner
            ? 'Flag anything inaccurate, unclear, or off-tone in Story View or Outline View. Apply open flags directly with AI or clarify them in Interview Mode.'
            : 'Leave flags or notes on any chapter in Story View or item in Outline View—the biography owner can apply them with AI or discuss them in Interview Mode.'}
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        {isOwner && (
          <button
            id="apply-review-comments-btn"
            type="button"
            className="btn btn-primary"
            disabled={applyingComments || openComments.length === 0}
            onClick={onApplyReviewComments}
          >
            {applyingComments ? (
              <>
                <span className="spinner" /> Applying Review Comments...
              </>
            ) : (
              <>
                <Sparkles size={15} />
                Apply {openComments.length} Open Comment{openComments.length === 1 ? '' : 's'} with
                AI
              </>
            )}
          </button>
        )}

        <div className="segmented-control" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className={`segmented-btn ${!showResolved ? 'active' : ''}`}
            onClick={() => setShowResolved(false)}
          >
            Open ({openComments.length})
          </button>
          <button
            type="button"
            className={`segmented-btn ${showResolved ? 'active' : ''}`}
            onClick={() => setShowResolved(true)}
          >
            Resolved ({closedComments.length})
          </button>
        </div>
      </div>

      {reviewResultMessage && (
        <div className="banner banner-success">
          <span style={{ display: 'inline-flex', gap: '0.45rem', alignItems: 'flex-start' }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            {reviewResultMessage}
          </span>
        </div>
      )}

      {list.length === 0 ? (
        <div className="empty-state" style={{ padding: '1.75rem 0.75rem' }}>
          <Flag size={22} color="var(--ochre)" />
          <p style={{ fontSize: '0.88rem' }}>
            {showResolved
              ? 'No resolved review notes yet.'
              : 'No open flags yet. Click "Flag / Comment" on any section in Story View or any item in Outline View.'}
          </p>
        </div>
      ) : (
        <div className="comment-stack" style={{ marginTop: 0 }}>
          {list.map((c) => {
            const sec = c.targetType === 'section' ? sectionMap.get(c.targetId) : null;
            const outline =
              c.targetType === 'outline_item' ? outlineMap.get(c.targetId) : null;
            const canDismiss = isOwner || c.createdByUid === currentUid;

            return (
              <div
                key={c.id}
                className={`comment-card ${c.status !== 'open' ? 'resolved' : ''}`}
              >
                <div className="comment-header">
                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="badge badge-ochre">
                      {CATEGORY_LABELS[c.category] || c.category}
                    </span>
                    <span className="badge badge-neutral">
                      {c.targetType === 'section' ? 'Story' : 'Outline'}
                    </span>
                    {c.createdByName && (
                      <span className="field-hint">by {c.createdByName}</span>
                    )}
                  </div>

                  {c.status === 'open' && canDismiss && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onResolveComment(c.id, 'dismissed')}
                      title="Dismiss flag"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {sec && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ alignSelf: 'flex-start', padding: '0.1rem 0.35rem', fontSize: '0.78rem' }}
                    onClick={() => onJumpToSection(sec.id)}
                  >
                    <BookOpen size={12} /> {sec.title}
                  </button>
                )}

                {outline && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ alignSelf: 'flex-start', padding: '0.1rem 0.35rem', fontSize: '0.78rem' }}
                    onClick={onSwitchToOutline}
                  >
                    <Calendar size={12} /> {outline.title}
                  </button>
                )}

                {c.targetType === 'outline_general' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ alignSelf: 'flex-start', padding: '0.1rem 0.35rem', fontSize: '0.78rem' }}
                    onClick={onSwitchToOutline}
                  >
                    <Calendar size={12} /> General Timeline Addition
                  </button>
                )}

                {c.excerpt && <div className="comment-excerpt">&ldquo;{c.excerpt}&rdquo;</div>}
                <p>{c.body}</p>

                {c.resolutionNote && (
                  <p className="field-hint" style={{ color: 'var(--sage)' }}>
                    Resolution: {c.resolutionNote}
                  </p>
                )}

                {c.status === 'open' && (
                  <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.2rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onClarifyInInterview(c.id)}
                    >
                      <MessageSquare size={12} /> Clarify in Interview
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};
