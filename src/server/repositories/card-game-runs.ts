/** Persistência da Arena: consultas e transação atômica do finish. */
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { CardGameAnswer, CardGameRunResult } from '../../shared/gamification/arena.ts';
import { getPgDb } from '../db/client.ts';
import { cardGameRunsTable, questionsTable } from '../db/schema.ts';
import {
  applyDailyCeiling,
  dayBounds,
  RUN_TTL_MINUTES,
  type RunScore,
} from '../gamification/card-game.ts';
import { type AchievementEvent, evaluateAchievements } from '../gamification/evaluator.ts';
import { addXpAndCheckStreak } from './postgres.ts';

type Db = ReturnType<typeof getPgDb>;
type QueryExecutor = Pick<Db, 'select' | 'insert' | 'update' | 'execute'>;
type Selector = Pick<Db, 'select'>;
type AnswerRecord = CardGameAnswer & { correct: boolean; multiplier: number };
export type ArenaRun = Omit<typeof cardGameRunsTable.$inferSelect, 'answers'> & {
  answers: AnswerRecord[] | null;
};
type FinishRecord = Omit<CardGameRunResult, 'xpRemainingToday'>;

export interface ArenaFinishInput {
  answers: AnswerRecord[];
  /** Pontuação pura; o teto diário é aplicado dentro da transação. */
  scoring: RunScore;
}

function cutoff(): Date {
  return new Date(Date.now() - RUN_TTL_MINUTES * 60_000);
}

function toResult(run: ArenaRun, replayed: boolean): FinishRecord {
  return {
    runId: run.id,
    score: run.score ?? 0,
    correctCount: run.correctCount ?? 0,
    maxCombo: run.maxCombo ?? 0,
    xpAwarded: run.xpAwarded,
    rounds: (run.answers ?? []).map((answer) => ({
      questionId: answer.questionId,
      correct: answer.correct,
      multiplier: answer.multiplier,
    })),
    replayed,
  };
}

/** Filtro de posse reaproveitado na consulta, expiração e claim atômico. */
function ownRun(runId: string, userId: string) {
  return and(eq(cardGameRunsTable.id, runId), eq(cardGameRunsTable.userId, userId));
}

function ownedRun(executor: Selector, runId: string, userId: string) {
  return executor.select().from(cardGameRunsTable).where(ownRun(runId, userId)).limit(1);
}

/** Primeira instrução: serializa o teto diário por usuário até o commit. */
async function dailyState(
  executor: QueryExecutor,
  userId: string,
): Promise<{ awardedToday: number; remaining: number }> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
  const { start, end } = dayBounds();
  const awardedToday = await pgSumXpAwardedToday(userId, start, end, executor);
  return { awardedToday, remaining: applyDailyCeiling(0, awardedToday).remaining };
}

/** Reaproveita a run aberta na janela e expira as antigas antes de criar outra. */
export async function pgFindOpenCardGameRun(
  userId: string,
  executor: QueryExecutor = getPgDb(),
): Promise<ArenaRun | null> {
  const owner = eq(cardGameRunsTable.userId, userId);
  const open = eq(cardGameRunsTable.status, 'open');
  await executor
    .update(cardGameRunsTable)
    .set({ status: 'expired' })
    .where(and(owner, open, lt(cardGameRunsTable.startedAt, cutoff())));
  const [found] = await executor
    .select()
    .from(cardGameRunsTable)
    .where(and(owner, open, gte(cardGameRunsTable.startedAt, cutoff())))
    .orderBy(desc(cardGameRunsTable.startedAt))
    .limit(1);
  return found ? (found as ArenaRun) : null;
}

export async function pgStartCardGameRun(
  userId: string,
  questionIds: string[],
  seed: string,
  executor: QueryExecutor = getPgDb(),
): Promise<ArenaRun> {
  const [created] = await executor
    .insert(cardGameRunsTable)
    .values({ userId, questionIds, seed, status: 'open', startedAt: new Date() })
    .returning();
  return created as ArenaRun;
}

