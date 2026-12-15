import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const AUTHOR_ID = '11111111-1111-4111-8111-111111111111';
const REVIEWER_ID = '22222222-2222-4222-8222-222222222222';

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  db: null as any,
  deleteQuestion: null as ((id: string, uid?: string) => Promise<void>) | null,
  updateQuestion: null as ((id: string, data: any, uid?: string) => Promise<unknown>) | null,
}));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
}));

vi.mock('../../src/server/auth/index.ts', () => ({
  auth: {
    api: {
      getSession: async () => (state.sessionUserId ? { user: { id: state.sessionUserId } } : null),
    },
    handler: async () => new Response('{}', { status: 200 }),
  },
  isGoogleSignInEnabled: false,
}));

vi.mock('../../src/server/repositories/PostgresRepository.ts', () => ({
  getPostgresServerRepositories: () => ({
    questions: {
      delete: (id: string, context?: { uid?: string }) => state.deleteQuestion!(id, context?.uid),
      update: (id: string, data: any, context?: { uid?: string }) =>
        state.updateQuestion!(id, data, context?.uid),
    },
  }),
}));

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { createAppServer } = await import('../../src/server/app.ts');
const { pgDeleteQuestion, pgUpdateQuestion } = await import(
  '../../src/server/repositories/postgres.ts'
);
state.deleteQuestion = pgDeleteQuestion;
state.updateQuestion = pgUpdateQuestion;

const headers = {
  origin: APP_URL,
  cookie: 'better-auth.session_token=test-only',
  'content-type': 'application/json',
};

async function setSession(userId: string | null, role: 'admin' | 'editor' | 'user' = 'editor') {
  state.sessionUserId = userId;
  if (userId) {
    await testDb.db.update(schema.usersTable).set({ role }).where(eq(schema.usersTable.id, userId));
  }
}

