import React, { useState } from 'react';
import { Check, Copy, Link2, RefreshCw, Trash2, UserPlus, Users, X } from 'lucide-react';
import type { Project, ProjectPrivateAccess } from '../types';

interface CollaboratorsModalProps {
  project: Project;
  privateAccess: ProjectPrivateAccess | null;
  onClose: () => void;
  onToggleInvites: (enabled: boolean) => Promise<void>;
  onRegenerateInvite: () => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
}

export const CollaboratorsModal: React.FC<CollaboratorsModalProps> = ({
  project,
  privateAccess,
  onClose,
  onToggleInvites,
  onRegenerateInvite,
  onRemoveMember,
}) => {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invitesEnabled = Boolean(privateAccess?.invitesEnabled);
  const inviteId = privateAccess?.inviteId || '';
  const inviteUrl = inviteId ? `${window.location.origin}/invite/${inviteId}` : '';

  const memberEntries = Object.entries(project.members || {}).sort(([, a], [, b]) => {
    if (a.role === 'owner') return -1;
    if (b.role === 'owner') return 1;
    return (a.joinedAt || '').localeCompare(b.joinedAt || '');
  });

  const handleToggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await onToggleInvites(!invitesEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update invite link.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRegenerateInvite();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset invite link.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (uid: string, name: string) => {
    if (
      !window.confirm(
        `Remove ${name} from "${project.title}"? They will lose access immediately and the invite link will be rotated.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onRemoveMember(uid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove collaborator.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: input select on focus
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Collaborators and invites"
    >
      <div className="modal-card" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Users size={20} color="var(--accent)" />
            Collaborators
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
          Invite family or friends to contribute memories to <strong>{project.title}</strong>.
          Contributors can read the live story &amp; timeline, answer interview questions, add
          ideas to the Idea Bank, and leave Review or Outline flags—while you remain in control
          of editing chapters and publishing.
        </p>

        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div
          style={{
            background: invitesEnabled ? 'var(--sage-soft)' : 'var(--bg-linen)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            {invitesEnabled ? (
              <UserPlus size={18} color="var(--sage)" />
            ) : (
              <Link2 size={18} color="var(--ink-muted)" />
            )}
            <div>
              <strong style={{ display: 'block', fontSize: '0.92rem' }}>
                {invitesEnabled ? 'Contributor Invite Link Active' : 'Invites Paused'}
              </strong>
              <span className="field-hint">
                {invitesEnabled
                  ? 'Only you can see this link. Removing a member automatically rotates it.'
                  : 'Turn on to generate a private invite link for family or friends.'}
              </span>
            </div>
          </div>

          <button
            id="toggle-invites-btn"
            type="button"
            className={`btn btn-sm ${invitesEnabled ? 'btn-secondary' : 'btn-primary'}`}
            disabled={busy}
            onClick={handleToggle}
          >
            {busy ? 'Updating...' : invitesEnabled ? 'Pause Invites' : 'Enable Invites'}
          </button>
        </div>

        {invitesEnabled && inviteUrl && (
          <div className="field">
            <label htmlFor="invite-link-input">Private Contributor Invite Link</label>
            <div className="share-link-row">
              <input
                id="invite-link-input"
                className="input"
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                id="copy-invite-link-btn"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleCopy}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={handleRegenerate}
              >
                <RefreshCw size={13} /> Reset Invite Link
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <strong style={{ fontSize: '0.88rem' }}>
            People on This Biography ({memberEntries.length || 1})
          </strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: 220, overflowY: 'auto' }}>
            {memberEntries.map(([memberUid, info]) => (
              <div
                key={memberUid}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  padding: '0.65rem 0.85rem',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.92rem' }}>{info.name}</strong>
                    <span
                      className={`badge ${
                        info.role === 'owner' ? 'badge-accent' : 'badge-sage'
                      }`}
                    >
                      {info.role === 'owner' ? 'Owner' : 'Contributor'}
                    </span>
                  </div>
                  {info.relationship && (
                    <span className="field-hint">{info.relationship}</span>
                  )}
                </div>

                {info.role !== 'owner' && (
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    disabled={busy}
                    onClick={() => handleRemove(memberUid, info.name)}
                    title={`Remove ${info.name}`}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
