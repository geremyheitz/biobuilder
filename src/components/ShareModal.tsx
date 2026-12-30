import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Globe, Lock, RefreshCw, X } from 'lucide-react';
import type { Project, ProjectPrivateAccess } from '../types';

interface ShareModalProps {
  project: Project;
  privateAccess: ProjectPrivateAccess | null;
  onClose: () => void;
  onToggleSharing: (isShared: boolean) => Promise<void>;
  onRegenerateLink: () => Promise<void>;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  project,
  privateAccess,
  onClose,
  onToggleSharing,
  onRegenerateLink,
}) => {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const isShared = Boolean(privateAccess?.isShared ?? project.isShared);
  const shareId = privateAccess?.shareId || '';
  const shareUrl = shareId ? `${window.location.origin}/share/${shareId}` : '';

  const handleToggle = async () => {
    setBusy(true);
    try {
      await onToggleSharing(!isShared);
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    try {
      await onRegenerateLink();
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback selection handled by readonly input
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Share biography">
      <div className="modal-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: '1.5rem' }}>Share &ldquo;{project.title}&rdquo;</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
          Publish a clean, read-only web edition of your biography and timeline. Only your
          story text and timeline are shared—your interview notes, idea bank, and review
          comments remain private.
        </p>

        <div
          style={{
            background: isShared ? 'var(--sage-soft)' : 'var(--bg-linen)',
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
            {isShared ? (
              <Globe size={18} color="var(--sage)" />
            ) : (
              <Lock size={18} color="var(--ink-muted)" />
            )}
            <div>
              <strong style={{ display: 'block', fontSize: '0.92rem' }}>
                {isShared ? 'Unlisted Web Link Active' : 'Private Draft'}
              </strong>
              <span className="field-hint">
                {isShared
                  ? 'Anyone with the link can read this biography.'
                  : 'Only you and invited contributors can view this biography.'}
              </span>
            </div>
          </div>

          <button
            id="toggle-share-btn"
            type="button"
            className={`btn btn-sm ${isShared ? 'btn-secondary' : 'btn-primary'}`}
            disabled={busy}
            onClick={handleToggle}
          >
            {busy ? 'Updating...' : isShared ? 'Make Private' : 'Enable Link'}
          </button>
        </div>

        {isShared && shareUrl && (
          <>
            <div className="field">
              <label htmlFor="share-link-input">Shareable Reader Link</label>
              <div className="share-link-row">
                <input
                  id="share-link-input"
                  className="input"
                  readOnly
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  id="copy-share-link-btn"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleCopy}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <ExternalLink size={14} /> Open Reader View
              </a>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={handleRegenerate}
              >
                <RefreshCw size={13} /> Reset Link URL
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
