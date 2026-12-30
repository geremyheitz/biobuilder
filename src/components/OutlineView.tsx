import React, { useState } from 'react';
import {
  BookOpen,
  Calendar,
  Flag,
  MapPin,
  Plus,
  Users,
  X,
  MessageSquare,
} from 'lucide-react';
import type {
  CommentCategory,
  OutlineItem,
  StoryComment,
  StorySection,
} from '../types';

interface OutlineViewProps {
  outlineItems: OutlineItem[];
  sections: StorySection[];
  comments: StoryComment[];
  isOwner: boolean;
  currentUid: string;
  onJumpToSection: (sectionId: string) => void;
  onAddOutlineComment: (input: {
    targetType: 'outline_item' | 'outline_general';
    targetId: string;
    category: CommentCategory;
    body: string;
  }) => Promise<void>;
  onResolveComment: (commentId: string, status: 'resolved' | 'dismissed') => Promise<void>;
  onClarifyCommentInInterview: (commentId: string) => Promise<void>;
}

const OUTLINE_COMMENT_LABELS: Partial<Record<CommentCategory, string>> = {
  add: 'Add to Outline',
  remove: 'Remove from Outline',
  edit: 'Edit Outline Item',
  inaccurate: 'Inaccurate',
  unclear: 'Unclear',
  style: 'Style',
};

