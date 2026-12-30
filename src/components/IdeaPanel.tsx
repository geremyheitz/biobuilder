import React, { useState } from 'react';
import { Lightbulb, MessageSquare, Plus, Trash2 } from 'lucide-react';
import type { IdeaCategory, IdeaItem } from '../types';

interface IdeaPanelProps {
  ideas: IdeaItem[];
  isOwner: boolean;
  currentUid: string;
  onAddIdea: (input: {
    category: IdeaCategory;
    title: string;
    timeHint: string;
    notes: string;
  }) => Promise<void>;
  onDeleteIdea: (ideaId: string) => Promise<void>;
  onExploreIdeaInInterview: (ideaId: string) => Promise<void>;
}

const CATEGORY_META: Record<IdeaCategory, { label: string; badgeClass: string }> = {
  event: { label: 'Event', badgeClass: 'badge-accent' },
  period: { label: 'Period', badgeClass: 'badge-sage' },
  person: { label: 'Person', badgeClass: 'badge-indigo' },
};

export const IdeaPanel: React.FC<IdeaPanelProps> = ({
  ideas,
  isOwner,
  currentUid,
  onAddIdea,
  onDeleteIdea,
  onExploreIdeaInInterview,
}) => {
  const [category, setCategory] = useState<IdeaCategory>('event');
  const [title, setTitle] = useState('');
  const [timeHint, setTimeHint] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'all' | IdeaCategory>('all');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onAddIdea({ category, title, timeHint, notes });
      setTitle('');
      setTimeHint('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  const filteredIdeas =
    filter === 'all' ? ideas : ideas.filter((idea) => idea.category === filter);

  return (
    <aside className="studio-panel" aria-label="Idea Bank Panel">
      <div>
        <h2 style={{ fontSize: '1.3rem' }}>Idea Bank</h2>
        <p className="field-hint">
          Jot down important events, periods, or people anytime. Interview Mode will draw
          from this bank—or click any idea to explore it right away.
        </p>
      </div>

      <form
        className="comment-composer"
        style={{ marginTop: 0 }}
        onSubmit={handleSubmit}
      >
        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="idea-category">Type</label>
            <select
              id="idea-category"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value as IdeaCategory)}
            >
              <option value="event">Important Event</option>
              <option value="period">Life Period / Era</option>
              <option value="person">Important Person</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="idea-time">Approx. When (optional)</label>
            <input
              id="idea-time"
              className="input"
              maxLength={120}
              placeholder="e.g., High school, 1998"
              value={timeHint}
              onChange={(e) => setTimeHint(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="idea-title">Title or Name</label>
          <input
            id="idea-title"
            className="input"
            maxLength={200}
            placeholder={
              category === 'person'
                ? 'e.g., Aunt Clara'
                : category === 'period'
                ? 'e.g., Our years living in Portland'
                : 'e.g., The night the power went out during finals'
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="idea-notes">Quick Notes (optional)</label>
          <textarea
            id="idea-notes"
            className="textarea"
            style={{ minHeight: 70 }}
            maxLength={2000}
            placeholder="A detail or reminder you don't want to forget..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <button
          id="add-idea-btn"
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={saving || !title.trim()}
          style={{ alignSelf: 'flex-end' }}
        >
          <Plus size={14} />
          {saving ? 'Adding...' : 'Add to Idea Bank'}
        </button>
      </form>

      <div className="segmented-control" style={{ alignSelf: 'flex-start' }}>
        {(['all', 'event', 'period', 'person'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`segmented-btn ${filter === tab ? 'active' : ''}`}
            onClick={() => setFilter(tab)}
          >
            {tab === 'all'
              ? `All (${ideas.length})`
              : tab === 'event'
              ? 'Events'
              : tab === 'period'
              ? 'Periods'
              : 'People'}
          </button>
        ))}
      </div>

      {filteredIdeas.length === 0 ? (
        <div className="empty-state" style={{ padding: '1.5rem 0.75rem' }}>
          <Lightbulb size={22} color="var(--accent)" />
          <p style={{ fontSize: '0.88rem' }}>
            No ideas in this list yet. Add a memory, chapter, or person above to queue it for
            future interviews.
          </p>
        </div>
      ) : (
        <div className="idea-list">
          {filteredIdeas.map((idea) => {
            const canDelete = isOwner || idea.createdByUid === currentUid;
            return (
              <div key={idea.id} className="idea-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                  <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className={`badge ${CATEGORY_META[idea.category].badgeClass}`}>
                      {CATEGORY_META[idea.category].label}
                    </span>
                    <span
                      className={`badge ${
                        idea.status === 'covered'
                          ? 'badge-sage'
                          : idea.status === 'exploring'
                          ? 'badge-ochre'
                          : 'badge-neutral'
                      }`}
                    >
                      {idea.status === 'covered'
                        ? 'Covered'
                        : idea.status === 'exploring'
                        ? 'In Interview'
                        : 'Queued'}
                    </span>
                    {idea.timeHint && <span className="field-hint">{idea.timeHint}</span>}
                  </div>
                  {canDelete && (
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => onDeleteIdea(idea.id)}
                      title="Remove idea"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>

                <strong style={{ fontFamily: 'var(--font-serif)', fontSize: '1.05rem' }}>
                  {idea.title}
                </strong>
                {idea.notes && (
                  <p style={{ fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
                    {idea.notes}
                  </p>
                )}
                {idea.createdByName && (
                  <span className="field-hint" style={{ fontSize: '0.75rem' }}>
                    Suggested by <strong>{idea.createdByName}</strong>
                  </span>
                )}

                {idea.status !== 'covered' && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'flex-start', marginTop: '0.2rem' }}
                    onClick={() => onExploreIdeaInInterview(idea.id)}
                  >
                    <MessageSquare size={12} /> Ask About This Now
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};
