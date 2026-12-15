import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OTHER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const CONSTITUCIONAL = 'Direito Constitucional';
const PENAL = 'Direito Penal';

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
const { buildBoard, LADDERS, SNAKES } = await import('../../src/server/gamification/trilha.ts');
const { pgDrawGameQuestionIds } = await import('../../src/server/repositories/game-pool-query.ts');
const { TRILHA_MESSAGES } = await import('../../src/shared/games/trilha.ts');
const { createAppServer } = await import('../../src/server/app.ts');

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const bundle = createAppServer();
  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  const port = (bundle.server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    bundle.wss?.close();
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  }
}

async function post(baseUrl: string, path: string, body: unknown = {}) {
  return fetch(`${baseUrl}/api/v1/gamification/trilha${path}`, {
    method: 'POST',
    headers: { origin: APP_URL, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function seed() {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values([
    { id: USER_ID, email: 'trilha@example.test', role: 'user' },
    { id: OTHER_ID, email: 'outro@example.test', role: 'user' },
  ]);
  await testDb.db.insert(schema.questionsTable).values(
    Array.from({ length: 8 }, (_, index) => ({
      id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      code: `Q${index + 1}`,
      board: 'FGV',
      career: 'Tribunais',
      subject: index < 6 ? CONSTITUCIONAL : PENAL,
      topic: 'Tema',
      organ: 'FGV',
      year: 2025,
      difficulty: 'medio',
      statement: `Enunciado ${index + 1}`,
      optionsJson: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário que nunca deve sair do servidor',
      status: 'approved',
      canonicalKey: `chave-${index + 1}`,
    })),
  );
}

async function start(baseUrl: string, subject?: string) {
  const response = await post(baseUrl, '/start', subject ? { subject } : {});
  expect(response.status).toBe(200);
  return (await response.json()) as any;
}

async function answer(baseUrl: string, runId: string, questionId: string, optionKey = 'A') {
  const response = await post(baseUrl, `/${runId}/answer`, { questionId, optionKey });
  expect(response.status).toBe(200);
  return (await response.json()) as any;
}

async function openRunAt(position: number, seedLabel = 'direta') {
  const [run] = await testDb.db
    .insert(schema.trilhaRunsTable)
    .values({
      userId: USER_ID,
      seed: seedLabel,
      subject: null,
      tiles: buildBoard(seedLabel),
      position,
      questionIds: ['10000000-0000-4000-8000-000000000001'],
      bonusQuestionIds: [],
      answers: [],
      status: 'open',
    })
    .returning();
  return run!;
}

describe('rotas da Trilha do Concurso', () => {
  beforeEach(async () => {
    await seed();
    state.sessionUserId = USER_ID;
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('start devolve 25 casas e só a questão da casa atual, sem gabarito', async () => {
    await withServer(async (baseUrl) => {
      const result = await start(baseUrl);
      expect(result.tiles).toHaveLength(25);
      expect(result.position).toBe(1);
      expect([CONSTITUCIONAL, PENAL]).toContain(result.question.subject);
      expect(result.question).not.toHaveProperty('correctOption');
      expect(result.question).not.toHaveProperty('commentary');
      expect(JSON.stringify(result)).not.toContain('Comentário que nunca');
      const run = await testDb.db
        .select()
        .from(schema.trilhaRunsTable)
        .where(eq(schema.trilhaRunsTable.id, result.runId));
      expect(run[0]!.questionIds).toHaveLength(1);
    });
  });

  it('filtra disciplina, respeita o determinismo por seed e devolve 409 no pool pequeno', async () => {
    await withServer(async (baseUrl) => {
      const filtered = await start(baseUrl, CONSTITUCIONAL);
      expect(filtered.subject).toBe(CONSTITUCIONAL);
      expect(filtered.question.subject).toBe(CONSTITUCIONAL);
      const drawn = await pgDrawGameQuestionIds(filtered.seed, {
        subject: CONSTITUCIONAL,
        salt: 'm:1',
        size: 1,
      });
      expect(drawn).toEqual([filtered.question.questionId]);

      const small = await post(baseUrl, '/start', { subject: PENAL });
      expect(small.status).toBe(409);
      expect(((await small.json()) as { error: string }).error).toBe(TRILHA_MESSAGES.emptyPool);
    });
  });

  it('acerto avança e erro recua sem expor gabarito na resposta', async () => {
    await withServer(async (baseUrl) => {
      const game = await start(baseUrl);
      const advanced = await answer(baseUrl, game.runId, game.question.questionId, 'A');
      expect(advanced).toMatchObject({ position: 2, correct: true, finished: false });
      expect(advanced.next).toBeTruthy();
      expect(advanced.next).not.toHaveProperty('correctOption');
      const receded = await answer(baseUrl, game.runId, advanced.next.questionId, 'B');
      expect(receded).toMatchObject({ position: 1, correct: false });
      expect(JSON.stringify(receded)).not.toContain('Comentário que nunca');
    });
  });

  it('escada oferece bônus e cobra elimina no erro', async () => {
    await withServer(async (baseUrl) => {
      const ladderRun = await openRunAt(LADDERS[0]!.from, 'escada');
      const offered = await answer(baseUrl, ladderRun.id, '10000000-0000-4000-8000-000000000001');
      expect(offered.bonus).toBeTruthy();
      expect(offered.next).toBeNull();
      expect(offered.position).toBe(LADDERS[0]!.from);
      const climbed = await answer(baseUrl, ladderRun.id, offered.bonus.questionId, 'A');
      expect(climbed).toMatchObject({ position: LADDERS[0]!.to, correct: true });

      const snakeRun = await openRunAt(SNAKES[0]!.from, 'cobra');
      const dropped = await answer(
        baseUrl,
        snakeRun.id,
        '10000000-0000-4000-8000-000000000001',
        'B',
      );
      expect(dropped).toMatchObject({ position: SNAKES[0]!.to, eliminated: true });
    });
  });

  it('valida runId, token e ignora userId forjado no corpo', async () => {
    await withServer(async (baseUrl) => {
      const invalid = await post(baseUrl, '/não-e-uuid/finish', { userId: OTHER_ID });
      expect(invalid.status).toBe(404);
      expect(((await invalid.json()) as { error: string }).error).toBe(TRILHA_MESSAGES.notFound);

      const game = await start(baseUrl);
      const forged = await post(baseUrl, `/${game.runId}/answer`, {
        userId: OTHER_ID,
        questionId: game.question.questionId,
        optionKey: 'A',
      });
      expect(forged.status).toBe(200);
      const [owned] = await testDb.db
        .select()
        .from(schema.trilhaRunsTable)
        .where(eq(schema.trilhaRunsTable.id, game.runId));
      expect(owned!.userId).toBe(USER_ID);

      state.sessionUserId = null;
      const anonymous = await post(baseUrl, '/start', {});
      expect(anonymous.status).toBe(401);
      state.sessionUserId = USER_ID;
    });
  });

  it('finish é idempotente e não credita XP duas vezes', async () => {
    await withServer(async (baseUrl) => {
      const game = await start(baseUrl);
      const first = await post(baseUrl, `/${game.runId}/finish`);
      expect(first.status).toBe(200);
      const result = (await first.json()) as any;
      expect(result.replayed).toBe(false);
      expect(result.xpAwarded).toBe(0);

      const again = await post(baseUrl, `/${game.runId}/finish`);
      const replay = (await again.json()) as any;
      expect(replay).toMatchObject({ ...result, replayed: true });

      const [user] = await testDb.db
        .select()
        .from(schema.usersTable)
        .where(eq(schema.usersTable.id, USER_ID));
      expect(user!.xp).toBe(0);
    });
  });

  it('compartilha o teto diário com a Arena: 60 + 40 = 100', async () => {
    await withServer(async (baseUrl) => {
      await testDb.db.insert(schema.cardGameRunsTable).values({
        userId: USER_ID,
        seed: 'arena',
        status: 'finished',
        questionIds: [],
        xpAwarded: 60,
        finishedAt: new Date(),
      });
      await testDb.db
        .update(schema.usersTable)
        .set({ xp: 60 })
        .where(eq(schema.usersTable.id, USER_ID));
      const answers = Array.from({ length: 4 }, (_, index) => ({
        questionId: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        optionKey: 'A',
        correct: true,
        kind: 'main' as const,
      }));
      const [run] = await testDb.db
        .insert(schema.trilhaRunsTable)
        .values({
          userId: USER_ID,
          seed: 'teto',
          subject: null,
          tiles: buildBoard('teto'),
          position: 5,
          questionIds: answers.map((record) => record.questionId),
          bonusQuestionIds: [],
          answers,
          status: 'open',
        })
        .returning();
      const response = await post(baseUrl, `/${run!.id}/finish`);
      expect(response.status).toBe(200);
      const result = (await response.json()) as any;
      expect(result).toMatchObject({ xpAwarded: 40, xpRemainingToday: 0, score: 70 });

      const [user] = await testDb.db
        .select()
        .from(schema.usersTable)
        .where(eq(schema.usersTable.id, USER_ID));
      expect(user!.xp).toBe(100);
    });
  });
});