async function seedQuestion(createdByUserId: string) {
  const [question] = await testDb.db
    .insert(schema.questionsTable)
    .values({
      code: `Q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      board: 'FGV',
      career: 'Direito',
      subject: 'Direito Constitucional',
      topic: 'Direitos fundamentais',
      organ: 'FGV',
      year: 2025,
      difficulty: 'Média',
      statement: 'Questão de teste sobre direitos fundamentais.',
      optionsJson: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário de teste.',
      sourceType: 'pdf_import',
      status: 'in_review',
      answerOrigin: 'ai_inferred',
      createdByUserId,
    })
    .returning();
  return question!;
}

describe('rotas de curadoria de questões', () => {
  let bundle: Awaited<ReturnType<typeof createAppServer>>;
  let baseUrl: string;

  beforeEach(async () => {
    await testDb.reset();
    await testDb.db.insert(schema.usersTable).values([
      { id: AUTHOR_ID, email: 'autor@example.test', role: 'editor' },
      { id: REVIEWER_ID, email: 'curador@example.test', role: 'editor' },
    ]);
    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(bundle.server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await testDb.close();
  });

  const closeServer = async () => {
    bundle.wss?.close();
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  };

  it('exige papel editorial e sessão', async () => {
    const question = await seedQuestion(AUTHOR_ID);

    await setSession(null);
    const anonymous = await fetch(`${baseUrl}/api/v1/questions/review-queue`, { headers });
    expect(anonymous.status).toBe(401);

    await setSession(REVIEWER_ID, 'user');
    const denied = await fetch(`${baseUrl}/api/v1/questions/review-queue`, { headers });
    expect(denied.status).toBe(403);

    await setSession(REVIEWER_ID);
    const queue = await fetch(`${baseUrl}/api/v1/questions/review-queue`, { headers });
    expect(queue.status).toBe(200);
    const payload = (await queue.json()) as { items: { id: string }[] };
    expect(payload.items.some((item) => item.id === question.id)).toBe(true);

    await closeServer();
  });

  it('permite que o autor aprove a própria resposta e registre auditoria', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await setSession(AUTHOR_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}/approve-answer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe('approved');

    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows[0]?.answerApprovedBy).toBe(AUTHOR_ID);
    const revisions = await testDb.db.select().from(schema.questionRevisionsTable);
    expect(revisions[0]?.editorId).toBe(AUTHOR_ID);

    await closeServer();
  });

  it('aprova resposta com revisor autenticado e grava auditoria', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await setSession(REVIEWER_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}/approve-answer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ note: 'Gabarito conferido.' }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; version: number };
    expect(body.status).toBe('approved');
    expect(body.version).toBe(2);

    const revisions = await testDb.db.select().from(schema.questionRevisionsTable);
    expect(revisions).toHaveLength(1);
    expect(revisions[0]?.editorId).toBe(REVIEWER_ID);
    const reviews = await testDb.db.select().from(schema.questionReviewsTable);
    expect(reviews[0]?.decision).toBe('answer_approved');

    await closeServer();
  });

  it('impede publicar resposta inferida sem aprovação prévia', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await setSession(REVIEWER_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}/review`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toMatch(/aprovada antes/);

    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows[0]?.status).toBe('in_review');

    await closeServer();
  });

  it('preserva a proveniência do gabarito ao aprovar resposta', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await testDb.db
      .update(schema.questionsTable)
      .set({ answerOrigin: 'answer_key' })
      .where(eq(schema.questionsTable.id, question.id));
    await setSession(REVIEWER_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}/approve-answer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(200);

    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows[0]?.answerOrigin).toBe('answer_key');
    expect(rows[0]?.answerApprovedBy).toBe(REVIEWER_ID);

    await closeServer();
  });

  it('permite que o autor arquive a própria questão via DELETE', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await setSession(AUTHOR_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}`, {
      method: 'DELETE',
      headers,
    });
    expect(response.status).toBe(200);

    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows[0]?.status).toBe('archived');
    const reviews = await testDb.db.select().from(schema.questionReviewsTable);
    expect(reviews[0]?.decision).toBe('archived');

    await closeServer();
  });

  it('permite que o autor do lote revise questão criada por outro usuário', async () => {
    const question = await seedQuestion(REVIEWER_ID);
    await testDb.db
      .update(schema.questionsTable)
      .set({ answerOrigin: 'answer_key', status: 'in_review' })
      .where(eq(schema.questionsTable.id, question.id));
    const [batch] = await testDb.db
      .insert(schema.questionBatchesTable)
      .values({
        idempotencyKey: `batch-${question.id}`,
        origin: 'official_exam',
        sourceKind: 'concurso',
        requestedCount: 1,
        importedCount: 1,
        createdBy: AUTHOR_ID,
      })
      .returning();
    expect(batch).toBeDefined();
    await testDb.db
      .update(schema.questionsTable)
      .set({ batchId: batch!.id })
      .where(eq(schema.questionsTable.id, question.id));
    await setSession(AUTHOR_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}/review`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string };
    expect(body.status).toBe('approved');

    await closeServer();
  });

  const editPayload = (correctOption: string) => ({
    board: 'FGV',
    career: 'Direito',
    subject: 'Direito Constitucional',
    topic: 'Direitos fundamentais',
    organ: 'FGV',
    year: 2025,
    difficulty: 'Média',
    questionType: 'multiple_choice',
    statement: 'Questão de teste sobre direitos fundamentais.',
    optionsJson: [
      { key: 'A', text: 'Correta' },
      { key: 'B', text: 'Incorreta' },
    ],
    correctOption,
    commentary: 'Comentário de teste.',
  });

  it('permite que o autor edite a própria questão', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await setSession(AUTHOR_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions/${question.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(editPayload('A')),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { question: { statement: string } };
    expect(body.question.statement).toBe(editPayload('A').statement);

    await closeServer();
  });

  it('invalida aprovação quando o gabarito é alterado', async () => {
    const question = await seedQuestion(AUTHOR_ID);
    await setSession(REVIEWER_ID);
    const approved = await fetch(`${baseUrl}/api/v1/questions/${question.id}/approve-answer`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    expect(approved.status).toBe(200);

    const edited = await fetch(`${baseUrl}/api/v1/questions/${question.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(editPayload('B')),
    });
    expect(edited.status).toBe(200);

    const [row] = await testDb.db
      .select()
      .from(schema.questionsTable)
      .where(eq(schema.questionsTable.id, question.id));
    expect(row!.status).toBe('in_review');
    expect(row!.answerApprovedBy).toBeNull();
    expect(row!.answerOrigin).toBe('ai_inferred');
    const reviews = await testDb.db.select().from(schema.questionReviewsTable);
    expect(reviews.some((review) => review.decision === 'answer_invalidated')).toBe(true);

    await closeServer();
  });
});
