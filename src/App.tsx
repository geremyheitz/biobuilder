import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  createProject,
  deleteProjectCascade,
  subscribeUserProjects,
  type CreateProjectInput,
} from './lib/firestoreService';
import { backfillMyProjects, removeProjectMemberApi } from './lib/api';
import type { Project } from './types';
import { Header } from './components/Header';
import { ProjectHub } from './components/ProjectHub';
import { NewProjectWizard } from './components/NewProjectWizard';
import { Studio } from './components/Studio';
import { SharedStoryPage } from './components/SharedStoryPage';
import { InviteJoinPage } from './components/InviteJoinPage';

type Screen = 'hub' | 'wizard' | 'studio';

function getShareIdFromPath(): string | null {
  const match = window.location.pathname.match(/^\/share\/([a-zA-Z0-9_-]{8,64})\/?$/);
  return match ? match[1] : null;
}

function getInviteIdFromPath(): string | null {
  const match = window.location.pathname.match(/^\/invite\/([a-zA-Z0-9_-]{8,64})\/?$/);
  return match ? match[1] : null;
}

export default function App() {
  const [inviteId, setInviteId] = useState<string | null>(() => getInviteIdFromPath());
  const [initialProjectId, setInitialProjectId] = useState<string | null>(null);

  const shareId = getShareIdFromPath();
  if (shareId) {
    return <SharedStoryPage shareId={shareId} />;
  }

  if (inviteId) {
    return (
      <InviteJoinPage
        inviteId={inviteId}
        onJoined={(projectId) => {
          window.history.replaceState({}, '', '/');
          setInitialProjectId(projectId);
          setInviteId(null);
        }}
      />
    );
  }

  return <AuthenticatedApp initialProjectId={initialProjectId} />;
}

function AuthenticatedApp({ initialProjectId }: { initialProjectId: string | null }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsStandaloneWindow, setNeedsStandaloneWindow] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [screen, setScreen] = useState<Screen>(initialProjectId ? 'studio' : 'hub');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(initialProjectId);
  const [creatingProject, setCreatingProject] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  const backfilledUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialProjectId) {
      setActiveProjectId(initialProjectId);
      setScreen('studio');
    }
  }, [initialProjectId]);

  useEffect(() => {
    let unsubProjects: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      unsubProjects?.();
      unsubProjects = null;

      setUser(nextUser);
      setAuthLoading(false);
      setAuthError(null);

      if (!nextUser) {
        setProjects([]);
        setLoadingProjects(false);
        setActiveProjectId(null);
        backfilledUidRef.current = null;
        setScreen((prev) => (prev === 'studio' ? 'hub' : prev));
        return;
      }

      setLoadingProjects(true);
      unsubProjects = subscribeUserProjects(nextUser.uid, (items) => {
        setProjects(items);
        setLoadingProjects(false);
      });

      // Automatically port any legacy single-author projects in place (non-destructive, idempotent)
      if (backfilledUidRef.current !== nextUser.uid) {
        backfilledUidRef.current = nextUser.uid;
        backfillMyProjects().catch((err) => {
          console.warn('Background project migration note:', err);
        });
      }
    });

    return () => {
      unsubProjects?.();
      unsubAuth();
    };
  }, []);

  const handleSignIn = async () => {
    setAuthError(null);
    setNeedsStandaloneWindow(false);
    const res = await signInWithGoogle();
    if (!res.user) {
      if (res.needsStandaloneWindow) setNeedsStandaloneWindow(true);
      if (res.errorMessage) setAuthError(res.errorMessage);
    }
    return res.user;
  };

  const handleSignOut = async () => {
    await signOutUser();
    setActiveProjectId(null);
    setScreen('hub');
  };

  const handleCreateProject = async (input: CreateProjectInput) => {
    setWizardError(null);
    setCreatingProject(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        currentUser = await handleSignIn();
        if (!currentUser) {
          setWizardError('Sign in with Google to save and begin your biography.');
          return;
        }
      }
      const created = await createProject(input);
      setActiveProjectId(created.id);
      setScreen('studio');
    } catch (err) {
      setWizardError(
        err instanceof Error ? err.message : 'Unable to create project right now.'
      );
    } finally {
      setCreatingProject(false);
    }
  };

  const handleDeleteProject = async (project: Project) => {
    if (
      !window.confirm(
        `Delete "${project.title}" and all of its chapters, interviews, ideas, and timeline items? This cannot be undone.`
      )
    ) {
      return;
    }
    await deleteProjectCascade(project.id);
    if (activeProjectId === project.id) {
      setActiveProjectId(null);
      setScreen('hub');
    }
  };

  const handleLeaveProject = async (project: Project) => {
    if (!user) return;
    if (
      !window.confirm(
        `Leave "${project.title}"? You will no longer have contributor access unless re-invited.`
      )
    ) {
      return;
    }
    await removeProjectMemberApi(project.id, user.uid);
    if (activeProjectId === project.id) {
      setActiveProjectId(null);
      setScreen('hub');
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  return (
    <div>
      <Header
        user={user}
        authLoading={authLoading}
        authError={authError}
        needsStandaloneWindow={needsStandaloneWindow}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onGoHome={() => {
          setScreen('hub');
          setActiveProjectId(null);
        }}
      />

      {screen === 'wizard' ? (
        <NewProjectWizard
          user={user}
          submitting={creatingProject}
          error={wizardError}
          onCancel={() => {
            setWizardError(null);
            setScreen('hub');
          }}
          onSubmit={handleCreateProject}
        />
      ) : screen === 'studio' && user && activeProject ? (
        <Studio
          uid={user.uid}
          project={activeProject}
          onBackToLibrary={() => {
            setActiveProjectId(null);
            setScreen('hub');
          }}
        />
      ) : (
        <ProjectHub
          user={user}
          projects={projects}
          loadingProjects={loadingProjects}
          onStartNewProject={() => {
            setWizardError(null);
            setScreen('wizard');
          }}
          onOpenProject={(projectId) => {
            setActiveProjectId(projectId);
            setScreen('studio');
          }}
          onDeleteProject={handleDeleteProject}
          onLeaveProject={handleLeaveProject}
          onSignIn={handleSignIn}
        />
      )}
    </div>
  );
}
