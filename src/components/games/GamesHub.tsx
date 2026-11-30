import { Brain, Gamepad2, Grid3x3, Route } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getRepositories } from '../../repositories';
import { GAMES_COPY } from '../../shared/games/games-copy.ts';
import { CardGameView } from '../arena/CardGameView';
import { MemoryView } from './memory/MemoryView';
import { TrilhaView } from './trilha/TrilhaView';
import './games.css';

type Game = 'arena' | 'trilha' | 'memoria' | 'bingo';

const GAMES = [
  { id: 'arena', icon: Gamepad2, ready: true },
  { id: 'trilha', icon: Route, ready: true },
  { id: 'memoria', icon: Brain, ready: true },
  { id: 'bingo', icon: Grid3x3, ready: false },
] as const;

/** Hub dono da entrada dos jogos; a Arena permanece com a lógica intacta. */
export function GamesHub({ uid }: { uid: string }) {
  const repos = getRepositories();
  // Q1: sem router — estado interno e a Arena como aba inicial.
  const [active, setActive] = useState<Game>('arena');
  const [subjects, setSubjects] = useState<string[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    repos.trilha
      .listTrilhaSubjects(uid)
      .then((list) => {
        if (alive) {
          setSubjects(list);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (alive) setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, [repos, uid, reload]);

  return (
    <main className="games-hub">
      <header className="games-hub__header">
        <p className="games-eyebrow">{GAMES_COPY.eyebrow}</p>
        <h1 className="games-title">{GAMES_COPY.title}</h1>
        <p className="games-subtitle">{GAMES_COPY.subtitle}</p>
      </header>

      <div className="games-hub__cards" role="tablist" aria-label={GAMES_COPY.select}>
        {GAMES.map((game) => {
          const Icon = game.icon;
          const copy = GAMES_COPY[game.id];
          return (
            <button
              key={game.id}
              type="button"
              role="tab"
              className={`games-card ${active === game.id ? 'games-card--active' : ''}`}
              aria-selected={active === game.id}
              aria-current={active === game.id ? 'true' : undefined}
              aria-disabled={!game.ready}
              disabled={!game.ready}
              onClick={() => game.ready && setActive(game.id)}
            >
              <Icon className="games-card__icon" aria-hidden="true" />
              <b>{copy.label}</b>
              <span>{copy.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="games-hub__body">
        {active === 'arena' ? (
          <CardGameView uid={uid} />
        ) : active === 'memoria' ? (
          <MemoryView uid={uid} subjects={subjects} onBack={() => setActive('arena')} />
        ) : status === 'loading' ? (
          <p aria-live="polite">{GAMES_COPY.loading}</p>
        ) : status === 'error' ? (
          <div className="games-state" role="alert">
            <p>{GAMES_COPY.error}</p>
            <button type="button" className="games-button" onClick={() => setReload((n) => n + 1)}>
              {GAMES_COPY.retry}
            </button>
          </div>
        ) : (
          <TrilhaView uid={uid} subjects={subjects} onBack={() => setActive('arena')} />
        )}
      </div>
    </main>
  );
}
