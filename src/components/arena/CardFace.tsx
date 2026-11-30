import { BookOpen, Gavel, Landmark, Scale, Sparkles, Target } from 'lucide-react';
import type { ArenaCard } from '../../shared/gamification/arena';
import { ARENA_COPY } from './ArenaMessages';

interface CardFaceProps {
  card: ArenaCard;
  index: number;
  total: number;
  chosen?: string | null;
  revealed?: boolean;
  correct?: boolean;
  multiplier?: number;
  disabled?: boolean;
  onChoose: (optionKey: string) => void;
}

/** Glifo por disciplina reaproveita ícones já usados no projeto, sem lib nova. */
function subjectIcon(subject: string) {
  const name = subject.toLowerCase();
  if (name.includes('constitucional') || name.includes('direito')) return Scale;
  if (name.includes('penal') || name.includes('processo')) return Gavel;
  if (name.includes('administrativo') || name.includes('fiscal')) return Landmark;
  if (name.includes('técnico') || name.includes('informática')) return Target;
  return BookOpen;
}
export function CardFace({
  card,
  index,
  total,
  chosen = null,
  revealed = false,
  correct,
  multiplier,
  disabled = false,
  onChoose,
}: CardFaceProps) {
  const Icon = subjectIcon(card.subject);
  const verdict = revealed ? (correct ? ARENA_COPY.correct : ARENA_COPY.wrong) : null;
  const seal = !revealed && multiplier ? `×${multiplier}` : '';
  return (
    <article
      className={`arena-card${revealed ? ' arena-card--revealed' : ''}${
        revealed && correct === false ? ' arena-card--wrong' : ''
      }`}
      aria-label={`${ARENA_COPY.card} ${index + 1} ${ARENA_COPY.of} ${total}: ${card.subject}`}
    >
      <div className="arena-card__inner">
        <header className="arena-card__top">
          <span className="arena-card__glyph" aria-hidden="true">
            <Icon size={20} />
          </span>
          <span className="arena-card__code font-mono-num">{card.code}</span>
          <span className="arena-card__difficulty">{card.difficulty}</span>
          {seal ? <span title={ARENA_COPY.comboPotential}>{seal}</span> : null}
        </header>

        <p className="arena-card__statement">{card.statement}</p>
        <p className="arena-card__meta">
          {card.subject} · {card.topic}
        </p>

        <div className="arena-card__options">
          {card.options.map((option) => (
            <button
              key={option.key}
              type="button"
              className={`arena-option${chosen === option.key ? ' arena-option--chosen' : ''}`}
              aria-pressed={chosen === option.key}
              disabled={disabled || revealed}
              onClick={() => onChoose(option.key)}
            >
              <span className="arena-option__key font-mono-num">{option.key}</span>
              <span>{option.text}</span>
            </button>
          ))}
        </div>

        <footer className="arena-card__foot" aria-live="polite">
          {chosen && !revealed ? <span>{ARENA_COPY.answered}</span> : null}
          {verdict ? (
            <span className="arena-card__verdict">
              {verdict}
              {multiplier ? ` · ×${multiplier}` : ''}
            </span>
          ) : null}
          {!chosen && !revealed ? <span>{ARENA_COPY.playing}</span> : null}
          <Sparkles size={14} aria-hidden="true" />
        </footer>
      </div>
    </article>
  );
}
