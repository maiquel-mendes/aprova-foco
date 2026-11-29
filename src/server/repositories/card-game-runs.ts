/** Persistência da Arena: consultas e transação atômica do finish. */
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { CardGameAnswer, CardGameRunResult } from '../../shared/gamification/arena.ts';
import { getPgDb } from '../db/client.ts';
import { cardGameRunsTable, questionsTable } from '../db/schema.ts';
import { RUN_TTL_MINUTES } from '../gamification/card-game.ts';
import { type AchievementEvent, evaluateAchievements } from '../gamification/evaluator.ts';
import { addXpAndCheckStreak } from './postgres.ts';

type Executor = ReturnType<typeof getPgDb>;
type AnswerRecord = CardGameAnswer & { correct: boolean; multiplier: number };
export type ArenaRun = Omit<typeof cardGameRunsTable.$inferSelect, 'answers'> & {
  answers: AnswerRecord[] | null;
};
type FinishRecord = Omit<CardGameRunResult, 'xpRemainingToday'>;
export type ArenaQuestion = {
  id: string;
  code: string;
  subject: string;
  topic: string;
  difficulty: string;
  statement: string;
  options: { key: string; text: string }[];
  correctOption: string;
};

export interface ArenaFinishInput {
  answers: AnswerRecord[];
  score: number;
  correctCount: number;
  maxCombo: number;
  xpAwarded: number;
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

/** Pool aprovado, deduplicado por chave canônica (ou id), com gabarito válido. */
export async function pgListArenaPool(
  _userId: string,
  executor: Executor = getPgDb(),
): Promise<ArenaQuestion[]> {
  const rows = await executor
    .select({
      id: questionsTable.id,
      code: questionsTable.code,
      subject: questionsTable.subject,
      topic: questionsTable.topic,
      difficulty: questionsTable.difficulty,
      statement: questionsTable.statement,
      options: questionsTable.optionsJson,
      correctOption: questionsTable.correctOption,
      canonicalKey: questionsTable.canonicalKey,
    })
    .from(questionsTable)
    .where(eq(questionsTable.status, 'approved'));
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = row.canonicalKey ?? row.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return row.options.length >= 2 && row.options.some((opt) => opt.key === row.correctOption);
  }) as ArenaQuestion[];
}

/** Reaproveita a run aberta na janela e expira as antigas antes de criar outra. */
export async function pgStartCardGameRun(
  userId: string,
  questionIds: string[],
  seed: string,
  reuse = true,
  executor: Executor = getPgDb(),
): Promise<ArenaRun> {
  const owner = eq(cardGameRunsTable.userId, userId);
  const open = eq(cardGameRunsTable.status, 'open');
  await executor
    .update(cardGameRunsTable)
    .set({ status: 'expired' })
    .where(and(owner, open, lt(cardGameRunsTable.startedAt, cutoff())));
  if (reuse) {
    const [found] = await executor
      .select()
      .from(cardGameRunsTable)
      .where(and(owner, open, gte(cardGameRunsTable.startedAt, cutoff())))
      .orderBy(desc(cardGameRunsTable.startedAt))
      .limit(1);
    if (found) return found as ArenaRun;
  }
  const [created] = await executor
    .insert(cardGameRunsTable)
    .values({ userId, questionIds, seed, status: 'open', startedAt: new Date() })
    .returning();
  return created as ArenaRun;
}

/** Gabaritos ficam só no servidor, buscados pelo id gravado na run. */
export async function pgGetCardGameRun(
  runId: string,
  userId: string,
  executor: Executor = getPgDb(),
) {
  const [row] = await executor
    .select()
    .from(cardGameRunsTable)
    .where(and(eq(cardGameRunsTable.id, runId), eq(cardGameRunsTable.userId, userId)))
    .limit(1);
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
  executor: Executor = getPgDb(),
): Promise<void> {
  await executor
    .update(cardGameRunsTable)
    .set({ status: 'expired' })
    .where(
      and(
        eq(cardGameRunsTable.id, runId),
        eq(cardGameRunsTable.userId, userId),
        eq(cardGameRunsTable.status, 'open'),
      ),
    );
}

/** Dia UTC do servidor: soma só XP concedido pela Arena. */
export async function pgSumXpAwardedToday(
  userId: string,
  start: Date,
  end: Date,
  executor: Executor = getPgDb(),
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

/** UPDATE ... RETURNING garante uso único; replay devolve o resultado gravado. */
export async function pgFinishCardGameRun(
  runId: string,
  userId: string,
  input: ArenaFinishInput,
  executor: Executor = getPgDb(),
): Promise<FinishRecord | null> {
  return executor.transaction(async (tx) => {
    const owner = and(eq(cardGameRunsTable.id, runId), eq(cardGameRunsTable.userId, userId));
    const [claimed] = await tx
      .update(cardGameRunsTable)
      .set({
        status: 'finished',
        answers: input.answers,
        correctCount: input.correctCount,
        maxCombo: input.maxCombo,
        score: input.score,
        xpAwarded: input.xpAwarded,
        finishedAt: new Date(),
      })
      .where(and(owner, eq(cardGameRunsTable.status, 'open')))
      .returning();
    if (!claimed) {
      const [original] = await tx.select().from(cardGameRunsTable).where(owner).limit(1);
      return original ? toResult(original as ArenaRun, true) : null;
    }
    if (input.xpAwarded > 0) await addXpAndCheckStreak(userId, input.xpAwarded, tx);
    // Evento no-op: nenhuma medalha ativa usa `card_game_score` nesta entrega.
    const event = { kind: 'card_game_score', score: input.score } as unknown as AchievementEvent;
    await evaluateAchievements(userId, event, tx);
    return toResult(claimed as ArenaRun, false);
  });
}
