import { ARENA_COPY } from './ArenaMessages';

/** Rótulo puro do medidor: valor potencial na partida, valor real no resultado. */
export function comboMeterLabel(combo: number, multiplier: number, final = false): string {
  if (final) {
    return `${ARENA_COPY.comboFinal} · ${ARENA_COPY.bestCombo}: ${combo} · ×${multiplier}`;
  }
  if (combo > 0) {
    const value = `${ARENA_COPY.combo} ${combo} · ×${multiplier}`;
    return `${value} — ${ARENA_COPY.comboPotential} · ${ARENA_COPY.comboLive}`;
  }
  return ARENA_COPY.comboIdle;
}
