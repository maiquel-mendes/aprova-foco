import { useState } from 'react';
import { getRepositories } from '../../../repositories';
import { TRILHA_UI_COPY } from '../../../shared/games/games-copy.ts';
import {
  TRILHA_MESSAGES,
  type TrilhaAnswerResult,
  type TrilhaFinishResult,
  type TrilhaStartResult,
} from '../../../shared/games/trilha.ts';
import { SubjectPicker } from '../SubjectPicker';
import { TrilhaBoard } from './TrilhaBoard';
import './trilha.css';

type Phase = 'lobby' | 'playing' | 'result' | 'error' | 'empty';

interface TrilhaViewProps {
  uid: string;
  subjects: string[];
  onBack?: () => void;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function feedback(answer: TrilhaAnswerResult): string {
  if (answer.bonus) return TRILHA_MESSAGES.bonus;
  if (answer.eliminated) return TRILHA_MESSAGES.eliminated;
  return answer.correct
    ? TRILHA_UI_COPY.correct(answer.position)
    : TRILHA_UI_COPY.wrong(answer.position);
}

/** Orquestra a Trilha; movimento, acertos e XP continuam integralmente no servidor. */
export function TrilhaView({ uid, subjects, onBack }: TrilhaViewProps) {
  const repos = getRepositories();
  const [phase, setPhase] = useState<Phase>('lobby');
  const [subject, setSubject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<TrilhaStartResult | null>(null);
  const [answer, setAnswer] = useState<TrilhaAnswerResult | null>(null);
  const [result, setResult] = useState<TrilhaFinishResult | null>(null);
  const [error, setError] = useState('');

  async function finishRun(active: TrilhaStartResult) {
    const finished = await repos.trilha.finishTrilha(uid, active.runId);
    setResult(finished);
    setPhase('result');
  }

  async function start() {
    setBusy(true);
    try {
      const started = await repos.trilha.startTrilha(uid, { subject });
      setRun(started);
      setAnswer(null);
      setResult(null);
      setPhase('playing');
    } catch (failure) {
      setError(messageOf(failure, TRILHA_MESSAGES.errorTitle));
      setPhase(
        failure instanceof Error && failure.message === TRILHA_MESSAGES.emptyPool
          ? 'empty'
          : 'error',
      );
    } finally {
      setBusy(false);
    }
  }

  async function play(optionKey: string) {
    if (!run || busy) return;
    const question = answer?.bonus ?? answer?.next ?? run.question;
    if (!question) return;
    setBusy(true);
    try {
      const next = await repos.trilha.answerTrilha(uid, run.runId, {
        questionId: question.questionId,
        optionKey,
      });
      setAnswer(next);
      if (next.finished) await finishRun(run);
    } catch (failure) {
      setError(messageOf(failure, TRILHA_MESSAGES.errorTitle));
      setPhase('error');
    } finally {
      setBusy(false);
    }
  }

  function back() {
    setPhase('lobby');
    setRun(null);
    setAnswer(null);
    setResult(null);
  }

  const question = answer?.bonus ?? answer?.next ?? run?.question;
  const position = answer?.position ?? run?.position ?? 1;

  return (
    <section className="trilha" aria-label={TRILHA_MESSAGES.title}>
      <header className="trilha__header">
        <div>
          <p className="games-eyebrow">{TRILHA_UI_COPY.eyebrow}</p>
          <h2 className="games-title">{TRILHA_MESSAGES.title}</h2>
          <p className="games-subtitle">{TRILHA_MESSAGES.rules}</p>
        </div>
        {onBack && (
          <button type="button" className="games-button games-button--quiet" onClick={onBack}>
            {TRILHA_MESSAGES.back}
          </button>
        )}
      </header>

      {phase === 'lobby' && (
        <div className="trilha__lobby">
          <SubjectPicker
            subjects={subjects}
            value={subject}
            onChange={setSubject}
            hint={TRILHA_MESSAGES.rules}
            disabled={busy}
          />
          <button type="button" className="games-button" onClick={start} disabled={busy}>
            {busy ? TRILHA_UI_COPY.preparing : TRILHA_MESSAGES.start}
          </button>
        </div>
      )}

      {phase === 'empty' && (
        <div className="games-state" role="status">
          <p>{TRILHA_MESSAGES.emptyPool}</p>
          <button type="button" className="games-button" onClick={back}>
            {TRILHA_MESSAGES.back}
          </button>
        </div>
      )}

      {phase === 'error' && (
        <div className="games-state" role="alert">
          <p>{error}</p>
          <button type="button" className="games-button" onClick={back}>
            {TRILHA_MESSAGES.back}
          </button>
        </div>
      )}

      {phase === 'playing' && run && (
        <div className="trilha__play">
          <TrilhaBoard tiles={run.tiles} position={position} />
          <div className="trilha__question" aria-live="polite">
            {answer && <p className="trilha__feedback">{feedback(answer)}</p>}
            {question ? (
              <>
                <p className="trilha__meta">
                  {question.code} · {question.subject} · {question.topic}
                </p>
                <p className="trilha__statement">{question.statement}</p>
                <div className="trilha__options">
                  {question.options.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      className="games-button"
                      disabled={busy}
                      onClick={() => play(option.key)}
                    >
                      <b>{option.key}</b> {option.text}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p>{TRILHA_MESSAGES.climb}</p>
            )}
            <button
              type="button"
              className="games-button games-button--quiet"
              disabled={busy}
              onClick={() => finishRun(run)}
            >
              {TRILHA_UI_COPY.finish}
            </button>
          </div>
        </div>
      )}

      {phase === 'result' && result && (
        <div className="games-state" aria-live="polite">
          <h3>{TRILHA_MESSAGES.resultTitle}</h3>
          <p>{TRILHA_UI_COPY.summary(result.correctCount, result.wrongCount, result.maxCombo)}</p>
          <p>{TRILHA_UI_COPY.score(result.score, result.xpAwarded, result.xpRemainingToday)}</p>
          {result.xpAwarded === 0 && <p>{TRILHA_MESSAGES.noXpToday}</p>}
          <button type="button" className="games-button" onClick={back}>
            {TRILHA_MESSAGES.back}
          </button>
        </div>
      )}
    </section>
  );
}
