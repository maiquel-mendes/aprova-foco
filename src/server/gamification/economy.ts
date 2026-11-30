/**
 * Economia compartilhada dos jogos: tetos e janela UTC.
 * Módulo puro — seguro para o cliente; o lock transacional vive em `game-xp.ts`.
 */
export const MAX_XP_PER_RUN = 60;
export const MAX_XP_PER_DAY = 100;
export const RUN_TTL_MINUTES = 30;

export function applyDailyCeiling(
  xp: number,
  alreadyAwardedToday: number,
): { granted: number; remaining: number } {
  const available = Math.max(0, MAX_XP_PER_DAY - Math.max(0, alreadyAwardedToday));
  const granted = Math.max(0, Math.min(Math.max(0, xp), available));
  return { granted, remaining: available - granted };
}

/** Janela UTC do dia do servidor, usada no finish — nunca vinda do cliente. */
export function dayBounds(now = new Date()): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return { start, end: new Date(start.getTime() + 86_400_000) };
}
