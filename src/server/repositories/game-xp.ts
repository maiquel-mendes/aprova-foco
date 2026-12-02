/** Teto diário compartilhado: Arena + Trilha + Memória na mesma janela UTC. */
import { sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { applyDailyCeiling, dayBounds } from '../gamification/economy.ts';

type LockExecutor = Pick<ReturnType<typeof getPgDb>, 'select' | 'execute'>;

/** Primeira instrução da transação de finish: serializa o teto por usuário. */
export async function withDailyGameLock(executor: LockExecutor, userId: string): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

/**
 * Filtro único do teto: usuário, run encerrada e janela UTC do servidor.
 * As três tabelas de jogos têm as mesmas colunas, então a regra vive só aqui.
 */
function xpWindow(userId: string, start: Date, end: Date) {
  return sql`where user_id = ${userId} and status = 'finished'
    and finished_at >= ${start} and finished_at < ${end}`;
}

/**
 * Uma única soma entre os três jogos evita farm e duplicação de regra de teto.
 * `union all` mantém uma leitura por finish; o lock continua sendo a primeira instrução.
 */
export async function pgSumGameXpAwardedToday(
  userId: string,
  start: Date,
  end: Date,
  executor: Pick<ReturnType<typeof getPgDb>, 'execute'> = getPgDb(),
): Promise<number> {
  const window = xpWindow(userId, start, end);
  const result = await executor.execute(sql`
    select coalesce(sum(xp_awarded), 0)::int as total from (
      select xp_awarded from card_game_runs ${window}
      union all
      select xp_awarded from trilha_runs ${window}
      union all
      select xp_awarded from memory_runs ${window}
    ) as games`);
  return Number((result.rows as Array<{ total: number }>)[0]?.total ?? 0);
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
