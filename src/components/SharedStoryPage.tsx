import React, { useEffect, useState } from 'react';
import { BookOpen, Calendar, Users } from 'lucide-react';
import { fetchSharedStory } from '../lib/api';
import type { SharedStoryPayload } from '../types';

interface SharedStoryPageProps {
  shareId: string;
}

export const SharedStoryPage: React.FC<SharedStoryPageProps> = ({ shareId }) => {
  const [payload, setPayload] = useState<SharedStoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'story' | 'outline'>('story');

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchSharedStory(shareId)
      .then((data) => {
        if (active) {
          setPayload(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Story not available.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareId]);

  if (loading) {
    return (
      <div className="reader-shell">
        <div className="reader-book empty-state">
          <span className="spinner" />
          <p>Opening biography...</p>
        </div>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="reader-shell">
        <div className="reader-book empty-state">
          <BookOpen size={28} color="var(--accent)" />
          <h1 style={{ fontSize: '1.75rem' }}>Story Unavailable</h1>
          <p>{error || 'This shared link is private or does not exist.'}</p>
          <a href="/" className="btn btn-primary btn-sm" style={{ marginTop: '0.5rem' }}>
            Create Your Own Biography on BioBuilder
          </a>
        </div>
      </div>
    );
  }

  const { story, sections, outlineItems } = payload;
  const people = outlineItems.filter((i) => i.kind === 'person');
  const eventsAndPeriods = outlineItems.filter((i) => i.kind !== 'person');

  return (
    <main className="reader-shell">
      <article className="reader-book">
        <header className="reader-cover">
          <p className="hero-kicker">
            A Life Story of {story.subjectName}
          </p>
          <h1>{story.title}</h1>
          {story.description && <p>{story.description}</p>}

          {outlineItems.length > 0 && (
            <div style={{ marginTop: '1.35rem' }}>
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${tab === 'story' ? 'active' : ''}`}
                  onClick={() => setTab('story')}
                >
                  <BookOpen size={14} /> Story ({sections.length})
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${tab === 'outline' ? 'active' : ''}`}
                  onClick={() => setTab('outline')}
                >
                  <Calendar size={14} /> Timeline ({outlineItems.length})
                </button>
              </div>
            </div>
          )}
        </header>

        {tab === 'story' ? (
          sections.length === 0 ? (
            <div className="empty-state">
              <p>This biography does not have any published chapters yet.</p>
            </div>
          ) : (
            sections.map((sec) => (
              <section key={sec.id} className="section-block">
                {sec.timeLabel && (
                  <div className="section-time-label" style={{ marginBottom: '0.35rem' }}>
                    {sec.timeLabel}
                  </div>
                )}
                <h2 className="section-heading">{sec.title}</h2>
                <div className="section-prose">
                  {sec.content
                    .split(/\n{2,}/)
                    .filter((p) => p.trim().length > 0)
                    .map((para, idx) => (
                      <p key={idx}>{para}</p>
                    ))}
                </div>
              </section>
            ))
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {people.length > 0 && (
              <div>
                <h2 style={{ fontSize: '1.25rem', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Users size={16} color="var(--accent)" /> Key People
                </h2>
                <div className="people-strip">
                  {people.map((person) => (
                    <div key={person.id} className="person-card">
                      <strong style={{ fontFamily: 'var(--font-serif)', fontSize: '1.05rem' }}>
                        {person.title}
                      </strong>
                      {person.dateLabel && (
                        <span className="field-hint">{person.dateLabel}</span>
                      )}
                      <p style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                        {person.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="timeline-rail">
              {eventsAndPeriods.map((item) => (
                <div
                  key={item.id}
                  className={`timeline-node ${item.kind === 'period' ? 'period' : ''}`}
                >
                  <span className="timeline-dot" aria-hidden="true" />
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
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
                  <h3 style={{ fontSize: '1.25rem' }}>{item.title}</h3>
                  <p style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
                    {item.summary}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <footer
          style={{
            marginTop: '3rem',
            paddingTop: '1.25rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            fontSize: '0.84rem',
            color: 'var(--ink-muted)',
          }}
        >
          <span>Crafted with BioBuilder</span>
          <a href="/">Start your own life story &rarr;</a>
        </footer>
      </article>
    </main>
  );
};
