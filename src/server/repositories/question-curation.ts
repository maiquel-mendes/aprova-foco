import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import {
  questionBatchesTable,
  questionDuplicatesTable,
  questionRawItemsTable,
  questionReviewsTable,
  questionRevisionsTable,
  questionSourcesTable,
  questionsTable,
  usersTable,
} from '../db/schema.ts';
import {
  assertIndependentReviewer,
  canonicalQuestionKey,
  type QuestionStatus,
} from '../questions/curation.ts';

const clamp = (value: unknown, fallback: string, min: number, max: number) => {
  const text = String(value ?? '').trim();
  return (text.length >= min ? text : fallback).slice(0, max);
};

/** Hash de origem: o mesmo arquivo reenviado não gera novo lote. */
export function sourceFileHash(input: {
  fileName: string;
  title: string;
  board: string;
  career: string;
  year: number;
}): string {
  return createHash('sha256')
    .update([input.fileName, input.title, input.board, input.career, String(input.year)].join('|'))
    .digest('hex');
}

/**
 * Cria (ou reaproveita) a origem e o lote idempotente de uma importação.
 * Nunca grava segredos: apenas hash e metadados editoriais.
 */
export async function pgEnsureQuestionBatch(input: {
  sourceType: 'pdf' | 'scrape' | 'manual';
  fileHash: string;
  fileName: string;
  title: string;
  board: string;
  career: string;
  year: number;
  origin: string;
  sourceKind: string;
  requestedCount: number;
  createdBy: string;
}): Promise<{ id: string; reused: boolean }> {
  const db = getPgDb();
  const fileHash = input.fileHash.slice(0, 128);
  const [existingSource] = await db
    .select({ id: questionSourcesTable.id })
    .from(questionSourcesTable)
    .where(
      and(
        eq(questionSourcesTable.sourceType, input.sourceType),
        eq(questionSourcesTable.fileHash, fileHash),
      ),
    )
    .limit(1);

  let sourceId = existingSource?.id;
  if (!sourceId) {
    await db
      .insert(questionSourcesTable)
      .values({
        sourceType: input.sourceType,
        fileHash,
        fileName: clamp(input.fileName, 'origem', 2, 200),
        title: clamp(input.title, 'Importação', 2, 200),
        board: clamp(input.board, 'Todas', 2, 60),
        career: clamp(input.career, 'Todas', 2, 80),
        year: input.year,
        uploadedBy: input.createdBy,
      })
      // O índice é parcial (`WHERE file_hash IS NOT NULL`): sem o predicado,
      // o Postgres não infere o índice no ON CONFLICT e a inserção falha.
      .onConflictDoNothing({
        target: [questionSourcesTable.sourceType, questionSourcesTable.fileHash],
        where: sql`${questionSourcesTable.fileHash} is not null`,
      });

    // Uma requisição concorrente pode ter criado a origem no intervalo.
    const [confirmed] = await db
      .select({ id: questionSourcesTable.id })
      .from(questionSourcesTable)
      .where(
        and(
          eq(questionSourcesTable.sourceType, input.sourceType),
          eq(questionSourcesTable.fileHash, fileHash),
        ),
      )
      .limit(1);
    sourceId = confirmed?.id;
  }

  const idempotencyKey = `${input.createdBy}:${input.sourceType}:${fileHash}:${input.requestedCount}`;
  const [existingBatch] = await db
    .select({ id: questionBatchesTable.id, importedCount: questionBatchesTable.importedCount })
    .from(questionBatchesTable)
    .where(eq(questionBatchesTable.idempotencyKey, idempotencyKey))
    .limit(1);

  if (existingBatch && existingBatch.importedCount > 0) {
    return { id: existingBatch.id, reused: true };
  }

  if (existingBatch) {
    return { id: existingBatch.id, reused: false };
  }

  const [batch] = await db
    .insert(questionBatchesTable)
    .values({
      sourceId,
      idempotencyKey,
      origin: input.origin,
      sourceKind: input.sourceKind,
      status: 'draft',
      requestedCount: input.requestedCount,
      createdBy: input.createdBy,
    })
    .onConflictDoNothing({ target: [questionBatchesTable.idempotencyKey] })
    .returning({ id: questionBatchesTable.id });

  if (batch) return { id: batch.id, reused: false };
  const [found] = await db
    .select({ id: questionBatchesTable.id })
    .from(questionBatchesTable)
    .where(eq(questionBatchesTable.idempotencyKey, idempotencyKey))
    .limit(1);
  return { id: found.id, reused: true };
}

