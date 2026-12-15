import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const EDITOR_ID = '22222222-2222-4222-8222-222222222222';

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  db: null as any,
}));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado nestes testes');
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

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { createAppServer } = await import('../../src/server/app.ts');

const headers = {
  origin: APP_URL,
  cookie: 'better-auth.session_token=test-only',
};

async function setSession(userId: string | null) {
  state.sessionUserId = userId;
}

async function seedUsers() {
  await testDb.db.insert(schema.usersTable).values([
    { id: STUDENT_ID, email: 'aluno@example.test', role: 'user' },
    { id: EDITOR_ID, email: 'editor@example.test', role: 'editor' },
  ]);
}

async function seedQuestion(options: {
  code: string;
  status?: string;
  statement?: string;
  createdAt: Date;
  aiSuggestion?: string;
  answerConfidence?: number;
}) {
  const [question] = await testDb.db
    .insert(schema.questionsTable)
    .values({
      code: options.code,
      board: 'FGV',
      career: 'Tribunais',
      subject: 'Direito Constitucional',
      topic: 'Direitos fundamentais',
      organ: 'TJ-MA',
      year: 2025,
      difficulty: 'Média',
      statement: options.statement ?? 'Questão aprovada sobre direitos fundamentais.',
      optionsJson: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário editorial com direitos e garantias.',
      status: options.status ?? 'approved',
      answerOrigin: 'answer_key',
      aiSuggestion: options.aiSuggestion ?? null,
      answerConfidence: options.answerConfidence ?? null,
      createdAt: options.createdAt,
      updatedAt: options.createdAt,
    })
    .returning();
  return question!;
}

