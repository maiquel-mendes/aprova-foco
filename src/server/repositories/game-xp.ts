/** Teto diário compartilhado: Arena + Trilha na mesma janela UTC. */
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { cardGameRunsTable, trilhaRunsTable } from '../db/schema.ts';
import { applyDailyCeiling, dayBounds } from '../gamification/economy.ts';

type Selector = Pick<ReturnType<typeof getPgDb>, 'select'>;
type LockExecutor = Pick<ReturnType<typeof getPgDb>, 'select' | 'execute'>;

/** Primeira instrução da transação de finish: serializa o teto por usuário. */
export async function withDailyGameLock(executor: LockExecutor, userId: string): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

/** Uma única soma entre jogos evita farm e duplicação de regra de teto. */
export async function pgSumGameXpAwardedToday(
  userId: string,
  start: Date,
  end: Date,
  executor: Selector = getPgDb(),
): Promise<number> {
  const [arena, trilha] = await Promise.all([
    executor
      .select({ total: sql<number>`coalesce(sum(${cardGameRunsTable.xpAwarded}), 0)::int` })
      .from(cardGameRunsTable)
      .where(
        and(
          eq(cardGameRunsTable.userId, userId),
          eq(cardGameRunsTable.status, 'finished'),
          gte(cardGameRunsTable.finishedAt, start),
          lt(cardGameRunsTable.finishedAt, end),
        ),
      ),
    executor
      .select({ total: sql<number>`coalesce(sum(${trilhaRunsTable.xpAwarded}), 0)::int` })
      .from(trilhaRunsTable)
      .where(
        and(
          eq(trilhaRunsTable.userId, userId),
          eq(trilhaRunsTable.status, 'finished'),
          gte(trilhaRunsTable.finishedAt, start),
          lt(trilhaRunsTable.finishedAt, end),
        ),
      ),
  ]);
  return Number(arena?.[0]?.total ?? 0) + Number(trilha?.[0]?.total ?? 0);
}

/** Lock de jogos como primeira instrução, depois soma e teto dentro da transação. */
export async function dailyGameState(
  executor: LockExecutor,
  userId: string,
): Promise<{ awardedToday: number; remaining: number }> {
  await withDailyGameLock(executor, userId);
  const { start, end } = dayBounds();
  const awardedToday = await pgSumGameXpAwardedToday(userId, start, end, executor);
  return { awardedToday, remaining: applyDailyCeiling(0, awardedToday).remaining };
}
