import type { MemoryCard } from '../../../shared/games/memory.ts';

interface MemoryBoardProps {
  cards: MemoryCard[];
  flipped: string[];
  matched: Set<string>;
  disabled: boolean;
  onPick: (cardId: string) => void;
}

export function MemoryBoard({ cards, flipped, matched, disabled, onPick }: MemoryBoardProps) {
  return (
    <div className="memory-board">
      {cards.map((card) => {
        const isOpen = flipped.includes(card.cardId) || matched.has(card.cardId);
        const isDone = matched.has(card.cardId);
        return (
          <button
            key={card.cardId}
            type="button"
            className={`memory-card ${isOpen ? 'memory-card--open' : ''} ${isDone ? 'memory-card--done' : ''}`}
            aria-label={isOpen ? card.text : 'Carta virada'}
            disabled={disabled || isOpen}
            onClick={() => onPick(card.cardId)}
          >
            <span className="memory-card__inner">
              <span className="memory-card__back" aria-hidden={!isOpen}>
                <b>{card.side === 'statement' ? 'Pergunta' : 'Resposta'}</b>
                <span className="memory-card__text">{card.text}</span>
                {card.source && <small className="memory-card__source">{card.source}</small>}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
