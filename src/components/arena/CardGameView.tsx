import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { getRepositories } from '../../repositories';
import { MAX_XP_PER_DAY } from '../../server/gamification/card-game';
import type {
  CardGameAnswer,
  CardGameRunResult,
  CardGameStartResult,
} from '../../shared/gamification/arena';
import './arena.css';
import { ARENA_COPY } from './ArenaMessages';
import { CardGameLobby } from './CardGameLobby';
import { CardGameResult } from './CardGameResult';
import { CardGameTable } from './CardGameTable';

type Phase = 'lobby' | 'playing' | 'result' | 'error' | 'empty';

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : ARENA_COPY.network;
}

/** Orquestra estados da Arena; regras e XP ficam integralmente no servidor. */
export function CardGameView({ uid }: { uid: string }) {
  const repos = getRepositories();
  const [phase, setPhase] = useState<Phase>('lobby');
  const [game, setGame] = useState<CardGameStartResult | null>(null);
  const [result, setResult] = useState<CardGameRunResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [xpAwardedToday, setXpAwardedToday] = useState(0);
  const [xpRemainingToday, setXpRemainingToday] = useState(MAX_XP_PER_DAY);

  async function handleStart() {
    setBusy(true);
    try {
      const started = await repos.gamification.startCardGame(uid);
      setGame(started);
      setResult(null);
      setXpAwardedToday(started.xpAwardedToday);
      setXpRemainingToday(started.xpRemainingToday);
      setPhase('playing');
    } catch (cause) {
      const message = messageOf(cause);
      setError(message);
      setPhase(message.includes('5 questões') ? 'empty' : 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish(answers: CardGameAnswer[]) {
    if (!game) return;
    setBusy(true);
    try {
      const finished = await repos.gamification.finishCardGame(uid, game.runId, { answers });
      setResult(finished);
      setXpAwardedToday((current) => current + finished.xpAwarded);
      setXpRemainingToday(finished.xpRemainingToday);
      setPhase('result');
    } catch (cause) {
      setError(messageOf(cause));
      setPhase('error');
    } finally {
      setBusy(false);
    }
  }

  function backToLobby() {
    setPhase('lobby');
    setError('');
    setGame(null);
    setResult(null);
  }

  return (
    <div className="arena">
      {phase === 'lobby' || phase === 'empty' ? (
        <CardGameLobby
          xpAwardedToday={xpAwardedToday}
          xpRemainingToday={xpRemainingToday}
          empty={phase === 'empty'}
          busy={busy}
          onStart={handleStart}
        />
      ) : null}

      {phase === 'playing' && game ? (
        <CardGameTable
          cards={game.cards}
          busy={busy}
          onFinish={handleFinish}
          onCancel={backToLobby}
        />
      ) : null}

      {phase === 'result' && result && game ? (
        <CardGameResult
          result={result}
          cards={game.cards}
          xpAwardedToday={xpAwardedToday - result.xpAwarded}
          onReplay={handleStart}
          onBack={backToLobby}
        />
      ) : null}

      {phase === 'error' ? (
        <section className="arena-error" role="alert" aria-live="assertive">
          <AlertTriangle size={28} aria-hidden="true" />
          <h2 className="arena-title arena-title--sm">{ARENA_COPY.errorTitle}</h2>
          <p>{error || ARENA_COPY.errorHint}</p>
          <button type="button" className="arena-btn" onClick={handleStart} disabled={busy}>
            {busy ? ARENA_COPY.starting : ARENA_COPY.retry}
          </button>
          <button type="button" className="arena-btn arena-btn--ghost" onClick={backToLobby}>
            {ARENA_COPY.back}
          </button>
        </section>
      ) : null}
    </div>
  );
}
