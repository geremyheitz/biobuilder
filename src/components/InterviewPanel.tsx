import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Lightbulb,
  Mic,
  Send,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  CheckCircle2,
  X,
} from 'lucide-react';
import type { IdeaItem, InterviewTurn, Project } from '../types';
import { synthesizeSpeech, transcribeAudio } from '../lib/api';

interface InterviewPanelProps {
  project: Project;
  interviews: InterviewTurn[];
  ideas: IdeaItem[];
  isOwner: boolean;
  loadingQuestion: boolean;
  generatingStory: boolean;
  lastUpdateSummary: string | null;
  onSubmitAnswer: (turn: InterviewTurn, answer: string) => Promise<void>;
  onSkipQuestion: (turnId: string) => Promise<void>;
  onAskNextQuestion: (options?: { focusIdeaId?: string }) => Promise<void>;
  onGenerateStoryNow: () => Promise<void>;
  onViewRecentUpdates: () => void;
  onViewFullStory: () => void;
}

const QUESTION_TYPE_META: Record<
  InterviewTurn['questionType'],
  { label: string; badgeClass: string }
> = {
  detail: { label: 'Adding Detail', badgeClass: 'badge-accent' },
  clarify: { label: 'Clarifying Detail', badgeClass: 'badge-indigo' },
  idea_followup: { label: 'From Idea Bank', badgeClass: 'badge-sage' },
  review_followup: { label: 'Clarifying Review Note', badgeClass: 'badge-ochre' },
};

const VOICE_OPTIONS = [
  { id: 'Aoede', label: 'Aoede · Warm' },
  { id: 'Kore', label: 'Kore · Clear' },
  { id: 'Puck', label: 'Puck · Friendly' },
  { id: 'Charon', label: 'Charon · Deep' },
];

const MAX_RECORDING_SECONDS = 240;

function pickBestAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const InterviewPanel: React.FC<InterviewPanelProps> = ({
  project,
  interviews,
  ideas,
  isOwner,
  loadingQuestion,
  generatingStory,
  lastUpdateSummary,
  onSubmitAnswer,
  onSkipQuestion,
  onAskNextQuestion,
  onGenerateStoryNow,
  onViewRecentUpdates,
  onViewFullStory,
}) => {
  const [answer, setAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Voice playback state (voiced questions)
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('biobuilder_auto_speak');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [voiceName, setVoiceName] = useState<string>(() => {
    try {
      return localStorage.getItem('biobuilder_voice_name') || 'Aoede';
    } catch {
      return 'Aoede';
    }
  });
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Voice recording state (spoken answers)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioCacheRef = useRef<Map<string, Blob>>(new Map());
  const lastAutoSpokenTurnIdRef = useRef<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const pendingTurn = interviews.find((t) => t.status === 'pending') || null;
  const queuedAnswered = interviews.filter((t) => t.status === 'answered');
  const answeredCount = Math.min(queuedAnswered.length, 3);
  const historyTurns = interviews
    .filter((t) => t.status === 'answered' || t.status === 'incorporated')
    .slice()
    .reverse();
  const queuedIdeas = ideas.filter((i) => i.status !== 'covered');

  const stopPlayback = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setIsSpeaking(false);
  };

  const cleanupRecordingStream = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  useEffect(() => {
    return () => {
      stopPlayback();
      cancelRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecordingStream();
    };
  }, []);

  const speakQuestion = async (text: string, isAuto = false) => {
    if (!text.trim()) return;
    stopPlayback();
    setVoiceError(null);

    const cacheKey = `${voiceName}:${text}`;
    let blob = audioCacheRef.current.get(cacheKey);
    if (!blob) {
      setLoadingAudio(true);
      try {
        blob = await synthesizeSpeech({
          projectId: project.id,
          text,
          voiceName,
        });
        if (audioCacheRef.current.size >= 25) {
          const oldest = audioCacheRef.current.keys().next().value;
          if (oldest) audioCacheRef.current.delete(oldest);
        }
        audioCacheRef.current.set(cacheKey, blob);
      } catch (err) {
        if (!isAuto) {
          setVoiceError(
            err instanceof Error ? err.message : 'Could not play voiced question.'
          );
        }
        return;
      } finally {
        setLoadingAudio(false);
      }
    }

    const url = URL.createObjectURL(blob);
    audioUrlRef.current = url;
    const audio = new Audio(url);
    audioElRef.current = audio;

    audio.onended = () => {
      setIsSpeaking(false);
    };
    audio.onerror = () => {
      setIsSpeaking(false);
      if (!isAuto) {
        setVoiceError('Audio playback failed in this browser.');
      }
    };

    try {
      setIsSpeaking(true);
      await audio.play();
    } catch {
      // Browser autoplay restriction before first interaction — fail quietly on auto-read
      setIsSpeaking(false);
      if (!isAuto) {
        setVoiceError('Tap Listen again to allow audio playback in your browser.');
      }
    }
  };

  // Auto-read each newly arrived pending question when Auto-read is enabled
  useEffect(() => {
    if (!pendingTurn || loadingQuestion || generatingStory || isRecording) return;
    if (!autoSpeak) return;
    if (lastAutoSpokenTurnIdRef.current === pendingTurn.id) return;
    lastAutoSpokenTurnIdRef.current = pendingTurn.id;
    speakQuestion(pendingTurn.question, true);
  }, [pendingTurn?.id, autoSpeak, loadingQuestion, generatingStory]);

  const handleToggleAutoSpeak = () => {
    const next = !autoSpeak;
    setAutoSpeak(next);
    try {
      localStorage.setItem('biobuilder_auto_speak', String(next));
    } catch {
      // ignore
    }
    if (!next) {
      stopPlayback();
    } else if (pendingTurn) {
      lastAutoSpokenTurnIdRef.current = pendingTurn.id;
      speakQuestion(pendingTurn.question, false);
    }
  };

  const handleVoiceChange = (nextVoice: string) => {
    setVoiceName(nextVoice);
    stopPlayback();
    try {
      localStorage.setItem('biobuilder_voice_name', nextVoice);
    } catch {
      // ignore
    }
  };

  const startRecording = async () => {
    setVoiceError(null);
    stopPlayback();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError(
        'Voice recording is not supported in this browser. Try Chrome, Safari, Edge, or Firefox.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      cancelRecordingRef.current = false;

      const mimeType = pickBestAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const wasCanceled = cancelRecordingRef.current;
        const recordedMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: recordedMime });
        chunksRef.current = [];
        cleanupRecordingStream();

        if (wasCanceled || blob.size < 400) {
          return;
        }

        setTranscribing(true);
        setVoiceError(null);
        try {
          const audioBase64 = await blobToBase64(blob);
          const { transcript } = await transcribeAudio({
            projectId: project.id,
            audioBase64,
            mimeType: recordedMime,
            question: pendingTurn?.question || '',
          });
          if (transcript) {
            setAnswer((prev) => (prev.trim() ? `${prev.trim()}\n\n${transcript}` : transcript));
          } else {
            setVoiceError("We didn't catch any speech in that clip—try speaking a bit closer to the mic.");
          }
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : 'Could not transcribe your recording.'
          );
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS && mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      cleanupRecordingStream();
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access in your browser bar to speak answers.'
          : 'Unable to access your microphone.';
      setVoiceError(msg);
    }
  };

  const stopRecording = (cancel = false) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingStream();
    }
  };

  const handleAnswerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTurn || !answer.trim() || submitting || generatingStory || isRecording || transcribing) {
      return;
    }
    stopPlayback();
    setSubmitting(true);
    try {
      const text = answer.trim();
      setAnswer('');
      await onSubmitAnswer(pendingTurn, text);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside className="studio-panel" aria-label="Interview Mode Panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
        <div>
          <h2 style={{ fontSize: '1.3rem' }}>Interview Mode</h2>
          <p className="field-hint">
            {isOwner
              ? 'Speak or type your memories. Every 3 answers weaves a chapter.'
              : 'Speak or type your memories—the owner will weave answers into upcoming chapters.'}
          </p>
        </div>
      </div>

      {/* Voice Interview Settings Bar */}
      <div className="voice-controls-bar">
        <button
          id="toggle-auto-speak-btn"
          type="button"
          className={`btn btn-sm ${autoSpeak ? 'btn-sage' : 'btn-secondary'}`}
          onClick={handleToggleAutoSpeak}
          title={autoSpeak ? 'Mute voiced questions' : 'Automatically read new questions aloud'}
        >
          {autoSpeak ? <Volume2 size={14} /> : <VolumeX size={14} />}
          {autoSpeak ? 'Voice Questions: On' : 'Voice Questions: Off'}
        </button>

        <select
          id="interviewer-voice-select"
          aria-label="Interviewer voice"
          className="select voice-select"
          value={voiceName}
          onChange={(e) => handleVoiceChange(e.target.value)}
        >
          {VOICE_OPTIONS.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </div>

      {/* Progress toward next 3-answer story update */}
      <div
        style={{
          background: 'var(--bg-linen)',
          borderRadius: 'var(--radius-md)',
          padding: '0.75rem 0.9rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <div className="progress-dots" aria-label={`${answeredCount} of 3 answers ready`}>
            {[0, 1, 2].map((idx) => (
              <span
                key={idx}
                className={`progress-dot ${idx < answeredCount ? 'filled' : ''}`}
              />
            ))}
          </div>
          <span style={{ fontSize: '0.83rem', fontWeight: 500 }}>
            {queuedAnswered.length} answer{queuedAnswered.length === 1 ? '' : 's'} queued
            {queuedAnswered.length < 3 ? ' (3 per chapter)' : ' · ready to weave'}
          </span>
        </div>

        {isOwner && queuedAnswered.length > 0 && (
          <button
            id="update-story-now-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={generatingStory}
            onClick={onGenerateStoryNow}
          >
            {generatingStory ? (
              <>
                <span className="spinner" /> Writing...
              </>
            ) : (
              <>
                <Sparkles size={13} /> Update Now
              </>
            )}
          </button>
        )}
      </div>

      {voiceError && (
        <div className="banner banner-warn" role="alert">
          <span>{voiceError}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setVoiceError(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {generatingStory && (
        <div className="banner banner-info">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
            <span className="spinner" />
            Weaving answers into the biography and syncing the timeline...
          </span>
        </div>
      )}

      {lastUpdateSummary && !generatingStory && (
        <div className="banner banner-success" style={{ flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem' }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{lastUpdateSummary}</span>
          </div>
          {isOwner && project.recentSectionIds && project.recentSectionIds.length > 0 && (
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sage btn-sm"
                onClick={onViewRecentUpdates}
              >
                Read Recent Updates
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onViewFullStory}
              >
                <BookOpen size={13} /> Full Story
              </button>
            </div>
          )}
        </div>
      )}

      {/* Current question */}
      {loadingQuestion ? (
        <div className="question-box" style={{ alignItems: 'center', padding: '2rem 1rem' }}>
          <span className="spinner" />
          <span className="field-hint">Thinking of the next question...</span>
        </div>
      ) : pendingTurn ? (
        <form className="question-box" onSubmit={handleAnswerSubmit}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span
              className={`badge ${
                QUESTION_TYPE_META[pendingTurn.questionType]?.badgeClass || 'badge-accent'
              }`}
            >
              {QUESTION_TYPE_META[pendingTurn.questionType]?.label || 'Interview'}
            </span>

            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
              <button
                id="listen-question-btn"
                type="button"
                className={`btn btn-sm ${isSpeaking ? 'btn-sage' : 'btn-ghost'}`}
                disabled={loadingAudio || isRecording}
                onClick={() =>
                  isSpeaking ? stopPlayback() : speakQuestion(pendingTurn.question, false)
                }
                title={isSpeaking ? 'Stop reading aloud' : 'Read this question aloud'}
              >
                {loadingAudio ? (
                  <>
                    <span className="spinner" /> Voicing...
                  </>
                ) : isSpeaking ? (
                  <>
                    <Square size={12} /> Stop
                  </>
                ) : (
                  <>
                    <Volume2 size={13} /> Listen
                  </>
                )}
              </button>

              <button
                id="skip-question-btn"
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={submitting || generatingStory || isRecording}
                onClick={() => {
                  stopPlayback();
                  onSkipQuestion(pendingTurn.id);
                }}
                title="Skip and ask a different question"
              >
                <SkipForward size={13} />
                Skip
              </button>
            </div>
          </div>

          <p className="question-text">{pendingTurn.question}</p>

          {/* Voice Recording Banner / Controls */}
          {isRecording ? (
            <div className="recording-bar" role="status" aria-live="polite">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span className="recording-pulse" aria-hidden="true" />
                <strong>Listening · {formatDuration(recordingSeconds)}</strong>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => stopRecording(true)}
                >
                  Cancel
                </button>
                <button
                  id="stop-recording-btn"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => stopRecording(false)}
                >
                  <Square size={12} /> Done &amp; Transcribe
                </button>
              </div>
            </div>
          ) : transcribing ? (
            <div className="banner banner-info" role="status" aria-live="polite">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
                <span className="spinner" /> Transcribing your spoken memory...
              </span>
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="interview-answer-input" style={{ display: 'none' }}>
              Your answer
            </label>
            <textarea
              id="interview-answer-input"
              className="textarea"
              rows={4}
              maxLength={10000}
              placeholder="Click Speak Answer to talk naturally, or type your memory here..."
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              disabled={submitting || generatingStory || transcribing}
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              id="start-recording-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={isRecording || transcribing || submitting || generatingStory}
              onClick={startRecording}
            >
              <Mic size={14} color="var(--accent)" />
              {answer.trim() ? 'Add Voice Clip' : 'Speak Answer'}
            </button>

            <button
              id="submit-answer-btn"
              type="submit"
              className="btn btn-primary"
              disabled={!answer.trim() || submitting || generatingStory || isRecording || transcribing}
            >
              {submitting ? (
                <>
                  <span className="spinner" /> Saving...
                </>
              ) : (
                <>
                  <Send size={14} />
                  {isOwner && queuedAnswered.length >= 2
                    ? 'Submit & Draft Chapter'
                    : 'Submit Answer'}
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="question-box" style={{ alignItems: 'center', textAlign: 'center' }}>
          <p className="field-hint">Ready for your next interview question?</p>
          <button
            id="ask-next-question-btn"
            type="button"
            className="btn btn-primary btn-sm"
            disabled={loadingQuestion || generatingStory}
            onClick={() => onAskNextQuestion()}
          >
            <Sparkles size={14} /> Ask Next Question
          </button>
        </div>
      )}

      {/* Quick Idea Bank Topic Picker */}
      {queuedIdeas.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <span
            className="field-hint"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}
          >
            <Lightbulb size={13} color="var(--accent)" />
            Steer interview to an Idea Bank topic:
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {queuedIdeas.slice(0, 6).map((idea) => (
              <button
                key={idea.id}
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '0.78rem', padding: '0.28rem 0.6rem' }}
                disabled={loadingQuestion || generatingStory || isRecording}
                onClick={() => {
                  stopPlayback();
                  onAskNextQuestion({ focusIdeaId: idea.id });
                }}
              >
                {idea.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Recent Q&A History with Contributor Attribution */}
      {historyTurns.length > 0 && (
        <div className="history-list">
          <span className="field-hint" style={{ fontWeight: 600 }}>
            Recent Answers ({historyTurns.length})
          </span>
          {historyTurns.slice(0, 8).map((turn) => (
            <div key={turn.id} className="history-turn">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.4rem' }}>
                <span className="history-q">{turn.question}</span>
                <span
                  className={`badge ${
                    turn.status === 'incorporated' ? 'badge-sage' : 'badge-ochre'
                  }`}
                  style={{ flexShrink: 0, height: 'fit-content' }}
                >
                  {turn.status === 'incorporated' ? 'In Story' : 'Queued'}
                </span>
              </div>
              <p className="history-a">{turn.answer}</p>
              {turn.answeredByName && (
                <span className="field-hint" style={{ fontSize: '0.75rem' }}>
                  Answered by <strong>{turn.answeredByName}</strong>
                  {turn.answeredByRelationship ? ` · ${turn.answeredByRelationship}` : ''}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
};
