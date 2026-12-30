import React from 'react';
import type { User } from 'firebase/auth';
import { BookOpen, LogIn, LogOut, ExternalLink } from 'lucide-react';
import { getStandaloneUrl } from '../lib/firebase';

interface HeaderProps {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  needsStandaloneWindow: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onGoHome: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  authLoading,
  authError,
  needsStandaloneWindow,
  onSignIn,
  onSignOut,
  onGoHome,
}) => {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <button
          id="brand-home-btn"
          type="button"
          className="brand-mark"
          onClick={onGoHome}
          aria-label="Go to BioBuilder home"
        >
          <span className="brand-emblem">
            <BookOpen size={18} />
          </span>
          <span>
            <span className="brand-title">BioBuilder</span>
            <span className="brand-sub" style={{ display: 'block' }}>
              Life Story Studio
            </span>
          </span>
        </button>

        <div className="header-actions">
          {authLoading ? (
            <span className="badge badge-neutral">
              <span className="spinner" /> Checking account...
            </span>
          ) : user ? (
            <>
              <div className="user-chip">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Author'}
                    className="user-avatar"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="user-avatar">
                    {(user.displayName || user.email || 'A').charAt(0).toUpperCase()}
                  </span>
                )}
                <span>{user.displayName || user.email}</span>
              </div>
              <button
                id="sign-out-btn"
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onSignOut}
              >
                <LogOut size={15} />
                Sign out
              </button>
            </>
          ) : (
            <button
              id="sign-in-btn"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onSignIn}
            >
              <LogIn size={15} />
              Sign in with Google
            </button>
          )}
        </div>
      </div>

      {(authError || needsStandaloneWindow) && (
        <div
          style={{
            maxWidth: 1400,
            margin: '0 auto',
            padding: '0 1.5rem 0.75rem',
          }}
        >
          <div className="banner banner-warn" role="alert">
            <div>
              <strong>Sign-in note:</strong>{' '}
              {authError ||
                'Your browser preview blocked the Google Sign-In popup. Open BioBuilder in a standalone browser tab to sign in.'}
            </div>
            {needsStandaloneWindow && (
              <a
                href={getStandaloneUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <ExternalLink size={14} />
                Open in Browser to Sign In
              </a>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