/** Marca o lote como concluído com contadores atualizados. */
export async function pgFinishQuestionBatch(
  batchId: string,
  counters: { imported: number; rejected: number },
): Promise<void> {
  const db = getPgDb();
  await db
    .update(questionBatchesTable)
    .set({
      status: 'in_review',
      importedCount: counters.imported,
      rejectedCount: counters.rejected,
      updatedAt: new Date(),
    })
    .where(eq(questionBatchesTable.id, batchId));
}

/** Payload bruto preservado para auditoria e reprocessamento do lote. */
export async function pgSaveRawItems(
  batchId: string,
  items: { sourceNumber?: string; statement: string; payload: unknown; questionId?: string }[],
): Promise<void> {
  if (items.length === 0) return;
  const db = getPgDb();
  await db
    .insert(questionRawItemsTable)
    .values(
      items.map((item) => ({
        batchId,
        sourceNumber: item.sourceNumber ? Number(item.sourceNumber) || null : null,
        fingerprint: canonicalQuestionKey(item.statement, []).slice(0, 64),
        payload: item.payload as object,
        questionId: item.questionId,
        status: item.questionId ? 'normalized' : 'rejected',
      })),
    )
    .onConflictDoNothing();
}

export interface ReviewQueueItem {
  id: string;
  code: string;
  statement: string;
  status: string;
  origin: string;
  sourceKind: string;
  answerOrigin: string | null;
  answerConfidence: number | null;
  aiSuggestion: string | null;
  correctOption: string;
  optionsJson: { key: string; text: string }[];
  warnings: string[];
  createdByUserId: string | null;
  batchCreatedBy: string | null;
  createdAt: string;
}

/** Fila de curadoria: apenas itens que ainda não foram publicados. */
export async function pgListReviewQueue(limitCount = 50): Promise<ReviewQueueItem[]> {
  const db = getPgDb();
  const limit = Math.max(1, Math.min(200, Math.round(Number(limitCount) || 50)));
  const rows = await db
    .select({
      question: questionsTable,
      batchCreatedBy: questionBatchesTable.createdBy,
    })
    .from(questionsTable)
    .leftJoin(questionBatchesTable, eq(questionsTable.batchId, questionBatchesTable.id))
    .where(inArray(questionsTable.status, ['draft', 'needs_key', 'in_review'] as QuestionStatus[]))
    .orderBy(desc(questionsTable.createdAt))
    .limit(limit);

  return rows.map(({ question, batchCreatedBy }) => ({
    id: question.id,
    code: question.code,
    statement: question.statement,
    status: question.status,
    origin: question.origin,
    sourceKind: question.sourceKind,
    answerOrigin: question.answerOrigin,
    answerConfidence: question.answerConfidence,
    aiSuggestion: question.aiSuggestion,
    correctOption: question.correctOption,
    optionsJson: Array.isArray(question.optionsJson) ? question.optionsJson : [],
    warnings: Array.isArray(question.warnings) ? question.warnings : [],
    createdByUserId: question.createdByUserId,
    batchCreatedBy,
    createdAt: question.createdAt.toISOString(),
  }));
}

