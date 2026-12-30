import React, { useState } from 'react';
import {
  Check,
  Edit3,
  Feather,
  Flag,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  X,
  MessageSquare,
} from 'lucide-react';
import type {
  CommentCategory,
  Project,
  RewritePreview,
  StoryComment,
  StorySection,
  StudioMode,
} from '../types';

interface StoryViewProps {
  project: Project;
  sections: StorySection[];
  comments: StoryComment[];
  mode: StudioMode;
  isOwner: boolean;
  currentUid: string;
  showRecentOnly: boolean;
  onToggleRecentOnly: (recentOnly: boolean) => void;
  highlightedSectionId: string | null;
  rewritePreview: RewritePreview | null;
  rewritingSectionId: string | null;
  onSaveSectionEdit: (
    sectionId: string,
    input: { title: string; timeLabel: string; content: string }
  ) => Promise<void>;
  onCreateManualSection: (input: {
    title: string;
    timeLabel: string;
    content: string;
    order: number;
  }) => Promise<void>;
  onDeleteSection: (sectionId: string) => Promise<void>;
  onRequestRewrite: (sectionId: string, instructions?: string) => Promise<void>;
  onAcceptRewrite: (preview: RewritePreview) => Promise<void>;
  onDiscardRewrite: () => void;
  onAddComment: (input: {
    targetId: string;
    category: CommentCategory;
    excerpt: string;
    body: string;
  }) => Promise<void>;
  onResolveComment: (commentId: string, status: 'resolved' | 'dismissed') => Promise<void>;
  onClarifyCommentInInterview: (commentId: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<CommentCategory, string> = {
  inaccurate: 'Inaccurate',
  unclear: 'Unclear',
  style: 'Style / Voice',
  add: 'Add Detail',
  remove: 'Remove',
  edit: 'Edit Request',
  ai_prose: 'AI Prose Suggestion',
  ai_consistency: 'AI Consistency Check',
};

export const StoryView: React.FC<StoryViewProps> = ({
  project,
  sections,
  comments,
  mode,
  isOwner,
  currentUid,
  showRecentOnly,
  onToggleRecentOnly,
  highlightedSectionId,
  rewritePreview,
  rewritingSectionId,
  onSaveSectionEdit,
  onCreateManualSection,
  onDeleteSection,
  onRequestRewrite,
  onAcceptRewrite,
  onDiscardRewrite,
  onAddComment,
  onResolveComment,
  onClarifyCommentInInterview,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTimeLabel, setEditTimeLabel] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [addingManual, setAddingManual] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTimeLabel, setNewTimeLabel] = useState('');
  const [newContent, setNewContent] = useState('');

  const [commentingSectionId, setCommentingSectionId] = useState<string | null>(null);
  const [commentCategory, setCommentCategory] = useState<CommentCategory>('inaccurate');
  const [commentExcerpt, setCommentExcerpt] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [savingComment, setSavingComment] = useState(false);

  const [rewriteInstructions, setRewriteInstructions] = useState('');

  const recentSet = new Set(project.recentSectionIds || []);
  const hasRecent = recentSet.size > 0;
  const visibleSections =
    showRecentOnly && hasRecent
      ? sections.filter((s) => recentSet.has(s.id))
      : sections;

  const beginEdit = (sec: StorySection) => {
    setEditingId(sec.id);
    setEditTitle(sec.title);
    setEditTimeLabel(sec.timeLabel || '');
    setEditContent(sec.content);
  };

  const handleSaveEdit = async (sectionId: string) => {
    if (!editTitle.trim() || !editContent.trim()) return;
    setSavingEdit(true);
    try {
      await onSaveSectionEdit(sectionId, {
        title: editTitle,
        timeLabel: editTimeLabel,
        content: editContent,
      });
      setEditingId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setSavingEdit(true);
    try {
      const nextOrder =
        sections.reduce((max, s) => Math.max(max, s.order ?? 0), 0) + 10;
      await onCreateManualSection({
        title: newTitle,
        timeLabel: newTimeLabel,
        content: newContent,
        order: nextOrder,
      });
      setNewTitle('');
      setNewTimeLabel('');
      setNewContent('');
      setAddingManual(false);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent, sectionId: string) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setSavingComment(true);
    try {
      await onAddComment({
        targetId: sectionId,
        category: commentCategory,
        excerpt: commentExcerpt,
        body: commentBody,
      });
      setCommentBody('');
      setCommentExcerpt('');
      setCommentingSectionId(null);
    } finally {
      setSavingComment(false);
    }
  };

  return (
    <section className="manuscript-sheet" aria-label="Biography Story View">
      <div className="manuscript-header">
        <div>
          <p className="hero-kicker" style={{ marginBottom: '0.35rem' }}>
            {project.subjectRelationship === 'Myself'
              ? `Memoir of ${project.subjectName}`
              : `Biography of ${project.subjectName}`}
          </p>
          <h1 className="manuscript-title">{project.title}</h1>
          {project.description && (
            <p className="manuscript-subtitle">{project.description}</p>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          {hasRecent && (
            <div className="segmented-control" role="group" aria-label="Story scope filter">
              <button
                id="story-filter-all"
                type="button"
                className={`segmented-btn ${!showRecentOnly ? 'active' : ''}`}
                onClick={() => onToggleRecentOnly(false)}
              >
                Entire Story ({sections.length})
              </button>
              <button
                id="story-filter-recent"
                type="button"
                className={`segmented-btn ${showRecentOnly ? 'active' : ''}`}
                onClick={() => onToggleRecentOnly(true)}
              >
                Recent Updates ({recentSet.size})
              </button>
            </div>
          )}

          {mode === 'edit' && isOwner && (
            <button
              id="add-manual-section-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setAddingManual((prev) => !prev)}
            >
              <Plus size={15} />
              Write Section
            </button>
          )}
        </div>
      </div>

      {showRecentOnly && hasRecent && (
        <div className="banner banner-info" style={{ marginBottom: '1.25rem' }}>
          <span>
            Showing only the {visibleSections.length} section
            {visibleSections.length === 1 ? '' : 's'} drafted or updated from your latest
            interview answers.
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onToggleRecentOnly(false)}
          >
            Read Full Story
          </button>
        </div>
      )}

      {addingManual && (
        <form
          className="comment-composer"
          style={{ marginBottom: '1.75rem' }}
          onSubmit={handleCreateManual}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.2rem' }}>Write a New Section in Your Own Words</h3>
            <span className="badge badge-sage">
              <Shield size={12} /> Protected from direct AI edits
            </span>
          </div>
          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="manual-sec-title">Section Title</label>
              <input
                id="manual-sec-title"
                className="input"
                type="text"
                maxLength={200}
                placeholder="e.g., Sunday Dinners at Oakwood"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="manual-sec-time">Time / Era Label (optional)</label>
              <input
                id="manual-sec-time"
                className="input"
                type="text"
                maxLength={120}
                placeholder="e.g., Late 1980s, Summer 2004"
                value={newTimeLabel}
                onChange={(e) => setNewTimeLabel(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="manual-sec-content">Your Story</label>
            <textarea
              id="manual-sec-content"
              className="textarea textarea-prose"
              maxLength={20000}
              placeholder="Write freely in your own voice..."
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAddingManual(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={savingEdit}
            >
              {savingEdit ? 'Saving...' : 'Save Section'}
            </button>
          </div>
        </form>
      )}

      {visibleSections.length === 0 ? (
        <div className="empty-state">
          <Feather size={28} color="var(--accent)" />
          <h2 style={{ fontSize: '1.45rem' }}>Your manuscript begins here</h2>
          <p style={{ maxWidth: '46ch' }}>
            Answer 3 questions in <strong>Interview Mode</strong> to weave your first
            chapter automatically—or switch to <strong>Edit Mode</strong> to write a
            section directly in your own words.
          </p>
        </div>
      ) : (
        visibleSections.map((sec) => {
          const sectionComments = comments.filter(
            (c) => c.targetType === 'section' && c.targetId === sec.id && c.status === 'open'
          );
          const isEditing = editingId === sec.id;
          const isHighlighted =
            highlightedSectionId === sec.id ||
            (showRecentOnly && recentSet.has(sec.id));
          const isRewriting = rewritingSectionId === sec.id;
          const activePreview =
            rewritePreview && rewritePreview.sectionId === sec.id ? rewritePreview : null;

          return (
            <article
              key={sec.id}
              id={`section-${sec.id}`}
              className={`section-block ${isHighlighted ? 'highlighted' : ''}`}
            >
              <div className="section-meta-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {sec.timeLabel && (
                    <span className="section-time-label">{sec.timeLabel}</span>
                  )}
                  {recentSet.has(sec.id) && (
                    <span className="badge badge-accent">Recently updated</span>
                  )}
                </div>

                {sec.authorType === 'user' ? (
                  <span
                    className="badge badge-sage"
                    title="Manually written or edited by you. AI will never edit this directly—only leave comments unless you choose Rewrite with AI."
                  >
                    <Shield size={12} /> Your words · Protected
                  </span>
                ) : (
                  <span className="badge badge-neutral">Drafted with AI</span>
                )}
              </div>

              {isEditing ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', marginTop: '0.5rem' }}>
                  <div className="form-grid-2">
                    <div className="field">
                      <label>Title</label>
                      <input
                        className="input"
                        value={editTitle}
                        maxLength={200}
                        onChange={(e) => setEditTitle(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Time / Era Label</label>
                      <input
                        className="input"
                        value={editTimeLabel}
                        maxLength={120}
                        placeholder="e.g., Summer 1994"
                        onChange={(e) => setEditTimeLabel(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>Prose</label>
                    <textarea
                      className="textarea textarea-prose"
                      maxLength={20000}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                    />
                    <span className="field-hint">
                      Saving marks this section as <strong>Your words · Protected</strong>, so
                      AI won&apos;t overwrite it directly.
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={savingEdit}
                      onClick={() => handleSaveEdit(sec.id)}
                    >
                      <Check size={14} />
                      {savingEdit ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="section-heading">{sec.title}</h2>
                  <div className="section-prose">
                    {sec.content
                      .split(/\n{2,}/)
                      .filter((p) => p.trim().length > 0)
                      .map((para, i) => (
                        <p key={i}>{para}</p>
                      ))}
                  </div>

                  <div className="section-actions">
                    {mode === 'edit' && isOwner && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => beginEdit(sec)}
                        >
                          <Edit3 size={14} />
                          Edit Text
                        </button>
                        {sec.authorType === 'user' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isRewriting}
                            onClick={() => onRequestRewrite(sec.id, rewriteInstructions)}
                          >
                            {isRewriting ? (
                              <>
                                <span className="spinner" /> Drafting Rewrite...
                              </>
                            ) : (
                              <>
                                <Sparkles size={14} />
                                Rewrite with AI
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          onClick={() => onDeleteSection(sec.id)}
                        >
                          <Trash2 size={14} />
                          Remove
                        </button>
                      </>
                    )}

                    {(mode === 'review' || mode === 'interview' || !isOwner) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setCommentingSectionId((prev) => (prev === sec.id ? null : sec.id))
                        }
                      >
                        <Flag size={14} />
                        Flag / Comment
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* Opt-in Rewrite with AI preview */}
              {activePreview && (
                <div className="rewrite-preview-box">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                    }}
                  >
                    <strong style={{ color: 'var(--indigo-ink)' }}>
                      <Sparkles size={14} style={{ verticalAlign: 'middle' }} /> Proposed AI
                      Rewrite
                    </strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={onDiscardRewrite}
                    >
                      <X size={14} /> Keep My Words
                    </button>
                  </div>
                  <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                    {activePreview.explanation}
                  </p>
                  <div className="rewrite-columns">
                    <div>
                      <span className="field-hint" style={{ display: 'block', marginBottom: 4 }}>
                        Your Current Text
                      </span>
                      <div className="rewrite-col">{sec.content}</div>
                    </div>
                    <div>
                      <span className="field-hint" style={{ display: 'block', marginBottom: 4 }}>
                        Proposed Rewrite ({activePreview.proposedTitle})
                      </span>
                      <div className="rewrite-col">{activePreview.proposedContent}</div>
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`rewrite-note-${sec.id}`}>
                      Want a different direction? (optional instruction)
                    </label>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <input
                        id={`rewrite-note-${sec.id}`}
                        className="input"
                        placeholder="e.g., Keep it shorter and warmer, keep my exact opening sentence..."
                        value={rewriteInstructions}
                        onChange={(e) => setRewriteInstructions(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isRewriting}
                        onClick={() => onRequestRewrite(sec.id, rewriteInstructions)}
                      >
                        Try Again
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={onDiscardRewrite}
                    >
                      Keep My Original
                    </button>
                    <button
                      type="button"
                      className="btn btn-sage btn-sm"
                      onClick={() => onAcceptRewrite(activePreview)}
                    >
                      <Check size={14} />
                      Accept AI Rewrite
                    </button>
                  </div>
                </div>
              )}

              {/* Comment composer */}
              {commentingSectionId === sec.id && (
                <form
                  className="comment-composer"
                  onSubmit={(e) => handleSubmitComment(e, sec.id)}
                >
                  <strong style={{ fontSize: '0.9rem' }}>
                    Add a Review Flag on &ldquo;{sec.title}&rdquo;
                  </strong>
                  <div className="form-grid-2">
                    <div className="field">
                      <label>Issue Type</label>
                      <select
                        className="select"
                        value={commentCategory}
                        onChange={(e) =>
                          setCommentCategory(e.target.value as CommentCategory)
                        }
                      >
                        <option value="inaccurate">Inaccurate fact or date</option>
                        <option value="unclear">Unclear or confusing</option>
                        <option value="style">Style / phrasing I don&apos;t like</option>
                        <option value="add">Add missing detail</option>
                        <option value="remove">Remove something</option>
                        <option value="edit">General edit request</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Quoted phrase (optional)</label>
                      <input
                        className="input"
                        maxLength={500}
                        placeholder="Paste a short snippet if helpful..."
                        value={commentExcerpt}
                        onChange={(e) => setCommentExcerpt(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>What should change?</label>
                    <textarea
                      className="textarea"
                      maxLength={2000}
                      placeholder="e.g., It was my Uncle Ray, not Uncle Paul, who taught me to fish."
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      required
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setCommentingSectionId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={savingComment}
                    >
                      {savingComment ? 'Saving...' : 'Save Flag'}
                    </button>
                  </div>
                </form>
              )}

              {/* Open comments (user + AI editorial notes) */}
              {sectionComments.length > 0 && (
                <div className="comment-stack">
                  {sectionComments.map((c) => {
                    const canDismiss = isOwner || c.createdByUid === currentUid;
                    return (
                      <div
                        key={c.id}
                        className={`comment-card ${c.author === 'ai' ? 'ai-comment' : ''}`}
                      >
                        <div className="comment-header">
                          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            <span
                              className={`badge ${
                                c.author === 'ai' ? 'badge-indigo' : 'badge-ochre'
                              }`}
                            >
                              {CATEGORY_LABELS[c.category] || c.category}
                            </span>
                            <span className="field-hint">
                              {c.author === 'ai'
                                ? 'AI Editorial Note'
                                : c.createdByName
                                ? `Flag by ${c.createdByName}`
                                : 'Review Flag'}
                            </span>
                          </div>

                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            {isOwner && c.author === 'ai' && sec.authorType === 'user' && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={isRewriting}
                                onClick={() => onRequestRewrite(sec.id)}
                              >
                                <Sparkles size={12} />
                                Rewrite with AI
                              </button>
                            )}
                            {c.author === 'user' && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => onClarifyCommentInInterview(c.id)}
                                title="Discuss this flag in Interview mode"
                              >
                                <MessageSquare size={12} />
                                Clarify in Interview
                              </button>
                            )}
                            {canDismiss && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => onResolveComment(c.id, 'dismissed')}
                                title="Dismiss note"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        {c.excerpt && (
                          <div className="comment-excerpt">&ldquo;{c.excerpt}&rdquo;</div>
                        )}
                        <p>{c.body}</p>
                        {c.suggestedText && (
                          <div className="comment-suggestion">
                            <span className="field-hint" style={{ display: 'block', marginBottom: 2 }}>
                              Suggested phrasing:
                            </span>
                            {c.suggestedText}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })
      )}
    </section>
  );
};
