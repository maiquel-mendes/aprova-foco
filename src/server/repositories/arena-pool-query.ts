/**
 * Compatibilidade da Arena com o pool compartilhado: nenhuma query duplicada.
 * Novos jogos devem importar `game-pool-query.ts` diretamente.
 */
import { type GameQuestion, pgDrawGameQuestionIds } from './game-pool-query.ts';

export type ArenaQuestion = GameQuestion;
export { pgHydrateGameCards as pgHydrateArenaCards } from './game-pool-query.ts';

export async function pgDrawArenaQuestionIds(
  seed: string,
  executor: Parameters<typeof pgDrawGameQuestionIds>[2] = undefined,
): Promise<string[]> {
  return pgDrawGameQuestionIds(seed, {}, executor);
}