/** Gate único de revisão independente, reutilizado por decisões e edições. */
export async function assertCanReview(
  db: Pick<ReturnType<typeof getPgDb>, 'select'>,
  questionId: string,
  reviewerId: string,
) {
  const [row] = await db
    .select({
      createdBy: questionsTable.createdByUserId,
      batchCreatedBy: questionBatchesTable.createdBy,
      answerOrigin: questionsTable.answerOrigin,
      answerApprovedBy: questionsTable.answerApprovedBy,
      version: questionsTable.version,
      status: questionsTable.status,
      correctOption: questionsTable.correctOption,
      optionsJson: questionsTable.optionsJson,
      statement: questionsTable.statement,
    })
    .from(questionsTable)
    .leftJoin(questionBatchesTable, eq(questionsTable.batchId, questionBatchesTable.id))
    .where(eq(questionsTable.id, questionId))
    .limit(1);
  if (!row) throw new Error('Questão não encontrada.');
  assertIndependentReviewer({
    reviewerId,
    createdBy: row.createdBy,
    batchCreatedBy: row.batchCreatedBy,
  });
  return row;
}

type DecisionDb = Pick<ReturnType<typeof getPgDb>, 'insert' | 'update'>;

async function recordDecision(
  db: DecisionDb,
  questionId: string,
  reviewerId: string,
  decision: string,
  note: string | undefined,
  version: number,
) {
  // Auditoria antes da mutação: nunca ficamos com uma decisão sem trilha.
  await db.insert(questionReviewsTable).values({
    questionId,
    reviewerId,
    decision,
    note: clamp(note || '', '', 0, 400) || null,
  });
  await db.insert(questionRevisionsTable).values({
    questionId,
    editorId: reviewerId,
    version,
    snapshot: { decision },
  });
}

/**
 * Decisão otimista: a versão lida é comparada no UPDATE, então duas decisões
 * concorrentes não podem gravar a mesma versão nem auditoria duplicada.
 * Auditoria e mutação acontecem na mesma transação.
 */
export async function commitDecision<T extends { status: string; version: number }>(
  db: DecisionDb,
  questionId: string,
  reviewerId: string,
  decision: string,
  note: string | undefined,
  expectedVersion: number,
  patch: Partial<typeof questionsTable.$inferInsert>,
): Promise<T> {
  const nextVersion = expectedVersion + 1;
  const [updated] = await db
    .update(questionsTable)
    .set({ ...patch, version: nextVersion, updatedAt: new Date() })
    .where(and(eq(questionsTable.id, questionId), eq(questionsTable.version, expectedVersion)))
    .returning({ status: questionsTable.status, version: questionsTable.version });
  if (!updated) {
    throw new Error('A questão foi alterada por outro revisor. Recarregue e tente novamente.');
  }
  await recordDecision(db, questionId, reviewerId, decision, note, nextVersion);
  return updated as T;
}

/** Aprova a resposta: gabarito mantém a proveniência; inferência recebe autoridade. */
export async function pgApproveQuestionAnswer(
  questionId: string,
  reviewerId: string,
  note?: string,
): Promise<{ status: string; version: number }> {
  const db = getPgDb();
  return db.transaction(async (tx) => {
    const row = await assertCanReview(tx, questionId, reviewerId);
    return commitDecision(tx, questionId, reviewerId, 'answer_approved', note, row.version, {
      ...(row.answerOrigin === 'answer_key' ? {} : { answerOrigin: 'ai_inferred' as const }),
      answerApprovedBy: reviewerId,
      answerApprovedAt: new Date(),
      status: 'approved',
    });
  });
}

/** Aprova ou rejeita o item inteiro. Revisores diferentes do autor. */
export async function pgDecideQuestionReview(
  questionId: string,
  reviewerId: string,
  decision: 'approved' | 'rejected' | 'in_review',
  note?: string,
): Promise<{ status: string; version: number }> {
  const db = getPgDb();
  return db.transaction(async (tx) => {
    const row = await assertCanReview(tx, questionId, reviewerId);
    if (decision === 'approved' && row.answerOrigin === 'ai_inferred' && !row.answerApprovedBy) {
      throw new Error('Resposta inferida precisa ser aprovada antes de publicar a questão.');
    }
    const status: QuestionStatus = decision;
    return commitDecision(tx, questionId, reviewerId, decision, note, row.version, { status });
  });
}

