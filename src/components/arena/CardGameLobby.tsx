import { ArrowRight, Layers3, Sparkles } from 'lucide-react';
import { ARENA_COPY } from './ArenaMessages';
import { XpCeilingBadge } from './XpCeilingBadge';

interface CardGameLobbyProps {
  xpAwardedToday: number;
  xpRemainingToday: number;
  empty?: boolean;
  busy?: boolean;
  onStart: () => void;
}

/** Lobby: regras curtas, baralho decorativo e estado vazio explicado. */
export function CardGameLobby({
  xpAwardedToday,
  xpRemainingToday,
  empty = false,
  busy = false,
  onStart,
}: CardGameLobbyProps) {
  return (
    <section className="arena-lobby" aria-label={ARENA_COPY.title}>
      <div className="arena-lobby__art" aria-hidden="true">
        <span className="arena-lobby__card arena-lobby__card--one" />
        <span className="arena-lobby__card arena-lobby__card--two" />
        <span className="arena-lobby__card arena-lobby__card--three">
          <Sparkles size={28} />
        </span>
      </div>

      <div className="arena-lobby__copy">
        <p className="arena-eyebrow">{ARENA_COPY.eyebrow}</p>
        <h2 className="arena-title">{ARENA_COPY.title}</h2>
        <p className="arena-subtitle">{ARENA_COPY.subtitle}</p>
        <p className="arena-rules">
          <Layers3 size={16} aria-hidden="true" />
          {empty ? ARENA_COPY.emptyHint : ARENA_COPY.rules}
        </p>
        <XpCeilingBadge awarded={xpAwardedToday} remaining={xpRemainingToday} />

        <button
          type="button"
          className="arena-btn arena-btn--primary"
          onClick={onStart}
          disabled={empty || busy}
        >
          <Sparkles size={18} aria-hidden="true" />
          {busy ? ARENA_COPY.starting : ARENA_COPY.start}
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        {empty ? <p className="arena-empty__hint">{ARENA_COPY.emptyHint}</p> : null}
      </div>
    </section>
  );
}
