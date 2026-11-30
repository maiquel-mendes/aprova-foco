import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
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
delete process.env.DATABASE_URL;

const testDb = await import('../helpers/test-db.ts').then((h) => h.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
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

describe('economia da Memória', () => {
  beforeEach(async () => {
    await testDb.reset();
    state.sessionUserId = USER_ID;
    await testDb.db
      .insert(schema.usersTable)
      .values({ id: USER_ID, email: 'eco@example.test', role: 'user', xp: 90 });
    const source = (
      await testDb.db
        .insert(schema.questionSourcesTable)
        .values({ sourceType: 'manual', title: 'Fonte' })
        .returning()
    )[0]!;
    await testDb.db.insert(schema.questionsTable).values(
      Array.from({ length: 8 }, (_, index) => ({
        id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        code: `E${index + 1}`,
        board: 'FGV',
        career: 'Tribunais',
        subject: 'Direito',
        topic: 'Tema',
        organ: 'FGV',
        year: 2025,
        difficulty: 'medio',
        statement: `E ${index + 1}`,
        optionsJson: [
          { key: 'A', text: `R ${index + 1}` },
          { key: 'B', text: 'X' },
        ],
        correctOption: 'A',
        commentary: 'c',
        status: 'approved',
        canonicalKey: `eco-${index + 1}`,
        sourceId: source.id,
      })),
    );
  });
  afterAll(async () => {
    await testDb.close();
  });

  it('soma 3 tabelas: 90 (arena+trilha) + 30 memoria = 100', async () => {
    await withServer(async (baseUrl) => {
      await testDb.db.insert(schema.cardGameRunsTable).values({
        userId: USER_ID,
        seed: 'a',
        status: 'finished',
        questionIds: [],
        xpAwarded: 60,
        finishedAt: new Date(),
      });
      await testDb.db.insert(schema.trilhaRunsTable).values({
        userId: USER_ID,
        seed: 't',
        subject: null,
        status: 'finished',
        tiles: [],
        position: 1,
        questionIds: [],
        bonusQuestionIds: [],
        answers: [],
        xpAwarded: 30,
        finishedAt: new Date(),
      });
      const start = await post(baseUrl, '/start', {});
      expect(start.status).toBe(200);
      const game = (await start.json()) as any;
      const finished = await post(baseUrl, `/${game.runId}/finish`);
      const result = (await finished.json()) as any;
      expect(result.xpAwarded).toBe(10);
      expect(result.xpRemainingToday).toBe(0);
      const [user] = await testDb.db
        .select()
        .from(schema.usersTable)
        .where(eq(schema.usersTable.id, USER_ID));
      expect(user!.xp).toBe(100);
    });
  });
});