export const OutlineView: React.FC<OutlineViewProps> = ({
  outlineItems,
  sections,
  comments,
  isOwner,
  currentUid,
  onJumpToSection,
  onAddOutlineComment,
  onResolveComment,
  onClarifyCommentInInterview,
}) => {
  const [activeTargetId, setActiveTargetId] = useState<string | null>(null);
  const [addingGeneral, setAddingGeneral] = useState(false);
  const [category, setCategory] = useState<CommentCategory>('edit');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);

  const people = outlineItems.filter((item) => item.kind === 'person');
  const timelineEventsAndPeriods = outlineItems.filter((item) => item.kind !== 'person');
  const sectionMap = new Map(sections.map((s) => [s.id, s]));

  const generalOutlineComments = comments.filter(
    (c) => c.targetType === 'outline_general' && c.status === 'open'
  );

  const handleSubmitItemComment = async (e: React.FormEvent, itemId: string) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    try {
      await onAddOutlineComment({
        targetType: 'outline_item',
        targetId: itemId,
        category,
        body,
      });
      setBody('');
      setActiveTargetId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitGeneralComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSaving(true);
    try {
      await onAddOutlineComment({
        targetType: 'outline_general',
        targetId: '',
        category: 'add',
        body,
      });
      setBody('');
      setAddingGeneral(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="outline-sheet" aria-label="Biography Timeline Outline View">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: '1rem',
          paddingBottom: '1.25rem',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div>
          <p className="hero-kicker" style={{ marginBottom: '0.25rem' }}>
            Story Timeline &amp; Cast
          </p>
          <h1 style={{ fontSize: '1.9rem' }}>Visual Outline</h1>
          <p className="field-hint" style={{ fontSize: '0.9rem', marginTop: '0.25rem' }}>
            Inspect periods, events, and people at a glance. Spot something missing or
            inaccurate? Leave an Add, Remove, or Edit comment—it resolves right alongside
            your Story review flags.
          </p>
        </div>

        <button
          id="outline-add-comment-btn"
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            setAddingGeneral((prev) => !prev);
            setActiveTargetId(null);
            setBody('');
          }}
        >
          <Plus size={15} />
          Request Missing Item
        </button>
      </div>

      {addingGeneral && (
        <form className="comment-composer" onSubmit={handleSubmitGeneralComment}>
          <strong style={{ fontSize: '0.92rem' }}>
            Comment to Add a Missing Period, Event, or Person
          </strong>
          <div className="field">
            <label htmlFor="general-outline-comment">What&apos;s missing from the timeline?</label>
            <textarea
              id="general-outline-comment"
              className="textarea"
              maxLength={2000}
              placeholder="e.g., Add our two years living in Austin (2006–2008) and mention my neighbor Marcus."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAddingGeneral(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save Outline Comment'}
            </button>
          </div>
        </form>
      )}

      {generalOutlineComments.length > 0 && (
        <div className="comment-stack" style={{ marginTop: 0 }}>
          {generalOutlineComments.map((c) => {
            const canDismiss = isOwner || c.createdByUid === currentUid;
            return (
              <div key={c.id} className="comment-card">
                <div className="comment-header">
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="badge badge-ochre">
                      {OUTLINE_COMMENT_LABELS[c.category] || 'Add to Outline'}
                    </span>
                    {c.createdByName && (
                      <span className="field-hint">by {c.createdByName}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onClarifyCommentInInterview(c.id)}
                    >
                      <MessageSquare size={12} /> Clarify in Interview
                    </button>
                    {canDismiss && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onResolveComment(c.id, 'dismissed')}
                        title="Dismiss"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <p>{c.body}</p>
              </div>
            );
          })}
        </div>
      )}

      {outlineItems.length === 0 ? (
        <div className="empty-state">
          <Calendar size={28} color="var(--accent)" />
          <h2 style={{ fontSize: '1.4rem' }}>Your timeline will appear here</h2>
          <p style={{ maxWidth: '46ch' }}>
            As soon as your first chapter is drafted in Interview Mode—or after you run an
            editorial check on sections you wrote—periods, events, and people will populate
            this visual timeline automatically.
          </p>
        </div>
      ) : (
        <>
          {/* People Roster */}
          {people.length > 0 && (
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.85rem',
                }}
              >
                <Users size={17} color="var(--accent)" />
                <h2 style={{ fontSize: '1.25rem' }}>People in This Story ({people.length})</h2>
              </div>

              <div className="people-strip">
                {people.map((person) => {
                  const itemComments = comments.filter(
                    (c) =>
                      c.targetType === 'outline_item' &&
                      c.targetId === person.id &&
                      c.status === 'open'
                  );
                  return (
                    <div key={person.id} className="person-card">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '0.4rem',
                        }}
                      >
                        <div>
                          <strong style={{ fontFamily: 'var(--font-serif)', fontSize: '1.08rem' }}>
                            {person.title}
                          </strong>
                          {person.dateLabel && (
                            <div className="field-hint">{person.dateLabel}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setActiveTargetId((prev) =>
                              prev === person.id ? null : person.id
                            );
                            setAddingGeneral(false);
                            setCategory('edit');
                            setBody('');
                          }}
                          title="Comment on this person"
                        >
                          <Flag size={13} />
                        </button>
                      </div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
                        {person.summary}
                      </p>

                      {activeTargetId === person.id && (
                        <form
                          className="comment-composer"
                          style={{ padding: '0.75rem', marginTop: '0.35rem' }}
                          onSubmit={(e) => handleSubmitItemComment(e, person.id)}
                        >
                          <select
                            className="select"
                            value={category}
                            onChange={(e) =>
                              setCategory(e.target.value as CommentCategory)
                            }
                          >
                            <option value="edit">Request edit</option>
                            <option value="add">Add detail</option>
                            <option value="remove">Remove person</option>
                          </select>
                          <textarea
                            className="textarea"
                            style={{ minHeight: 68 }}
                            placeholder="What should change about this person?"
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            required
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setActiveTargetId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="btn btn-primary btn-sm"
                              disabled={saving}
                            >
                              Save
                            </button>
                          </div>
                        </form>
                      )}

                      {itemComments.map((c) => {
                        const canDismiss = isOwner || c.createdByUid === currentUid;
                        return (
                          <div key={c.id} className="comment-card" style={{ marginTop: '0.35rem' }}>
                            <div className="comment-header">
                              <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                <span className="badge badge-ochre">
                                  {OUTLINE_COMMENT_LABELS[c.category] || c.category}
                                </span>
                                {c.createdByName && (
                                  <span className="field-hint">by {c.createdByName}</span>
                                )}
                              </div>
                              {canDismiss && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => onResolveComment(c.id, 'dismissed')}
                                >
                                  <X size={12} />
                                </button>
                              )}
                            </div>
                            <p>{c.body}</p>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chronological Timeline */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                marginBottom: '1rem',
              }}
            >
              <MapPin size={17} color="var(--accent)" />
              <h2 style={{ fontSize: '1.25rem' }}>
                Periods &amp; Events ({timelineEventsAndPeriods.length})
              </h2>
            </div>

            <div className="timeline-rail">
              {timelineEventsAndPeriods.map((item) => {
                const itemComments = comments.filter(
                  (c) =>
                    c.targetType === 'outline_item' &&
                    c.targetId === item.id &&
                    c.status === 'open'
                );
                const linkedSections = (item.relatedSectionIds || [])
                  .map((id) => sectionMap.get(id))
                  .filter((s): s is StorySection => Boolean(s));

                return (
                  <article
                    key={item.id}
                    className={`timeline-node ${item.kind === 'period' ? 'period' : ''}`}
                  >
                    <span className="timeline-dot" aria-hidden="true" />
                    <div className="timeline-node-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span
                          className={`badge ${
                            item.kind === 'period' ? 'badge-sage' : 'badge-accent'
                          }`}
                        >
                          {item.kind === 'period' ? 'Period' : 'Event'}
                        </span>
                        {item.dateLabel && (
                          <span className="section-time-label">{item.dateLabel}</span>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setActiveTargetId((prev) => (prev === item.id ? null : item.id));
                          setAddingGeneral(false);
                          setCategory('edit');
                          setBody('');
                        }}
                      >
                        <Flag size={13} />
                        Comment / Flag
                      </button>
                    </div>

                    <h3 style={{ fontSize: '1.3rem' }}>{item.title}</h3>
                    {item.summary && (
                      <p style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
                        {item.summary}
                      </p>
                    )}

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.45rem',
                        alignItems: 'center',
                        marginTop: '0.2rem',
                      }}
                    >
                      {(item.people || []).map((personName) => (
                        <span key={personName} className="badge badge-neutral">
                          {personName}
                        </span>
                      ))}
                      {linkedSections.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onJumpToSection(sec.id)}
                          style={{ padding: '0.2rem 0.5rem', fontSize: '0.78rem' }}
                        >
                          <BookOpen size={12} />
                          Read &ldquo;{sec.title}&rdquo;
                        </button>
                      ))}
                    </div>

                    {activeTargetId === item.id && (
                      <form
                        className="comment-composer"
                        onSubmit={(e) => handleSubmitItemComment(e, item.id)}
                      >
                        <div className="field">
                          <label>Comment Type</label>
                          <select
                            className="select"
                            value={category}
                            onChange={(e) =>
                              setCategory(e.target.value as CommentCategory)
                            }
                          >
                            <option value="edit">Request edit (wrong date, order, or detail)</option>
                            <option value="add">Add something connected here</option>
                            <option value="remove">Remove this item from the story</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>Details</label>
                          <textarea
                            className="textarea"
                            maxLength={2000}
                            placeholder="e.g., This happened in the fall of 1996, before we moved to Denver."
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            required
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setActiveTargetId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="btn btn-primary btn-sm"
                            disabled={saving}
                          >
                            {saving ? 'Saving...' : 'Save Outline Comment'}
                          </button>
                        </div>
                      </form>
                    )}

                    {itemComments.length > 0 && (
                      <div className="comment-stack" style={{ marginTop: '0.5rem' }}>
                        {itemComments.map((c) => {
                          const canDismiss = isOwner || c.createdByUid === currentUid;
                          return (
                            <div key={c.id} className="comment-card">
                              <div className="comment-header">
                                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <span className="badge badge-ochre">
                                    {OUTLINE_COMMENT_LABELS[c.category] || c.category}
                                  </span>
                                  {c.createdByName && (
                                    <span className="field-hint">by {c.createdByName}</span>
                                  )}
                                </div>
                                <div style={{ display: 'flex', gap: '0.35rem' }}>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => onClarifyCommentInInterview(c.id)}
                                  >
                                    <MessageSquare size={12} /> Clarify in Interview
                                  </button>
                                  {canDismiss && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      onClick={() => onResolveComment(c.id, 'dismissed')}
                                      title="Dismiss"
                                    >
                                      <X size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p>{c.body}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
};
