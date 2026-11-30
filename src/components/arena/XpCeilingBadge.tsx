import { ARENA_COPY, xpText } from './ArenaMessages';

interface XpCeilingBadgeProps {
  awarded: number;
  remaining: number;
  compact?: boolean;
}

/** XP do dia e teto: a barra é informativa, nunca autoriza crédito. */
export function XpCeilingBadge({ awarded, remaining, compact = false }: XpCeilingBadgeProps) {
  const percent = Math.max(0, Math.min(100, awarded));
  return (
    <div className={`arena-xp${compact ? ' arena-xp--compact' : ''}`}>
      <div className="arena-xp__row">
        <span className="arena-xp__label">{ARENA_COPY.ceiling}</span>
        <strong className="arena-xp__value font-mono-num">{xpText(awarded, remaining)}</strong>
      </div>
      <div className="arena-xp__track" role="presentation">
        <span style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
