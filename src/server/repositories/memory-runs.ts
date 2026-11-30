/** Persistência da Memória: estado do tabuleiro, pares e consulta do run. */
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import type { MemoryFinishResult } from '../../shared/games/memory.ts';
import { getPgDb } from '../db/client.ts';
import { memoryRunsTable, questionSourcesTable, questionsTable } from '../db/schema.ts';
import { RUN_TTL_MINUTES } from '../gamification/economy.ts';
import type { MemorySource } from '../gamification/memory.ts';

type Db = ReturnType<typeof getPgDb>;
type Exec = Pick<Db, 'select' | 'insert' | 'update' | 'execute'>;
export type MemoryRun = typeof memoryRunsTable.$inferSelect;

/** Estado gravado a cada virada: derivado do schema, sem duplicar tipos. */
export type MemoryState = Pick<
  MemoryRun,
  'answers' | 'flips' | 'matchedPairs' | 'wrongCount' | 'maxCombo' | 'score'
>;

const cutoff = (): Date => new Date(Date.now() - RUN_TTL_MINUTES * 60_000);

function owned(runId: string, userId: string) {
  return and(eq(memoryRunsTable.id, runId), eq(memoryRunsTable.userId, userId));
}

/** Reaproveita a run aberta na janela e expira as antigas antes de criar outra. */
export async function pgFindOpenMemoryRun(
  userId: string,
  executor: Exec = getPgDb(),
): Promise<MemoryRun | null> {
  const owner = eq(memoryRunsTable.userId, userId);
  await executor
    .update(memoryRunsTable)
    .set({ status: 'expired' })
    .where(and(owner, eq(memoryRunsTable.status, 'open'), lt(memoryRunsTable.startedAt, cutoff())));
  const [run] = await executor
    .select()
    .from(memoryRunsTable)
    .where(and(owner, eq(memoryRunsTable.status, 'open'), gte(memoryRunsTable.startedAt, cutoff())))
    .orderBy(desc(memoryRunsTable.startedAt))
    .limit(1);
  return run ?? null;
}

export async function pgStartMemoryRun(
  userId: string,
  seed: string,
  subject: string | null,
  cardIds: string[],
  questionIds: string[],
  executor: Exec = getPgDb(),
): Promise<MemoryRun> {
  const [run] = await executor
    .insert(memoryRunsTable)
    .values({
      userId,
      seed,
      subject,
      cardIds,
      questionIds,
      answers: [],
      status: 'open',
      startedAt: new Date(),
    })
    .returning();
  return run as MemoryRun;
}

export async function pgGetMemoryRun(
  runId: string,
  userId: string,
  executor: Pick<Db, 'select'> = getPgDb(),
): Promise<MemoryRun | null> {
  const [row] = await executor.select().from(memoryRunsTable).where(owned(runId, userId)).limit(1);
  return (row as MemoryRun | undefined) ?? null;
}

/** Um único UPDATE de estado por virada, sob posse e status aberto. */
export async function pgAdvanceMemoryRun(
  runId: string,
  userId: string,
  state: MemoryState,
  executor: Exec = getPgDb(),
): Promise<MemoryRun | null> {
  const [run] = await executor
    .update(memoryRunsTable)
    .set(state)
    .where(and(owned(runId, userId), eq(memoryRunsTable.status, 'open')))
    .returning();
  return (run as MemoryRun | undefined) ?? null;
}

export async function pgExpireMemoryRun(
  runId: string,
  userId: string,
  executor: Exec = getPgDb(),
): Promise<void> {
  await executor
    .update(memoryRunsTable)
    .set({ status: 'expired' })
    .where(and(owned(runId, userId), eq(memoryRunsTable.status, 'open')));
}

/** Projeção pura do resultado: replay devolve o gravado e o finish novo devolve o claim. */
export function memoryFinishResult(
  run: Pick<MemoryRun, 'id' | 'score' | 'matchedPairs' | 'flips' | 'xpAwarded'>,
  replayed: boolean,
  remaining: number,
): MemoryFinishResult {
  return {
    runId: run.id,
    score: run.score,
    matchedPairs: run.matchedPairs,
    flips: run.flips,
    xpAwarded: run.xpAwarded,
    xpRemainingToday: remaining,
    replayed,
  };
}

/** Uma consulta traz enunciado, gabarito, resposta e fonte — só no servidor. */
export interface MemorySecret {
  questionId: string;
  statement: string;
  answer: string;
  correctOption: string;
  subject: string;
  topic: string;
  source: MemorySource | null;
}

export interface MemoryPublicCard {
  cardId: string;
  side: 'statement' | 'answer';
  questionId: string;
  text: string;
  source: MemorySource | null;
}

function answerText(options: { key: string; text: string }[], correct: string): string {
  return options.find((option) => option.key === correct)?.text ?? '';
}

function sourceOf(row: {
  sourceTitle: string | null;
  sourceBoard: string | null;
  sourceYear: number | null;
  sourceKind: string | null;
}): MemorySource | null {
  if (!row.sourceTitle && !row.sourceBoard && !row.sourceYear) return null;
  return {
    title: row.sourceTitle,
    board: row.sourceBoard,
    year: row.sourceYear,
    sourceKind: row.sourceKind,
  };
}

/** Hidrata enunciado, resposta e fonte do registro: nada disso sai do cliente. */
export async function pgGetMemorySecrets(
  questionIds: readonly string[],
  executor: Pick<Db, 'select'> = getPgDb(),
): Promise<MemorySecret[]> {
  if (questionIds.length === 0) return [];
  const rows = await executor
    .select({
      id: questionsTable.id,
      subject: questionsTable.subject,
      topic: questionsTable.topic,
      statement: questionsTable.statement,
      options: questionsTable.optionsJson,
      correctOption: questionsTable.correctOption,
      sourceTitle: questionSourcesTable.title,
      sourceBoard: questionSourcesTable.board,
      sourceYear: questionSourcesTable.year,
      sourceKind: questionsTable.sourceKind,
    })
    .from(questionsTable)
    .leftJoin(questionSourcesTable, eq(questionsTable.batchId, questionSourcesTable.id))
    .where(inArray(questionsTable.id, [...questionIds]));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return questionIds.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    return [
      {
        questionId: row.id,
        statement: row.statement,
        answer: answerText(row.options, row.correctOption),
        correctOption: row.correctOption,
        subject: row.subject,
        topic: row.topic,
        source: sourceOf(row),
      },
    ];
  });
}

/** O par é montado só no servidor e a resposta pública não carrega o gabarito. */
export function publicCards(secrets: readonly MemorySecret[]): MemoryPublicCard[] {
  return secrets.flatMap((secret) => [
    {
      cardId: '',
      side: 'statement' as const,
      questionId: secret.questionId,
      text: secret.statement,
      source: null,
    },
    {
      cardId: '',
      side: 'answer' as const,
      questionId: secret.questionId,
      text: secret.answer,
      source: secret.source,
    },
  ]);
}

/** Um SELECT por finish: o id vem da run, nunca do corpo do cliente. */
export async function pgGetMemoryRunWithSecrets(
  runId: string,
  userId: string,
  executor: Pick<Db, 'select'> = getPgDb(),
): Promise<{ run: MemoryRun; secrets: MemorySecret[] } | null> {
  const run = await pgGetMemoryRun(runId, userId, executor);
  if (!run) return null;
  return { run, secrets: await pgGetMemorySecrets(run.questionIds, executor) };
}
