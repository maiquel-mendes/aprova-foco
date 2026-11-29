import { RotateCcw, Trophy } from 'lucide-react';
import type { ArenaCard, CardGameRunResult } from '../../shared/gamification/arena';
import { ARENA_COPY } from './ArenaMessages';
import { ComboMeter } from './ComboMeter';
import { XpCeilingBadge } from './XpCeilingBadge';

interface CardGameResultProps {
  result: CardGameRunResult;
  cards: ArenaCard[];
  xpAwardedToday: number;
  onReplay: () => void;
  onBack: () => void;
}

/** Resultado authoritative: todos os números vêm do servidor. */
export function CardGameResult({
  result,
  cards,
  xpAwardedToday,
  onReplay,
  onBack,
}: CardGameResultProps) {
  const codeById = new Map(cards.map((card) => [card.questionId, card.code]));
  const finalMultiplier = result.rounds.reduce(
    (best, round) => Math.max(best, round.multiplier),
    1,
  );
  const ceiling = xpAwardedToday + result.xpAwarded;

  return (
    <section className="arena-result" aria-live="polite" aria-label={ARENA_COPY.resultTitle}>
      <header className="arena-result__head">
        <span className="arena-result__trophy" aria-hidden="true">
          <Trophy size={26} />
        </span>
        <div>
          <p className="arena-eyebrow">{ARENA_COPY.eyebrow}</p>
          <h2 className="arena-title arena-title--sm">{ARENA_COPY.resultTitle}</h2>
        </div>
        <ComboMeter combo={result.maxCombo} multiplier={finalMultiplier} final />
      </header>

      <div className="arena-result__stats">
        <div className="arena-stat arena-stat--feature">
          <span>{ARENA_COPY.score}</span>
          <strong className="font-mono-num">{result.score}</strong>
        </div>
        <div className="arena-stat">
          <span>{ARENA_COPY.hits}</span>
          <strong className="font-mono-num">
            {result.correctCount}/{cards.length}
          </strong>
        </div>
        <div className="arena-stat">
          <span>{ARENA_COPY.bestCombo}</span>
          <strong className="font-mono-num">{result.maxCombo}</strong>
        </div>
        <div className="arena-stat arena-stat--xp">
          <span>{ARENA_COPY.xpEarned}</span>
          <strong className="font-mono-num">+{result.xpAwarded}</strong>
        </div>
      </div>

      <XpCeilingBadge awarded={ceiling} remaining={result.xpRemainingToday} compact />
      {result.xpAwarded === 0 ? (
        <p className="arena-note">Teto de hoje atingido: a pontuação conta, o XP não.</p>
      ) : null}

      <ul className="arena-rounds">
        {result.rounds.map((round, index) => (
          <li key={round.questionId} className="arena-round">
            <span className="arena-round__index font-mono-num">{index + 1}</span>
            <span className="arena-round__code font-mono-num">
              {codeById.get(round.questionId) ?? round.questionId.slice(0, 8)}
            </span>
            <span className={round.correct ? 'arena-round__hit' : 'arena-round__miss'}>
              {round.correct ? ARENA_COPY.correct : ARENA_COPY.wrong}
            </span>
            <span className="arena-round__mult font-mono-num">×{round.multiplier}</span>
          </li>
        ))}
      </ul>

      <footer className="arena-result__actions">
        <button type="button" className="arena-btn" onClick={onReplay}>
          <RotateCcw size={16} aria-hidden="true" />
          {ARENA_COPY.replay}
        </button>
        <button type="button" className="arena-btn arena-btn--ghost" onClick={onBack}>
          {ARENA_COPY.back}
        </button>
      </footer>
    </section>
  );
}