/** Arquivamento é lógico: histórico e tentativas permanecem intactos. */
export async function pgArchiveQuestion(
  questionId: string,
  reviewerId: string,
  reason?: string,
): Promise<void> {
  const db = getPgDb();
  await db.transaction(async (tx) => {
    const row = await assertCanReview(tx, questionId, reviewerId);
    await commitDecision(tx, questionId, reviewerId, 'archived', reason, row.version, {
      status: 'archived',
    });
  });
}

export async function pgListQuestionRevisions(questionId: string) {
  const db = getPgDb();
  const rows = await db
    .select({
      id: questionRevisionsTable.id,
      version: questionRevisionsTable.version,
      snapshot: questionRevisionsTable.snapshot,
      editorName: usersTable.displayName,
      createdAt: questionRevisionsTable.createdAt,
    })
    .from(questionRevisionsTable)
    .leftJoin(usersTable, eq(questionRevisionsTable.editorId, usersTable.id))
    .where(eq(questionRevisionsTable.questionId, questionId))
    .orderBy(desc(questionRevisionsTable.version));
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    snapshot: row.snapshot,
    editorName: row.editorName,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function pgListDuplicateCandidates(limitCount = 50) {
  const db = getPgDb();
  const limit = Math.max(1, Math.min(200, Math.round(Number(limitCount) || 50)));
  const rows = await db
    .select()
    .from(questionDuplicatesTable)
    .where(eq(questionDuplicatesTable.decision, 'pending'))
    .orderBy(desc(questionDuplicatesTable.score))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    questionId: row.questionId,
    candidateId: row.candidateId,
    score: row.score,
    decision: row.decision,
  }));
}

export async function pgDecideDuplicate(
  duplicateId: string,
  reviewerId: string,
  decision: 'merge' | 'keep_both',
): Promise<void> {
  const db = getPgDb();
  await db.transaction(async (tx) => {
    const [duplicate] = await tx
      .select()
      .from(questionDuplicatesTable)
      .where(
        and(
          eq(questionDuplicatesTable.id, duplicateId),
          eq(questionDuplicatesTable.decision, 'pending'),
        ),
      )
      .limit(1);
    if (!duplicate) throw new Error('Duplicata não encontrada ou já decidida.');

    const rows = await tx
      .select({
        id: questionsTable.id,
        createdBy: questionsTable.createdByUserId,
        batchCreatedBy: questionBatchesTable.createdBy,
        version: questionsTable.version,
      })
      .from(questionsTable)
      .leftJoin(questionBatchesTable, eq(questionsTable.batchId, questionBatchesTable.id))
      .where(inArray(questionsTable.id, [duplicate.questionId, duplicate.candidateId]));
    if (rows.length !== 2) throw new Error('Questões da duplicata não encontradas.');
    for (const row of rows) {
      assertIndependentReviewer({
        reviewerId,
        createdBy: row.createdBy,
        batchCreatedBy: row.batchCreatedBy,
      });
    }

    const decisionCode = decision === 'merge' ? 'duplicate_merge' : 'duplicate_keep_both';
    for (const row of rows) {
      await commitDecision(
        tx,
        row.id,
        reviewerId,
        decisionCode,
        duplicateId,
        row.version,
        decision === 'merge' && row.id === duplicate.candidateId ? { status: 'archived' } : {},
      );
    }

    await tx
      .update(questionDuplicatesTable)
      .set({ decision, decidedBy: reviewerId })
      .where(eq(questionDuplicatesTable.id, duplicateId));
  });
}
