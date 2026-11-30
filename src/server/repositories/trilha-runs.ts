/** Persistência da Trilha: estado do tabuleiro, gabaritos só no servidor e finish atômico. */
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import type { TrilhaFinishResult } from '../../shared/games/trilha.ts';
import { getPgDb } from '../db/client.ts';
import { questionsTable, trilhaRunsTable } from '../db/schema.ts';
import { applyDailyCeiling, RUN_TTL_MINUTES } from '../gamification/economy.ts';
import { type AchievementEvent, evaluateAchievements } from '../gamification/evaluator.ts';
import { finishResult, scoreTrilha } from '../gamification/trilha.ts';
import { dailyGameState } from './game-xp.ts';
import { addXpAndCheckStreak } from './postgres.ts';

type Db = ReturnType<typeof getPgDb>;
type Exec = Pick<Db, 'select' | 'insert' | 'update' | 'execute'>;
export type TrilhaRun = typeof trilhaRunsTable.$inferSelect;

export interface TrilhaSecrets {
  questionId: string;
  correctOption: string;
  optionKeys: string[];
}

/** Estado gravado a cada resposta: derivado do schema, sem duplicar tipos. */
export type TrilhaState = Pick<
  TrilhaRun,
  | 'position'
  | 'pendingBonus'
  | 'completed'
  | 'questionIds'
  | 'bonusQuestionIds'
  | 'answers'
  | 'score'
  | 'correctCount'
  | 'wrongCount'
  | 'maxCombo'
>;

const cutoff = (): Date => new Date(Date.now() - RUN_TTL_MINUTES * 60_000);

function owned(runId: string, userId: string) {
  return and(eq(trilhaRunsTable.id, runId), eq(trilhaRunsTable.userId, userId));
}

/** Reaproveita a run aberta na janela e expira as antigas antes de criar outra. */
export async function pgFindOpenTrilhaRun(
  userId: string,
  executor: Exec = getPgDb(),
): Promise<TrilhaRun | null> {
  const owner = eq(trilhaRunsTable.userId, userId);
  await executor
    .update(trilhaRunsTable)
    .set({ status: 'expired' })
    .where(and(owner, eq(trilhaRunsTable.status, 'open'), lt(trilhaRunsTable.startedAt, cutoff())));
  const [run] = await executor
    .select()
    .from(trilhaRunsTable)
    .where(and(owner, eq(trilhaRunsTable.status, 'open'), gte(trilhaRunsTable.startedAt, cutoff())))
    .orderBy(desc(trilhaRunsTable.startedAt))
    .limit(1);
  return run ?? null;
}

/** Uma questão da casa 1: o tabuleiro inteiro nunca é sorteado de uma vez. */
export async function pgStartTrilhaRun(
  userId: string,
  seed: string,
  subject: string | null,
  tiles: TrilhaRun['tiles'],
  questionId: string,
  executor: Exec = getPgDb(),
): Promise<TrilhaRun> {
  const [run] = await executor
    .insert(trilhaRunsTable)
    .values({
      userId,
      seed,
      subject,
      tiles,
      questionIds: [questionId],
      bonusQuestionIds: [],
      answers: [],
      status: 'open',
      startedAt: new Date(),
    })
    .returning();
  return run as TrilhaRun;
}

/** Gabaritos ficam só no servidor, lidos pelos ids gravados no run. */
export async function pgGetTrilhaRun(
  runId: string,
  userId: string,
  executor: Pick<Db, 'select'> = getPgDb(),
): Promise<{ run: TrilhaRun; secrets: TrilhaSecrets[] } | null> {
  const [row] = await executor.select().from(trilhaRunsTable).where(owned(runId, userId)).limit(1);
  if (!row) return null;
  const run = row as TrilhaRun;
  const ids = [...run.questionIds, ...run.bonusQuestionIds];
  const secrets = ids.length
    ? (await executor.select().from(questionsTable).where(inArray(questionsTable.id, ids))).map(
        (secret) => ({
          questionId: secret.id,
          correctOption: secret.correctOption,
          optionKeys: secret.optionsJson.map((option) => option.key),
        }),
      )
    : [];
  return { run, secrets };
}

/** Um único UPDATE de estado por resposta, sob posse e status aberto. */
export async function pgAdvanceTrilhaRun(
  runId: string,
  userId: string,
  state: TrilhaState,
  executor: Exec = getPgDb(),
): Promise<TrilhaRun | null> {
  const [run] = await executor
    .update(trilhaRunsTable)
    .set(state)
    .where(and(owned(runId, userId), eq(trilhaRunsTable.status, 'open')))
    .returning();
  return run ?? null;
}

export async function pgExpireTrilhaRun(
  runId: string,
  userId: string,
  executor: Exec = getPgDb(),
): Promise<void> {
  await executor
    .update(trilhaRunsTable)
    .set({ status: 'expired' })
    .where(and(owned(runId, userId), eq(trilhaRunsTable.status, 'open')));
}

/** UPDATE ... RETURNING garante uso único; teto e XP são decididos na transação. */
export async function pgFinishTrilhaRun(
  runId: string,
  userId: string,
  executor: Db = getPgDb(),
): Promise<TrilhaFinishResult | null> {
  return executor.transaction(async (tx) => {
    const { awardedToday } = await dailyGameState(tx, userId);
    const [row] = await tx.select().from(trilhaRunsTable).where(owned(runId, userId)).limit(1);
    if (!row) return null;
    const run = row as TrilhaRun;
    if (run.status !== 'open') {
      return finishResult(run, true, applyDailyCeiling(0, awardedToday).remaining);
    }
    const scoring = scoreTrilha(run.answers);
    const { granted, remaining } = applyDailyCeiling(scoring.xpAwarded, awardedToday);
    const [claimed] = await tx
      .update(trilhaRunsTable)
      .set({
        status: 'finished',
        score: scoring.score,
        correctCount: scoring.correctCount,
        wrongCount: run.answers.filter((answer) => !answer.correct).length,
        maxCombo: scoring.maxCombo,
        xpAwarded: granted,
        finishedAt: new Date(),
      })
      .where(and(owned(runId, userId), eq(trilhaRunsTable.status, 'open')))
      .returning();
    if (!claimed) {
      const [original] = await tx.select().from(trilhaRunsTable).where(owned(runId, userId));
      return original
        ? finishResult(original as TrilhaRun, true, applyDailyCeiling(0, awardedToday).remaining)
        : null;
    }
    if (granted > 0) await addXpAndCheckStreak(userId, granted, tx);
    // Evento no-op reaproveitado: nenhuma medalha ativa usa `card_game_score`.
    const event = { kind: 'card_game_score', score: scoring.score } as unknown as AchievementEvent;
    await evaluateAchievements(userId, event, tx);
    return finishResult(claimed as TrilhaRun, false, remaining);
  });
}
