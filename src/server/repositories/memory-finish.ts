/** Finish atômico da Memória: uso único, teto global e XP na mesma transação. */
import { and, eq } from 'drizzle-orm';
import type { MemoryFinishResult } from '../../shared/games/memory.ts';
import { MEMORY_XP_PER_RUN } from '../../shared/games/memory.ts';
import { getPgDb } from '../db/client.ts';
import { memoryRunsTable } from '../db/schema.ts';
import { applyDailyCeiling } from '../gamification/economy.ts';
import { type AchievementEvent, evaluateAchievements } from '../gamification/evaluator.ts';
import { dailyGameState } from './game-xp.ts';
import { type MemoryRun, memoryFinishResult, pgGetMemoryRun } from './memory-runs.ts';
import { addXpAndCheckStreak } from './postgres.ts';

type Db = ReturnType<typeof getPgDb>;

function owned(runId: string, userId: string) {
  return and(eq(memoryRunsTable.id, runId), eq(memoryRunsTable.userId, userId));
}

/** UPDATE ... RETURNING garante uso único; teto e XP são decididos na transação. */
export async function pgFinishMemoryRun(
  runId: string,
  userId: string,
  executor: Db = getPgDb(),
): Promise<MemoryFinishResult | null> {
  return executor.transaction(async (tx) => {
    const { awardedToday } = await dailyGameState(tx, userId);
    const run = await pgGetMemoryRun(runId, userId, tx);
    if (!run) return null;
    if (run.status !== 'open') {
      return memoryFinishResult(run, true, applyDailyCeiling(0, awardedToday).remaining);
    }
    const { granted, remaining } = applyDailyCeiling(MEMORY_XP_PER_RUN, awardedToday);
    const [claimed] = await tx
      .update(memoryRunsTable)
      .set({ status: 'finished', xpAwarded: granted, finishedAt: new Date() })
      .where(and(owned(runId, userId), eq(memoryRunsTable.status, 'open')))
      .returning();
    if (!claimed) {
      const original = await pgGetMemoryRun(runId, userId, tx);
      return original
        ? memoryFinishResult(original, true, applyDailyCeiling(0, awardedToday).remaining)
        : null;
    }
    if (granted > 0) await addXpAndCheckStreak(userId, granted, tx);
    // Evento no-op reaproveitado: nenhuma medalha ativa usa `card_game_score`.
    const event = { kind: 'card_game_score', score: claimed.score } as unknown as AchievementEvent;
    await evaluateAchievements(userId, event, tx);
    return memoryFinishResult(claimed as MemoryRun, false, remaining);
  });
}
