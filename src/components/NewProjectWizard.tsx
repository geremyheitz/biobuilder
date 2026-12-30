import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeft, ArrowRight, BookOpen, Calendar, Sparkles, Compass } from 'lucide-react';
import type { NarrativePov, NarrativeTone, ProjectScope } from '../types';
import type { CreateProjectInput } from '../lib/firestoreService';

interface NewProjectWizardProps {
  user: User | null;
  submitting: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (input: CreateProjectInput) => Promise<void>;
}

export const NewProjectWizard: React.FC<NewProjectWizardProps> = ({
  user,
  submitting,
  error,
  onCancel,
  onSubmit,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [aboutSelf, setAboutSelf] = useState(true);
  const [subjectName, setSubjectName] = useState(user?.displayName || '');
  const [subjectRelationship, setSubjectRelationship] = useState('Myself');
  const [pov, setPov] = useState<NarrativePov>('first_person');
  const [tone, setTone] = useState<NarrativeTone>('warm_memoir');
  const [scope, setScope] = useState<ProjectScope>('entire_life');
  const [scopeDescription, setScopeDescription] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleToggleAboutSelf = (isSelf: boolean) => {
    setAboutSelf(isSelf);
    if (isSelf) {
      setSubjectName(user?.displayName || '');
      setSubjectRelationship('Myself');
      setPov('first_person');
    } else {
      setSubjectName('');
      setSubjectRelationship('');
      setPov('third_person');
    }
  };

  const handleNextFromStep1 = () => {
    if (!title.trim()) {
      setLocalError('Please give your biography project a title.');
      return;
    }
    if (!aboutSelf && !subjectName.trim()) {
      setLocalError('Please enter the name of the person this biography is about.');
      return;
    }
    setLocalError(null);
    setStep(2);
  };

  const handleNextFromStep2 = () => {
    setLocalError(null);
    if (scope === 'entire_life') {
      // Go to step 3 confirmation / optional focus note, or submit right from step 3
      setStep(3);
    } else {
      setStep(3);
    }
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scope !== 'entire_life' && scopeDescription.trim().length < 10) {
      setLocalError(
        `Please describe this ${scope === 'period' ? 'period' : 'event'} in a couple of sentences so the interview starts in the right place.`
      );
      return;
    }
    setLocalError(null);
    await onSubmit({
      title: title.trim(),
      description: description.trim(),
      scope,
      scopeDescription: scopeDescription.trim(),
      subjectName: aboutSelf ? subjectName.trim() || user?.displayName || 'Me' : subjectName.trim(),
      subjectRelationship: aboutSelf ? 'Myself' : subjectRelationship.trim() || 'Family / Friend',
      pov,
      tone,
    });
  };

  return (
    <main className="wizard-container">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={onCancel}
        style={{ marginBottom: '1rem' }}
      >
        <ArrowLeft size={15} />
        Back
      </button>

      <form className="wizard-card" onSubmit={handleFinalSubmit}>
        <div className="wizard-steps" aria-label="Setup steps">
          <span className={`wizard-step-pill ${step === 1 ? 'active' : 'done'}`}>
            1. Details &amp; Voice
          </span>
          <span>&rarr;</span>
          <span
            className={`wizard-step-pill ${
              step === 2 ? 'active' : step > 2 ? 'done' : ''
            }`}
          >
            2. Story Scope
          </span>
          <span>&rarr;</span>
          <span className={`wizard-step-pill ${step === 3 ? 'active' : ''}`}>
            3. {scope === 'entire_life' ? 'Ready to Begin' : 'Describe Focus'}
          </span>
        </div>

        {(localError || error) && (
          <div className="banner banner-error" role="alert">
            <span>{localError || error}</span>
          </div>
        )}

        {step === 1 && (
          <>
            <div>
              <h1 style={{ fontSize: '1.85rem' }}>Start a New Biography</h1>
              <p className="field-hint" style={{ marginTop: '0.3rem', fontSize: '0.92rem' }}>
                Name your project, choose who the story is about, and pick the narrative
                perspective and voice.
              </p>
            </div>

            <div className="field">
              <label htmlFor="proj-title">Biography Title</label>
              <input
                id="proj-title"
                className="input"
                type="text"
                maxLength={120}
                placeholder="e.g., Letters from the Coast, Grandma Elena's Journey, The Year We Built the Boat"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="proj-desc">Brief Description (optional)</label>
              <textarea
                id="proj-desc"
                className="textarea"
                maxLength={1000}
                placeholder="What inspired this biography, and who do you hope will read it one day?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Who is this story about?</label>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${aboutSelf ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => handleToggleAboutSelf(true)}
                >
                  About myself
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${!aboutSelf ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => handleToggleAboutSelf(false)}
                >
                  About someone else
                </button>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="proj-subject">
                  {aboutSelf ? 'Your Name (as used in the story)' : "Subject's Name"}
                </label>
                <input
                  id="proj-subject"
                  className="input"
                  type="text"
                  maxLength={120}
                  placeholder={aboutSelf ? 'e.g., Alex Rivera' : 'e.g., Elena Morales'}
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                />
              </div>

              {!aboutSelf && (
                <div className="field">
                  <label htmlFor="proj-rel">Relationship to You</label>
                  <input
                    id="proj-rel"
                    className="input"
                    type="text"
                    maxLength={80}
                    placeholder="e.g., My grandmother, My father, My mentor"
                    value={subjectRelationship}
                    onChange={(e) => setSubjectRelationship(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="proj-pov">Point of View</label>
                <select
                  id="proj-pov"
                  className="select"
                  value={pov}
                  onChange={(e) => setPov(e.target.value as NarrativePov)}
                >
                  <option value="first_person">First Person (&ldquo;I grew up...&rdquo;)</option>
                  <option value="third_person">
                    Third Person (&ldquo;{subjectName || 'They'} grew up...&rdquo;)
                  </option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="proj-tone">Writing Tone</label>
                <select
                  id="proj-tone"
                  className="select"
                  value={tone}
                  onChange={(e) => setTone(e.target.value as NarrativeTone)}
                >
                  <option value="warm_memoir">Warm &amp; Intimate Memoir</option>
                  <option value="conversational">Conversational &amp; Natural</option>
                  <option value="literary">Literary &amp; Evocative</option>
                  <option value="journalistic">Clear &amp; Journalistic</option>
                  <option value="reflective">Quiet &amp; Reflective</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                id="wizard-next-1"
                type="button"
                className="btn btn-primary"
                onClick={handleNextFromStep1}
              >
                Choose Story Scope
                <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div>
              <h1 style={{ fontSize: '1.85rem' }}>What does this biography cover?</h1>
              <p className="field-hint" style={{ marginTop: '0.3rem', fontSize: '0.92rem' }}>
                Select the scope that fits this project best. You can always start another
                project for other chapters later.
              </p>
            </div>

            <div className="scope-grid">
              <button
                id="scope-entire-life"
                type="button"
                className={`scope-option ${scope === 'entire_life' ? 'selected' : ''}`}
                onClick={() => setScope('entire_life')}
              >
                <BookOpen size={20} color="var(--accent)" />
                <strong>Entire Life</strong>
                <span>
                  A full arc from early roots, family, and formative years through the
                  present day.
                </span>
              </button>

              <button
                id="scope-period"
                type="button"
                className={`scope-option ${scope === 'period' ? 'selected' : ''}`}
                onClick={() => setScope('period')}
              >
                <Calendar size={20} color="var(--accent)" />
                <strong>A Particular Period</strong>
                <span>
                  A meaningful era—such as college years, living abroad, building a career,
                  or raising a family.
                </span>
              </button>

              <button
                id="scope-event"
                type="button"
                className={`scope-option ${scope === 'event' ? 'selected' : ''}`}
                onClick={() => setScope('event')}
              >
                <Compass size={20} color="var(--accent)" />
                <strong>A Key Event</strong>
                <span>
                  One unforgettable episode, turning point, journey, or milestone told in
                  rich detail.
                </span>
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep(1)}
              >
                <ArrowLeft size={15} />
                Back
              </button>
              <button
                id="wizard-next-2"
                type="button"
                className="btn btn-primary"
                onClick={handleNextFromStep2}
              >
                Continue
                <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            {scope === 'entire_life' ? (
              <>
                <div>
                  <h1 style={{ fontSize: '1.85rem' }}>Ready to begin the interview</h1>
                  <p
                    className="field-hint"
                    style={{ marginTop: '0.3rem', fontSize: '0.92rem' }}
                  >
                    We&apos;ll start with an open-ended interview about{' '}
                    <strong>{aboutSelf ? 'your life' : `${subjectName}'s life`}</strong>.
                    After every 3 answers, BioBuilder will draft a chapter and update your
                    visual timeline.
                  </p>
                </div>

                <div className="field">
                  <label htmlFor="scope-desc-optional">
                    Any starting point or themes you want to highlight first? (optional)
                  </label>
                  <textarea
                    id="scope-desc-optional"
                    className="textarea"
                    maxLength={2000}
                    placeholder="e.g., Growing up in Ohio, my love of music, moving to Seattle in my twenties..."
                    value={scopeDescription}
                    onChange={(e) => setScopeDescription(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <h1 style={{ fontSize: '1.85rem' }}>
                    Describe this {scope === 'period' ? 'period' : 'key event'}
                  </h1>
                  <p
                    className="field-hint"
                    style={{ marginTop: '0.3rem', fontSize: '0.92rem' }}
                  >
                    Share a few sentences about when it took place, what happened, and why it
                    matters. Our first interview questions will build directly from this.
                  </p>
                </div>

                <div className="field">
                  <label htmlFor="scope-desc-required">
                    {scope === 'period'
                      ? 'About this period (a few sentences)'
                      : 'About this key event (a few sentences)'}
                  </label>
                  <textarea
                    id="scope-desc-required"
                    className="textarea"
                    maxLength={2000}
                    rows={5}
                    placeholder={
                      scope === 'period'
                        ? 'e.g., From 1998 to 2002 I lived in a tiny apartment in Chicago while studying architecture and working nights at a jazz club...'
                        : 'e.g., In August 2011 our family drove across the country in a borrowed van to attend my sister’s wedding, and everything went sideways in Montana...'
                    }
                    value={scopeDescription}
                    onChange={(e) => setScopeDescription(e.target.value)}
                    required
                  />
                </div>
              </>
            )}

            {!user && (
              <div className="banner banner-info">
                <span>
                  Clicking <strong>Create &amp; Begin Interview</strong> will prompt you to
                  sign in with Google so your biography is saved privately to your account.
                </span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep(2)}
                disabled={submitting}
              >
                <ArrowLeft size={15} />
                Back
              </button>
              <button
                id="wizard-submit-btn"
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <span className="spinner" /> Creating Studio...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    Create &amp; Begin Interview
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </form>
    </main>
  );
};
