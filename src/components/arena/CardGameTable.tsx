import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useState } from 'react';
import { multiplierForCombo } from '../../server/gamification/card-game';
import type { ArenaCard, CardGameAnswer } from '../../shared/gamification/arena';
import { ARENA_COPY } from './ArenaMessages';
import { CardFace } from './CardFace';
import { ComboMeter } from './ComboMeter';

interface CardGameTableProps {
  cards: ArenaCard[];
  onFinish: (answers: CardGameAnswer[]) => void;
  onCancel: () => void;
  busy?: boolean;
}

/** Mesa: uma carta por vez; o gabarito só volta do servidor no resultado. */
export function CardGameTable({ cards, onFinish, onCancel, busy = false }: CardGameTableProps) {
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const card = cards[index]!;
  const answered = Object.keys(picks).length;
  const potentialMultiplier = multiplierForCombo(answered);
  const isLast = index === cards.length - 1;
  const canAdvance = Boolean(picks[card.questionId]) && !busy;

  const advance = () => {
    if (!canAdvance) return;
    if (!isLast) {
      setIndex((current) => current + 1);
      return;
    }
    const answers: CardGameAnswer[] = cards.map((item) => ({
      questionId: item.questionId,
      optionKey: picks[item.questionId]!,
    }));
    onFinish(answers);
  };

  return (
    <section className="arena-table" aria-label="Mesa da Arena de Cartas">
      <header className="arena-table__head">
        <div>
          <p className="arena-eyebrow">{ARENA_COPY.eyebrow}</p>
          <h2 className="arena-title arena-title--sm">{ARENA_COPY.title}</h2>
        </div>
        <ComboMeter combo={answered} multiplier={potentialMultiplier} />
      </header>

      <div className="arena-table__progress" aria-live="polite">
        {cards.map((item, position) => (
          <button
            key={item.questionId}
            type="button"
            className={`arena-dot${picks[item.questionId] ? ' arena-dot--done' : ''}${
              position === index ? ' arena-dot--current' : ''
            }`}
            aria-label={`${ARENA_COPY.card} ${position + 1}${picks[item.questionId] ? ' ✓' : ''}`}
            aria-current={position === index ? 'step' : undefined}
            onClick={() => !busy && setIndex(position)}
          >
            {position + 1}
          </button>
        ))}
        <span className="arena-table__count font-mono-num">
          {answered}/{cards.length}
        </span>
      </div>

      <CardFace
        card={card}
        index={index}
        total={cards.length}
        chosen={picks[card.questionId] ?? null}
        multiplier={potentialMultiplier}
        disabled={busy}
        onChoose={(optionKey) =>
          setPicks((current) => ({ ...current, [card.questionId]: optionKey }))
        }
      />

      <footer className="arena-table__actions">
        <button
          type="button"
          className="arena-btn arena-btn--ghost"
          onClick={onCancel}
          disabled={busy}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {ARENA_COPY.back}
        </button>
        <button type="button" className="arena-btn" onClick={advance} disabled={!canAdvance}>
          {isLast ? (
            <>
              <Check size={16} aria-hidden="true" />
              {busy ? ARENA_COPY.finishing : ARENA_COPY.finish}
            </>
          ) : (
            <>
              {ARENA_COPY.next}
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </footer>
      <p className="arena-sr-only" aria-live="polite">
        {answered === cards.length ? ARENA_COPY.allAnswered : ARENA_COPY.playing}
      </p>
    </section>
  );
}