describe('E2E — páginas de questões (rota → repositório → banco)', () => {
  let bundle: Awaited<ReturnType<typeof createAppServer>>;
  let baseUrl: string;

  beforeEach(async () => {
    await testDb.reset();
    await seedUsers();
    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(bundle.server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    if (bundle.wss) await new Promise<void>((resolve) => bundle.wss!.close(() => resolve()));
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('lista apenas questões aprovadas e esconde metadados internos do aluno', async () => {
    await seedQuestion({ code: 'Q-OK', createdAt: new Date('2026-01-02T12:00:00Z') });
    await seedQuestion({
      code: 'Q-DRAFT',
      status: 'in_review',
      createdAt: new Date('2026-01-03T12:00:00Z'),
    });
    await setSession(STUDENT_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions?limit=40`, { headers });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.total).toBe(1);
    expect(payload.questions).toHaveLength(1);
    expect(payload.questions[0].code).toBe('Q-OK');
    expect(payload.questions[0].sourceLabel).toBe('Prova oficial · gabarito');
    expect(payload.questions[0]).not.toHaveProperty('answerConfidence');
    expect(payload.questions[0]).not.toHaveProperty('answerApprovedBy');
    expect(payload.questions[0]).not.toHaveProperty('aiSuggestion');
  });

  it('pagina por cursor sem repetir nem pular questões', async () => {
    for (let index = 1; index <= 5; index += 1) {
      await seedQuestion({
        code: `Q-${index}`,
        createdAt: new Date(`2026-02-0${index}T12:00:00.123456Z`),
      });
    }
    await setSession(STUDENT_ID);

    const collected: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query = new URLSearchParams({ limit: '2', includeTotal: '0' });
      if (cursor) query.set('cursor', cursor);
      const response = await fetch(`${baseUrl}/api/v1/questions?${query}`, { headers });
      expect(response.status).toBe(200);
      const payload = await response.json();
      expect(payload.total).toBe(0);
      collected.push(...payload.questions.map((question: { code: string }) => question.code));
      cursor = payload.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);

    expect(collected).toEqual(['Q-5', 'Q-4', 'Q-3', 'Q-2', 'Q-1']);
    expect(new Set(collected).size).toBe(5);
  });

  it('busca sem acentos pela coluna gerada search_vector', async () => {
    await seedQuestion({
      code: 'Q-ACENTO',
      statement: 'Questão sobre direitos constitucionais fundamentais.',
      createdAt: new Date('2026-03-01T12:00:00Z'),
    });
    await setSession(STUDENT_ID);

    const response = await fetch(`${baseUrl}/api/v1/questions?search=direitos+constitucionais`, {
      headers,
    });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.questions.map((question: { code: string }) => question.code)).toEqual([
      'Q-ACENTO',
    ]);
  });

  it('serve a fila editorial para editores e a nega a alunos', async () => {
    await seedQuestion({
      code: 'Q-REVIEW',
      status: 'in_review',
      createdAt: new Date('2026-04-01T12:00:00Z'),
    });

    await setSession(null);
    const anonymous = await fetch(`${baseUrl}/api/v1/questions/review-queue`, { headers });
    expect(anonymous.status).toBe(401);

    await setSession(STUDENT_ID);
    const denied = await fetch(`${baseUrl}/api/v1/questions/review-queue`, { headers });
    expect(denied.status).toBe(403);

    await setSession(EDITOR_ID);
    const allowed = await fetch(`${baseUrl}/api/v1/questions/review-queue`, { headers });
    expect(allowed.status).toBe(200);
    const payload = await allowed.json();
    expect(payload.items.map((item: { code: string }) => item.code)).toContain('Q-REVIEW');
    const reviewItem = payload.items.find((item: { code: string }) => item.code === 'Q-REVIEW');
    expect(reviewItem.optionsJson).toEqual([
      { key: 'A', text: 'Correta' },
      { key: 'B', text: 'Incorreta' },
    ]);
  });

  it('responder → reset → responder sem XP pela rota HTTP (ADR-0012)', async () => {
    const question = await seedQuestion({
      code: 'Q-TREINO',
      createdAt: new Date('2026-05-01T12:00:00Z'),
    });
    await setSession(STUDENT_ID);
    const attemptHeaders = { ...headers, 'content-type': 'application/json' };

    const first = await fetch(`${baseUrl}/api/v1/questions/${question.id}/attempt`, {
      method: 'POST',
      headers: attemptHeaders,
      body: JSON.stringify({ selectedOption: 'B', timeSpentSec: 20, isBookmarked: true }),
    });
    expect(first.status).toBe(200);
    const firstPayload = await first.json();
    expect(firstPayload.scored).toBe(true);
    expect(firstPayload.xpEarned).toBe(10);
    expect(firstPayload.user.xp).toBe(10);

    const wrongList = await fetch(`${baseUrl}/api/v1/questions?status=wrong`, { headers });
    expect((await wrongList.json()).questions.map((item: any) => item.code)).toContain('Q-TREINO');

    const reset = await fetch(`${baseUrl}/api/v1/questions/${question.id}/reset-answer`, {
      method: 'POST',
      headers,
    });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ ok: true });

    const unansweredList = await fetch(`${baseUrl}/api/v1/questions?status=unanswered`, {
      headers,
    });
    expect((await unansweredList.json()).questions.map((item: any) => item.code)).toContain(
      'Q-TREINO',
    );

    const detail = await fetch(`${baseUrl}/api/v1/questions/${question.id}`, { headers });
    const detailPayload = await detail.json();
    expect(detailPayload.question.userAttempt).toBeNull();
    expect(detailPayload.question.isBookmarked).toBe(true);

    const second = await fetch(`${baseUrl}/api/v1/questions/${question.id}/attempt`, {
      method: 'POST',
      headers: attemptHeaders,
      body: JSON.stringify({ selectedOption: 'A', timeSpentSec: 15 }),
    });
    expect(second.status).toBe(200);
    const secondPayload = await second.json();
    expect(secondPayload.scored).toBe(false);
    expect(secondPayload.xpEarned).toBe(0);
    expect(secondPayload.user.xp).toBe(10);

    const attempts = await testDb.db.select().from(schema.questionAttemptsTable);
    expect(attempts).toHaveLength(2);
    expect(attempts.map((attempt) => attempt.isCurrent)).toEqual([false, true]);
    expect(attempts.map((attempt) => attempt.xpEarned)).toEqual([10, 0]);
    expect(attempts.map((attempt) => attempt.isPractice)).toEqual([false, true]);
  });
});
