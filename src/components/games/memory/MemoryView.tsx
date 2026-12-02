import { useState } from 'react';
import { getRepositories } from '../../../repositories';
import { MEMORY_UI_COPY } from '../../../shared/games/games-copy.ts';
import {
  MEMORY_MESSAGES,
  type MemoryFinishResult,
  type MemoryStartResult,
} from '../../../shared/games/memory.ts';
import { SubjectPicker } from '../SubjectPicker';
import { MemoryBoard } from './MemoryBoard';
import './memory.css';

type Phase = 'lobby' | 'playing' | 'result' | 'error' | 'empty';

interface MemoryViewProps {
  uid: string;
  subjects: string[];
  onBack?: () => void;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Orquestra a Memória; o par e o gabarito são decididos no servidor. */
export function MemoryView({ uid, subjects, onBack }: MemoryViewProps) {
  const repos = getRepositories();
  const [phase, setPhase] = useState<Phase>('lobby');
  const [subject, setSubject] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<MemoryStartResult | null>(null);
  const [flipped, setFlipped] = useState<string[]>([]);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState('');
  const [summary, setSummary] = useState({ pairs: 0, flips: 0, score: 0, xp: 0, xpRemaining: 0 });
  const [result, setResult] = useState<MemoryFinishResult | null>(null);
  const [error, setError] = useState('');

  async function start() {
    setBusy(true);
    try {
      const started = await repos.memory.startMemory(uid, { subject });
      setRun(started);
      setFlipped([]);
      setMatched(new Set());
      setFeedback('');
      setSummary({ pairs: 0, flips: 0, score: 0, xp: 0, xpRemaining: started.xpRemainingToday });
      setResult(null);
      setPhase('playing');
    } catch (failure) {
      setError(messageOf(failure, MEMORY_MESSAGES.errorTitle));
      setPhase(
        failure instanceof Error && failure.message === MEMORY_MESSAGES.emptyPool
          ? 'empty'
          : 'error',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePick(cardId: string) {
    if (!run || busy || flipped.includes(cardId) || matched.has(cardId) || flipped.length >= 2)
      return;
    const nextFlipped = [...flipped, cardId];
    setFlipped(nextFlipped);
    if (nextFlipped.length < 2) return;
    setBusy(true);
    setFeedback('');
    try {
      const flip = await repos.memory.flipMemory(uid, run.runId, { cardIds: nextFlipped });
      const [first, second] = nextFlipped;
      const newMatched = flip.correct ? new Set([...matched, first!, second!]) : matched;
      setMatched(newMatched);
      setSummary((prev) => ({
        ...prev,
        pairs: flip.matchedPairs,
        flips: flip.flips,
        score: flip.score,
        xpRemaining: flip.xpRemainingToday,
      }));
      setFeedback(flip.correct ? MEMORY_MESSAGES.matched : MEMORY_MESSAGES.wrong);
      setFlipped([]);
      if (flip.matchedPairs >= 8) {
        const finished = await repos.memory.finishMemory(uid, run.runId);
        setResult(finished);
        setSummary((prev) => ({
          ...prev,
          xp: finished.xpAwarded,
          xpRemaining: finished.xpRemainingToday,
        }));
        setPhase('result');
      }
    } catch (failure) {
      setFlipped([]);
      setError(messageOf(failure, MEMORY_MESSAGES.errorTitle));
      setPhase('error');
    } finally {
      setBusy(false);
    }
  }

  function back() {
    setPhase('lobby');
    setRun(null);
    setFlipped([]);
    setMatched(new Set());
    setFeedback('');
    setResult(null);
  }

  return (
    <section className="memory" aria-label={MEMORY_MESSAGES.title}>
      <header className="memory__header">
        <div>
          <p className="games-eyebrow">{MEMORY_UI_COPY.eyebrow}</p>
          <h2 className="games-title">{MEMORY_MESSAGES.title}</h2>
          <p className="games-subtitle">{MEMORY_MESSAGES.rules}</p>
        </div>
        {onBack && (
          <button type="button" className="games-button games-button--quiet" onClick={onBack}>
            {MEMORY_MESSAGES.back}
          </button>
        )}
      </header>

      {phase === 'lobby' && (
        <div className="memory__lobby">
          <SubjectPicker
            subjects={subjects}
            value={subject}
            onChange={setSubject}
            hint={MEMORY_MESSAGES.rules}
            disabled={busy}
          />
          <button type="button" className="games-button" onClick={start} disabled={busy}>
            {busy ? MEMORY_UI_COPY.preparing : MEMORY_MESSAGES.start}
          </button>
        </div>
      )}

      {phase === 'empty' && (
        <div className="games-state" role="status">
          <p>{MEMORY_MESSAGES.emptyPool}</p>
          <button type="button" className="games-button" onClick={back}>
            {MEMORY_MESSAGES.back}
          </button>
        </div>
      )}

      {phase === 'error' && (
        <div className="games-state" role="alert">
          <p>{error}</p>
          <button type="button" className="games-button" onClick={back}>
            {MEMORY_MESSAGES.back}
          </button>
        </div>
      )}

      {phase === 'playing' && run && (
        <div className="memory__play">
          <p className="memory__status" aria-live="polite">
            {MEMORY_UI_COPY.matched(summary.pairs)} · {MEMORY_UI_COPY.flips(summary.flips)}
          </p>
          {feedback && (
            <p className="memory__feedback" aria-live="polite">
              {feedback}
            </p>
          )}
          <MemoryBoard
            cards={run.cards}
            flipped={flipped}
            matched={matched}
            disabled={busy}
            onPick={handlePick}
          />
          <button
            type="button"
            className="games-button games-button--quiet"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const finished = await repos.memory.finishMemory(uid, run.runId);
                setResult(finished);
                setSummary((prev) => ({
                  ...prev,
                  xp: finished.xpAwarded,
                  xpRemaining: finished.xpRemainingToday,
                }));
                setPhase('result');
              } catch (failure) {
                setError(messageOf(failure, MEMORY_MESSAGES.errorTitle));
                setPhase('error');
              } finally {
                setBusy(false);
              }
            }}
          >
            {MEMORY_UI_COPY.finish}
          </button>
        </div>
      )}

      {phase === 'result' && result && (
        <div className="games-state" aria-live="polite">
          <h3>{MEMORY_MESSAGES.resultTitle}</h3>
          <p>
            {MEMORY_UI_COPY.matched(result.matchedPairs)} · {MEMORY_UI_COPY.flips(result.flips)}
          </p>
          <p>{MEMORY_UI_COPY.score(result.score, result.xpAwarded, result.xpRemainingToday)}</p>
          {result.xpAwarded === 0 && <p>{MEMORY_MESSAGES.noXpToday}</p>}
          <button type="button" className="games-button" onClick={back}>
            {MEMORY_MESSAGES.back}
          </button>
        </div>
      )}
    </section>
  );
}
