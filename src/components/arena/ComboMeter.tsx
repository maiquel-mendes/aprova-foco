import { Flame } from 'lucide-react';
import { ARENA_COPY } from './ArenaMessages';

interface ComboMeterProps {
  combo: number;
  multiplier: number;
  final?: boolean;
}

/** Escala de 5 degraus: cor e brilho acompanham o multiplicador da rodada. */
export function ComboMeter({ combo, multiplier, final = false }: ComboMeterProps) {
  const level = Math.min(5, Math.max(1, Math.round(multiplier * 2)));
  const label = final
    ? `${ARENA_COPY.bestCombo}: ${combo} · ×${multiplier}`
    : combo > 0
      ? `${ARENA_COPY.combo} ${combo} · ×${multiplier} — ${ARENA_COPY.comboLive}`
      : ARENA_COPY.comboIdle;

  return (
    <div
      className="arena-combo"
      data-level={level}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span className="arena-combo__flame" aria-hidden="true">
        <Flame size={22} strokeWidth={2.2} />
      </span>
      <span className="arena-combo__text">
        <strong className="font-mono-num">×{multiplier}</strong>
        <small>{label}</small>
      </span>
    </div>
  );
}
