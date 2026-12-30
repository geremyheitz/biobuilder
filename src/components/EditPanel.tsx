import React from 'react';
import { CheckCircle2, Shield, Sparkles, BookOpen, Lock } from 'lucide-react';
import type { StoryComment, StorySection } from '../types';

interface EditPanelProps {
  sections: StorySection[];
  comments: StoryComment[];
  isOwner: boolean;
  reviewingWriting: boolean;
  editorialMessage: string | null;
  onRunEditorialReview: () => Promise<void>;
  onJumpToSection: (sectionId: string) => void;
  onRequestRewrite: (sectionId: string) => Promise<void>;
}

export const EditPanel: React.FC<EditPanelProps> = ({
  sections,
  comments,
  isOwner,
  reviewingWriting,
  editorialMessage,
  onRunEditorialReview,
  onJumpToSection,
  onRequestRewrite,
}) => {
  const userSections = sections.filter((s) => s.authorType === 'user');
  const aiComments = comments.filter((c) => c.author === 'ai' && c.status === 'open');
  const sectionMap = new Map(sections.map((s) => [s.id, s]));

  if (!isOwner) {
    return (
      <aside className="studio-panel" aria-label="Edit Mode Panel">
        <div>
          <h2 style={{ fontSize: '1.3rem' }}>Edit Mode</h2>
          <p className="field-hint">
            Read-only for Contributors.
          </p>
        </div>

        <div className="banner banner-info" style={{ flexDirection: 'column', gap: '0.45rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}>
            <Lock size={15} />
            <span>Direct chapter editing is owner-only</span>
          </div>
          <p style={{ fontSize: '0.86rem' }}>
            You can contribute memories in <strong>Interview Mode</strong>, drop topics into
            the <strong>Idea Bank</strong>, or leave suggestions and corrections in{' '}
            <strong>Review Mode</strong> and <strong>Outline View</strong>.
          </p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="studio-panel" aria-label="Edit Mode Panel">
      <div>
        <h2 style={{ fontSize: '1.3rem' }}>Edit Mode</h2>
        <p className="field-hint">
          Write directly in your own words. Any section you write or edit is automatically
          protected from direct AI changes.
        </p>
      </div>

      <div
        style={{
          background: 'var(--sage-soft)',
          border: '1px solid #c5dece',
          borderRadius: 'var(--radius-md)',
          padding: '0.9rem 1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.45rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--sage)', fontWeight: 600 }}>
          <Shield size={16} />
          <span>
            {userSections.length} Protected Section{userSections.length === 1 ? '' : 's'}
          </span>
        </div>
        <p style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
          AI will never alter your manually written text. Run an editorial check to receive
          prose polish suggestions and consistency checks as comments, then choose{' '}
          <strong>Rewrite with AI</strong> only if you want to preview a revision.
        </p>
        <button
          id="run-editorial-review-btn"
          type="button"
          className="btn btn-sage btn-sm"
          style={{ alignSelf: 'flex-start', marginTop: '0.25rem' }}
          disabled={reviewingWriting || userSections.length === 0}
          onClick={onRunEditorialReview}
        >
          {reviewingWriting ? (
            <>
              <span className="spinner" /> Reviewing Your Writing...
            </>
          ) : (
            <>
              <Sparkles size={14} /> Check My Writing with AI
            </>
          )}
        </button>
      </div>

      {editorialMessage && (
        <div className="banner banner-info">
          <span style={{ display: 'inline-flex', gap: '0.45rem', alignItems: 'flex-start' }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            {editorialMessage}
          </span>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <span className="field-hint" style={{ fontWeight: 600 }}>
          AI Editorial Notes on Your Writing ({aiComments.length})
        </span>

        {aiComments.length === 0 ? (
          <p className="field-hint">
            No open AI notes right now. Edit or add a section on the left, then click{' '}
            <em>Check My Writing with AI</em> for feedback on prose and story consistency.
          </p>
        ) : (
          aiComments.map((c) => {
            const sec = sectionMap.get(c.targetId);
            return (
              <div key={c.id} className="comment-card ai-comment">
                <div className="comment-header">
                  <span className="badge badge-indigo">
                    {c.category === 'ai_consistency' ? 'Consistency' : 'Prose'}
                  </span>
                  {sec && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0.15rem 0.4rem', fontSize: '0.76rem' }}
                      onClick={() => onJumpToSection(sec.id)}
                    >
                      <BookOpen size={12} /> {sec.title}
                    </button>
                  )}
                </div>
                <p>{c.body}</p>
                {sec && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => onRequestRewrite(sec.id)}
                  >
                    <Sparkles size={12} /> Rewrite Section with AI
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
