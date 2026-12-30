import React from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  Feather,
  GitBranch,
  Lightbulb,
  MessageSquare,
  Plus,
  Share2,
  Trash2,
  ArrowRight,
  Flag,
} from 'lucide-react';
import type { Project } from '../types';

interface ProjectHubProps {
  user: User | null;
  projects: Project[];
  loadingProjects: boolean;
  onStartNewProject: () => void;
  onOpenProject: (projectId: string) => void;
  onDeleteProject: (project: Project) => void;
  onSignIn: () => void;
}

const SCOPE_LABELS: Record<Project['scope'], string> = {
  entire_life: 'Entire Life',
  period: 'Life Period',
  event: 'Key Event',
};

const TONE_LABELS: Record<Project['tone'], string> = {
  warm_memoir: 'Warm Memoir',
  conversational: 'Conversational',
  literary: 'Literary',
  journalistic: 'Journalistic',
  reflective: 'Reflective',
};

export const ProjectHub: React.FC<ProjectHubProps> = ({
  user,
  projects,
  loadingProjects,
  onStartNewProject,
  onOpenProject,
  onDeleteProject,
  onSignIn,
}) => {
  if (!user) {
    return (
      <main className="hub-container">
        <section className="hero-editorial">
          <div>
            <p className="hero-kicker">Collaborative Biography Studio</p>
            <h1 className="hero-heading">
              Turn lived memories into a story worth keeping and sharing.
            </h1>
            <p className="hero-lead">
              Build a biography of your whole life, a defining chapter, or a single
              unforgettable moment—about yourself or someone you love. Answer thoughtful
              interview questions, write directly in your own voice, map events on a
              living timeline, and share a finished web edition whenever you&apos;re ready.
            </p>
            <div className="hero-actions">
              <button
                id="hero-start-btn"
                type="button"
                className="btn btn-primary btn-lg"
                onClick={onStartNewProject}
              >
                <Plus size={18} />
                Start a Biography
              </button>
              <button
                id="hero-signin-btn"
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={onSignIn}
              >
                Sign in with Google to open your library
              </button>
            </div>
          </div>

          <aside className="hero-book-preview" aria-label="Sample biography studio preview">
            <div className="book-preview-meta">
              <span>CHAPTER III · SUMMER OF 1994</span>
              <span className="badge badge-sage">Your words · Protected</span>
            </div>
            <h2 style={{ fontSize: '1.45rem' }}>The Cedar Porch on Elm Street</h2>
            <p className="book-preview-excerpt">
              Every July my grandfather sanded the porch rails by hand while the radio
              hummed baseball scores from the kitchen window. I thought he was just
              stubborn about paint—years later I realized he was teaching me how to slow
              down enough to notice what lasts.
            </p>
            <div className="book-preview-note">
              <strong>AI Editorial Note (Prose &amp; Consistency):</strong> Earlier in the
              timeline you mentioned moving away from Elm Street in 1993. Would you like
              to clarify whether this summer was 1992, or a return visit? Your wording
              stays untouched unless you choose <em>Rewrite with AI</em>.
            </div>
          </aside>
        </section>

        <section className="pillar-grid" aria-label="Four creative modes">
          <article className="pillar-card">
            <span className="pillar-icon">
              <MessageSquare size={18} />
            </span>
            <h3>Interview Mode</h3>
            <p>
              Guided questions draw out vivid memories and confirm timeline details. Every
              three answers, a new story chapter is woven in automatically.
            </p>
          </article>

          <article className="pillar-card">
            <span className="pillar-icon">
              <Feather size={18} />
            </span>
            <h3>Edit Mode</h3>
            <p>
              Write directly in your own words. Your passages are protected from direct AI
              edits—AI only leaves editorial comments unless you opt into a rewrite.
            </p>
          </article>

          <article className="pillar-card">
            <span className="pillar-icon">
              <Flag size={18} />
            </span>
            <h3>Review Mode</h3>
            <p>
              Flag anything inaccurate, unclear, or off-tone in either the full Story View
              or the visual Timeline Outline, then apply revisions or clarify in interview.
            </p>
          </article>

          <article className="pillar-card">
            <span className="pillar-icon">
              <Lightbulb size={18} />
            </span>
            <h3>Idea Bank &amp; Timeline</h3>
            <p>
              Drop people, periods, and milestones into your Idea Bank anytime, and inspect
              your whole biography visually along a synchronized life timeline.
            </p>
          </article>
        </section>
      </main>
    );
  }

  return (
    <main className="hub-container">
      <div className="library-header">
        <div>
          <h1>Your Biographies</h1>
          <p>
            Continue interviewing, writing, or refining any project—or begin a new life
            story.
          </p>
        </div>
        <button
          id="new-project-btn"
          type="button"
          className="btn btn-primary"
          onClick={onStartNewProject}
        >
          <Plus size={16} />
          New Biography
        </button>
      </div>

      {loadingProjects ? (
        <div className="empty-state">
          <span className="spinner" />
          <p>Loading your biography shelf...</p>
        </div>
      ) : projects.length === 0 ? (
        <div className="manuscript-sheet empty-state">
          <span className="brand-emblem" style={{ width: 46, height: 46 }}>
            <BookOpen size={22} />
          </span>
          <h2 style={{ fontSize: '1.6rem' }}>Begin your first life story</h2>
          <p style={{ maxWidth: '48ch' }}>
            Give your project a name, choose whether it spans an entire life, a single
            period, or one pivotal event, and let the guided interview bring it to life.
          </p>
          <button
            id="empty-create-btn"
            type="button"
            className="btn btn-primary btn-lg"
            onClick={onStartNewProject}
            style={{ marginTop: '0.5rem' }}
          >
            <Plus size={18} />
            Start Your First Biography
          </button>
        </div>
      ) : (
        <div className="project-grid">
          {projects.map((project) => (
            <article key={project.id} className="project-card">
              <div className="project-card-top">
                <h2>{project.title}</h2>
                {project.isShared && (
                  <span className="badge badge-sage" title="Shared via unlisted web link">
                    <Share2 size={12} /> Shared
                  </span>
                )}
              </div>

              <p className="project-card-desc">
                {project.description ||
                  project.scopeDescription ||
                  `A biography centered on ${project.subjectName}.`}
              </p>

              <div className="project-card-meta">
                <span className="badge badge-accent">{SCOPE_LABELS[project.scope]}</span>
                <span className="badge badge-neutral">
                  About: {project.subjectName}
                </span>
                <span className="badge badge-neutral">
                  {project.pov === 'first_person' ? 'First person' : 'Third person'}
                </span>
                <span className="badge badge-neutral">{TONE_LABELS[project.tone]}</span>
              </div>

              <div className="project-card-footer">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onOpenProject(project.id)}
                >
                  Open Studio
                  <ArrowRight size={14} />
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span
                    className="field-hint"
                    title={`Last updated ${new Date(project.updatedAt).toLocaleString()}`}
                  >
                    <GitBranch size={12} style={{ verticalAlign: 'middle' }} />{' '}
                    {new Date(project.updatedAt).toLocaleDateString()}
                  </span>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => onDeleteProject(project)}
                    aria-label={`Delete ${project.title}`}
                    title="Delete project"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
};