/** Gabaritos ficam só no servidor, buscados pelos id gravados na run. */
export async function pgGetCardGameRun(
  runId: string,
  userId: string,
  executor: Selector = getPgDb(),
) {
  const [row] = await ownedRun(executor, runId, userId);
  if (!row) return null;
  const run = row as ArenaRun;
  if (run.questionIds.length === 0) return { run, secrets: [] };
  const secrets = await executor
    .select({
      id: questionsTable.id,
      correctOption: questionsTable.correctOption,
      options: questionsTable.optionsJson,
    })
    .from(questionsTable)
    .where(inArray(questionsTable.id, run.questionIds));
  return {
    run,
    secrets: secrets.map((secret) => ({
      questionId: secret.id,
      correctOption: secret.correctOption,
      optionKeys: secret.options.map((option) => option.key),
    })),
  };
}

export async function pgExpireCardGameRun(
  runId: string,
  userId: string,
  executor: QueryExecutor = getPgDb(),
): Promise<void> {
  await executor
    .update(cardGameRunsTable)
    .set({ status: 'expired' })
    .where(and(ownRun(runId, userId), eq(cardGameRunsTable.status, 'open')));
}

/** Dia UTC do servidor: soma só XP concedido pela Arena. */
export async function pgSumXpAwardedToday(
  userId: string,
  start: Date,
  end: Date,
  executor: Selector = getPgDb(),
): Promise<number> {
  const [row] = await executor
    .select({ total: sql<number>`coalesce(sum(${cardGameRunsTable.xpAwarded}), 0)::int` })
    .from(cardGameRunsTable)
    .where(
      and(
        eq(cardGameRunsTable.userId, userId),
        eq(cardGameRunsTable.status, 'finished'),
        gte(cardGameRunsTable.finishedAt, start),
        lt(cardGameRunsTable.finishedAt, end),
      ),
    );
  return Number(row?.total ?? 0);
}

/** Replay devolve o resultado gravado e o teto restante da transação, sem XP. */
export async function pgReplayCardGameRun(
  runId: string,
  userId: string,
  executor: Db = getPgDb(),
): Promise<CardGameRunResult | null> {
  return executor.transaction(async (tx) => {
    const { remaining } = await dailyState(tx, userId);
    const [original] = await ownedRun(tx, runId, userId);
    return original
      ? { ...toResult(original as ArenaRun, true), xpRemainingToday: remaining }
      : null;
  });
}

/** UPDATE ... RETURNING garante uso único; teto e XP são decididos na transação. */
export async function pgFinishCardGameRun(
  runId: string,
  userId: string,
  input: ArenaFinishInput,
  executor: Db = getPgDb(),
): Promise<CardGameRunResult | null> {
  return executor.transaction(async (tx) => {
    const { awardedToday } = await dailyState(tx, userId);
    const { granted, remaining } = applyDailyCeiling(input.scoring.xpAwarded, awardedToday);
    const [claimed] = await tx
      .update(cardGameRunsTable)
      .set({
        status: 'finished',
        answers: input.answers,
        correctCount: input.scoring.correctCount,
        maxCombo: input.scoring.maxCombo,
        score: input.scoring.score,
        xpAwarded: granted,
        finishedAt: new Date(),
      })
      .where(and(ownRun(runId, userId), eq(cardGameRunsTable.status, 'open')))
      .returning();
    if (!claimed) {
      const [original] = await ownedRun(tx, runId, userId);
      return original
        ? { ...toResult(original as ArenaRun, true), xpRemainingToday: remaining }
        : null;
    }
    if (granted > 0) await addXpAndCheckStreak(userId, granted, tx);
    // Evento no-op: nenhuma medalha ativa usa `card_game_score` nesta entrega.
    const event = {
      kind: 'card_game_score',
      score: input.scoring.score,
    } as unknown as AchievementEvent;
    await evaluateAchievements(userId, event, tx);
    return { ...toResult(claimed as ArenaRun, false), xpRemainingToday: remaining };
  });
}
