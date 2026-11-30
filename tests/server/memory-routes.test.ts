import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SUBJECT = 'Direito Constitucional';

const state = vi.hoisted(() => ({ sessionUserId: null as string | null, db: null as any }));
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

const testDb = await import('../helpers/test-db.ts').then((h) => h.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { MEMORY_MESSAGES } = await import('../../src/shared/games/memory.ts');
const { createAppServer } = await import('../../src/server/app.ts');

async function withServer(run: (baseUrl: string) => Promise<void>) {
  const bundle = createAppServer();
  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  const port = (bundle.server.address() as AddressInfo).port;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    bundle.wss.close();
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  }
}

async function post(baseUrl: string, path: string, body: unknown = {}) {
  return fetch(`${baseUrl}/api/v1/gamification/memory${path}`, {
    method: 'POST',
    headers: { origin: APP_URL, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function seed() {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values([
    { id: USER_ID, email: 'memoria@example.test', role: 'user' },
    { id: OTHER_ID, email: 'outro@example.test', role: 'user' },
  ]);
  const [source] = await testDb.db
    .insert(schema.questionSourcesTable)
    .values({ sourceType: 'manual', title: 'CF/88', board: 'STF', year: 1988 })
    .returning();
  await testDb.db.insert(schema.questionsTable).values(
    Array.from({ length: 10 }, (_, index) => ({
      id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      code: `M${index + 1}`,
      board: 'FGV',
      career: 'Tribunais',
      subject: index < 8 ? SUBJECT : 'Direito Penal',
      topic: 'Tema',
      organ: 'FGV',
      year: 2025,
      difficulty: 'medio',
      statement: `Enunciado ${index + 1}`,
      optionsJson: [
        { key: 'A', text: `Resposta ${index + 1}` },
        { key: 'B', text: 'Distrator' },
      ],
      correctOption: 'A',
      commentary: 'Comentário secreto',
      status: 'approved',
      canonicalKey: `memoria-${index + 1}`,
      sourceId: index < 8 ? source!.id : null,
    })),
  );
}

async function start(baseUrl: string, subject?: string) {
  const response = await post(baseUrl, '/start', subject ? { subject } : {});
  expect(response.status).toBe(200);
  return (await response.json()) as any;
}

describe('rotas da Memória', () => {
  beforeEach(async () => {
    await seed();
    state.sessionUserId = USER_ID;
  });
  afterAll(async () => {
    await testDb.close();
  });

  it('start devolve 16 cartas sem gabarito', async () => {
    await withServer(async (baseUrl) => {
      const game = await start(baseUrl, SUBJECT);
      expect(game.cards).toHaveLength(16);
      expect(JSON.stringify(game)).not.toContain('correctOption');
      expect(JSON.stringify(game)).not.toContain('Comentário secreto');
      expect(game.cards[0]).not.toHaveProperty('questionId');
    });
  });

  it('valida sessão, runId e pool insuficiente', async () => {
    await withServer(async (baseUrl) => {
      state.sessionUserId = null;
      expect((await post(baseUrl, '/start')).status).toBe(401);
      state.sessionUserId = USER_ID;
      const bad = await post(baseUrl, '/nao-e-uuid/finish');
      expect(bad.status).toBe(404);
      expect(((await bad.json()) as any).error).toBe(MEMORY_MESSAGES.notFound);
      const small = await post(baseUrl, '/start', { subject: 'Direito Penal' });
      expect(small.status).toBe(409);
      expect(((await small.json()) as any).error).toBe(MEMORY_MESSAGES.emptyPool);
    });
  });

  it('ignora userId forjado e replay não dá XP', async () => {
    await withServer(async (baseUrl) => {
      const game = await start(baseUrl, SUBJECT);
      await post(baseUrl, `/${game.runId}/finish`, { userId: OTHER_ID });
      const [run] = await testDb.db
        .select()
        .from(schema.memoryRunsTable)
        .where(eq(schema.memoryRunsTable.id, game.runId));
      expect(run!.userId).toBe(USER_ID);
      const first = (await (await post(baseUrl, `/${game.runId}/finish`)).json()) as any;
      const again = (await (await post(baseUrl, `/${game.runId}/finish`)).json()) as any;
      expect(again.replayed).toBe(true);
      expect(again.xpAwarded).toBe(first.xpAwarded);
    });
  });
});
