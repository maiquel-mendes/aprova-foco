import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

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
const rules = await import('../../src/server/gamification/card-game.ts');
const runs = await import('../../src/server/repositories/card-game-runs.ts');
const pool = await import('../../src/server/repositories/arena-pool-query.ts');
const { ARENA_MESSAGES } = await import('../../src/shared/gamification/arena.ts');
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

async function seed() {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values({
    id: USER_ID,
    email: 'arena-p2@example.test',
    role: 'user',
  });
  await testDb.db.insert(schema.questionsTable).values(
    Array.from({ length: 6 }, (_, index) => ({
      id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      code: `Q${index + 1}`,
      board: 'FGV',
      career: 'Tribunais',
      subject: 'Direito Constitucional',
      topic: 'Direitos fundamentais',
      organ: 'FGV',
      year: 2025,
      difficulty: 'medio',
      statement: `Enunciado ${index + 1}`,
      optionsJson: [
        { key: 'A', text: 'A' },
        { key: 'B', text: 'B' },
      ],
      correctOption: 'A',
      commentary: 'Comentário',
      status: 'approved',
      canonicalKey: `chave-${index + 1}`,
    })),
  );
}

async function openRun(seedLabel: string) {
  const [run] = await testDb.db
    .insert(schema.cardGameRunsTable)
    .values({ userId: USER_ID, seed: seedLabel, questionIds: [], status: 'open' })
    .returning();
  return run!;
}

const fullScore = () => rules.scoreRun([true, true, true, true, true]);

describe('hardening P2 da Arena', () => {
  beforeEach(async () => {
    await seed();
    state.sessionUserId = USER_ID;
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('sorteia no SQL por md5(id || seed) e hidrata só as 5 cartas', async () => {
    const first = await pool.pgDrawArenaQuestionIds('seed-fixa');
    const again = await pool.pgDrawArenaQuestionIds('seed-fixa');
    expect(first).toHaveLength(rules.HAND_SIZE);
    expect(first).toEqual(again);
    expect(new Set(first).size).toBe(rules.HAND_SIZE);
    expect(await pool.pgDrawArenaQuestionIds('outra-seed')).not.toEqual(first);

    const cards = await pool.pgHydrateArenaCards(first);
    expect(cards.map((card) => card.id)).toEqual(first);
    expect(cards.every((card) => !!card.correctOption)).toBe(true);
  });

  it('reaproveita a run aberta antes de sortear de novo', async () => {
    const { startCardGame } = await import('../../src/server/gamification/card-game-service.ts');
    const first = await startCardGame(USER_ID);
    const again = await startCardGame(USER_ID);
    expect(again.runId).toBe(first.runId);
    expect(again.seed).toBe(first.seed);
    expect(again.cards.map((card) => card.questionId)).toEqual(
      first.cards.map((card) => card.questionId),
    );
    const allRuns = await testDb.db.select().from(schema.cardGameRunsTable);
    expect(allRuns).toHaveLength(1);
  });

  it('serializa dois finishes e concede no máximo 100 XP no dia', async () => {
    const first = await openRun('primeira');
    const second = await openRun('segunda');
    const [a, b] = await Promise.all([
      runs.pgFinishCardGameRun(first.id, USER_ID, { answers: [], scoring: fullScore() }),
      runs.pgFinishCardGameRun(second.id, USER_ID, { answers: [], scoring: fullScore() }),
    ]);
    expect(a!.xpAwarded + b!.xpAwarded).toBe(100);
    expect(Math.max(a!.xpAwarded, b!.xpAwarded)).toBe(60);

    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp).toBe(100);
  });

  it('replay devolve o resultado gravado sem creditar XP', async () => {
    const run = await openRun('replay');
    const finished = await runs.pgFinishCardGameRun(run.id, USER_ID, {
      answers: [],
      scoring: fullScore(),
    });
    const replay = await runs.pgReplayCardGameRun(run.id, USER_ID);
    expect(replay).toMatchObject({ ...finished, replayed: true });

    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp).toBe(finished!.xpAwarded);
  });

  it('responde 404 em pt-BR para runId que não é UUID, sem consultar o banco', async () => {
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/v1/gamification/card-game/não-e-uuid/finish`, {
        method: 'POST',
        headers: { origin: APP_URL, 'content-type': 'application/json' },
        body: JSON.stringify({ answers: [] }),
      });
      expect(response.status).toBe(404);
      expect(((await response.json()) as { error: string }).error).toBe(ARENA_MESSAGES.notFound);
    });
  });
});
