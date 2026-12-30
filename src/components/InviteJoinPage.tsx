import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BookOpen, ExternalLink, UserPlus, Users } from 'lucide-react';
import { auth, getStandaloneUrl, signInWithGoogle } from '../lib/firebase';
import { fetchInvitePreview, joinProjectByInvite } from '../lib/api';
import type { InvitePreview } from '../types';

interface InviteJoinPageProps {
  inviteId: string;
  onJoined: (projectId: string) => void;
}

export const InviteJoinPage: React.FC<InviteJoinPageProps> = ({ inviteId, onJoined }) => {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsStandalone, setNeedsStandalone] = useState(false);

  const [displayName, setDisplayName] = useState(auth.currentUser?.displayName || '');
  const [relationship, setRelationship] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u?.displayName && !displayName) {
        setDisplayName(u.displayName);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchInvitePreview(inviteId)
      .then((data) => {
        if (active) {
          setPreview(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Invitation is not valid.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inviteId]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNeedsStandalone(false);
    setJoining(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        const res = await signInWithGoogle();
        if (!res.user) {
          if (res.needsStandaloneWindow) setNeedsStandalone(true);
          setError(res.errorMessage || 'Please sign in with Google to accept this invite.');
          return;
        }
        currentUser = res.user;
      }

      const result = await joinProjectByInvite(inviteId, {
        name: displayName.trim() || currentUser.displayName || 'Contributor',
        relationship: relationship.trim() || 'Contributor',
      });
      onJoined(result.projectId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join this biography.');
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <main className="reader-shell">
        <div className="reader-book empty-state" style={{ maxWidth: 560 }}>
          <span className="spinner" />
          <p>Loading biography invitation...</p>
        </div>
      </main>
    );
  }

  if (!preview) {
    return (
      <main className="reader-shell">
        <div className="reader-book empty-state" style={{ maxWidth: 560 }}>
          <BookOpen size={28} color="var(--accent)" />
          <h1 style={{ fontSize: '1.7rem' }}>Invitation Unavailable</h1>
          <p>{error || 'This collaborator invite link is invalid or has been paused.'}</p>
          <a href="/" className="btn btn-primary btn-sm" style={{ marginTop: '0.5rem' }}>
            Go to BioBuilder
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="reader-shell">
      <form className="wizard-card" style={{ maxWidth: 580, margin: '0 auto' }} onSubmit={handleJoin}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <span className="brand-emblem">
            <Users size={18} />
          </span>
          <span className="hero-kicker" style={{ marginBottom: 0 }}>
            Biography Collaboration Invite
          </span>
        </div>

        <div>
          <h1 style={{ fontSize: '1.95rem', lineHeight: 1.18 }}>
            Help build &ldquo;{preview.projectTitle}&rdquo;
          </h1>
          <p style={{ marginTop: '0.55rem', color: 'var(--ink-secondary)' }}>
            <strong>{preview.ownerName}</strong> invited you to contribute memories to this
            biography of <strong>{preview.subjectName}</strong>.
          </p>
          {preview.description && (
            <p
              style={{
                marginTop: '0.75rem',
                padding: '0.85rem 1rem',
                background: 'var(--bg-canvas)',
                borderLeft: '3px solid var(--accent)',
                borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
                fontFamily: 'var(--font-serif)',
                fontSize: '1.02rem',
              }}
            >
              {preview.description}
            </p>
          )}
        </div>

        <div className="banner banner-info">
          <span>
            As a <strong>Contributor</strong>, you can read the live story &amp; timeline,
            answer interview questions, add memories to the Idea Bank, and leave Review or
            Outline flags.
          </span>
        </div>

        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
            {needsStandalone && (
              <a
                href={getStandaloneUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <ExternalLink size={14} /> Open in Browser
              </a>
            )}
          </div>
        )}

        <div className="form-grid-2">
          <div className="field">
            <label htmlFor="invite-name">Your Name</label>
            <input
              id="invite-name"
              className="input"
              maxLength={120}
              placeholder="e.g., Sarah"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="invite-rel">Your Relationship to {preview.subjectName}</label>
            <input
              id="invite-rel"
              className="input"
              maxLength={80}
              placeholder="e.g., Daughter, Brother, Friend"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
            />
            <span className="field-hint">
              Helps the interviewer &amp; story know your perspective.
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <a href="/" className="btn btn-ghost btn-sm">
            Cancel
          </a>
          <button
            id="join-project-btn"
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={joining}
          >
            {joining ? (
              <>
                <span className="spinner" /> Joining Studio...
              </>
            ) : (
              <>
                <UserPlus size={16} />
                {user ? 'Join as Contributor' : 'Sign in with Google & Join'}
              </>
            )}
          </button>
        </div>
      </form>
    </main>
  );
};
