import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OTHER_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  db: null as any,
  failEvaluator: false,
}));

vi.mock('../../src/server/gamification/evaluator.ts', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/server/gamification/evaluator.ts')>();
  return {
    ...actual,
    evaluateAchievements: async (...args: Parameters<typeof actual.evaluateAchievements>) => {
      if (state.failEvaluator) throw new Error('Falha injetada no avaliador.');
      return actual.evaluateAchievements(...args);
    },
  };
});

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

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { createAppServer } = await import('../../src/server/app.ts');

let baseUrl = '';
const headers = {
  origin: APP_URL,
  cookie: 'better-auth.session_token=test-only',
  'content-type': 'application/json',
};

interface ArenaCard {
  questionId: string;
  code: string;
  options: { key: string; text: string }[];
}
interface Started {
  runId: string;
  seed: string;
  cards: ArenaCard[];
  xpAwardedToday: number;
  xpRemainingToday: number;
}
interface Finished {
  runId: string;
  score: number;
  correctCount: number;
  maxCombo: number;
  xpAwarded: number;
  rounds: { questionId: string; correct: boolean; multiplier: number }[];
  replayed: boolean;
  xpRemainingToday: number;
}

function correctFor(code: string): string {
  return Number(code.slice(1)) % 2 === 0 ? 'A' : 'B';
}

function answerFor(card: ArenaCard, correct: boolean) {
  const right = correctFor(card.code);
  return {
    questionId: card.questionId,
    optionKey: correct ? right : right === 'A' ? 'B' : 'A',
  };
}

async function seedBase(questionCount = 6) {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values([
    { id: USER_ID, email: 'sessao@example.test', role: 'user' },
    { id: OTHER_USER_ID, email: 'outro@example.test', role: 'user' },
  ]);
  await testDb.db.insert(schema.questionsTable).values(
    Array.from({ length: questionCount }, (_, index) => {
      const code = `Q${index + 1}`;
      return {
        id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        code,
        board: 'FGV',
        career: 'Tribunais',
        subject: 'Direito Constitucional',
        topic: 'Direitos fundamentais',
        organ: 'FGV',
        year: 2025,
        difficulty: 'medio',
        statement: `Enunciado da questão ${code}`,
        optionsJson: [
          { key: 'A', text: 'Alternativa A' },
          { key: 'B', text: 'Alternativa B' },
        ],
        correctOption: correctFor(code),
        commentary: `Comentário de ${code}`,
        status: 'approved',
        canonicalKey: `chave-${code}`,
      };
    }),
  );
}

async function finishedRun(xpAwarded: number, finishedAt: Date) {
  await testDb.db.insert(schema.cardGameRunsTable).values({
    userId: USER_ID,
    status: 'finished',
    seed: 'historico',
    questionIds: [],
    xpAwarded,
    score: xpAwarded,
    correctCount: 0,
    maxCombo: 0,
    finishedAt,
  });
}

function path(suffix: string) {
  return `${baseUrl}/api/v1/gamification/card-game${suffix}`;
}

async function start(body: Record<string, unknown> = {}, session: string | null = USER_ID) {
  state.sessionUserId = session;
  return fetch(path('/start'), { method: 'POST', headers, body: JSON.stringify(body) });
}

async function finish(
  runId: string,
  answers: unknown,
  extra: Record<string, unknown> = {},
  session: string | null = USER_ID,
) {
  state.sessionUserId = session;
  return fetch(path(`/${encodeURIComponent(runId)}/finish`), {
    method: 'POST',
    headers,
    body: JSON.stringify({ answers, ...extra }),
  });
}

async function startGame(): Promise<Started> {
  const response = await start({ userId: OTHER_USER_ID });
  expect(response.status).toBe(200);
  return (await response.json()) as Started;
}

describe('rotas da Arena de Cartas', () => {
  let bundle: Awaited<ReturnType<typeof createAppServer>>;

  beforeEach(async () => {
    await seedBase();
    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(bundle.server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    bundle.wss?.close();
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('exige sessão nas duas rotas', async () => {
    expect((await start({}, null)).status).toBe(401);
    expect((await finish('qualquer', [], {}, null)).status).toBe(401);
  });

  it('start devolve 5 cartas distintas sem gabarito e reaproveita o run', async () => {
    const payload = await startGame();
    expect(payload.cards).toHaveLength(5);
    expect(new Set(payload.cards.map((card) => card.questionId)).size).toBe(5);
    expect(payload.seed).toBeTruthy();
    const serialized = JSON.stringify(payload);
    for (const leaked of ['correctOption', 'commentary', 'gabarito']) {
      expect(serialized).not.toContain(leaked);
    }

    const rows = await testDb.db
      .select()
      .from(schema.cardGameRunsTable)
      .where(eq(schema.cardGameRunsTable.id, payload.runId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.userId).toBe(USER_ID);
    expect(rows[0]!.status).toBe('open');

    const again = await startGame();
    expect(again.runId).toBe(payload.runId);
    expect(again.seed).toBe(payload.seed);
    const allRuns = await testDb.db.select().from(schema.cardGameRunsTable);
    expect(allRuns).toHaveLength(1);
  });

  it('bloqueia com 409 quando há menos de 5 questões aprovadas', async () => {
    await seedBase(4);
    const response = await start();
    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('5 questões aprovadas');
    const runs = await testDb.db.select().from(schema.cardGameRunsTable);
    expect(runs).toHaveLength(0);
  });

  it('ignora score forjado e credita XP uma única vez', async () => {
    const game = await startGame();
    const answers = game.cards.map((card) => answerFor(card, true));
    const response = await finish(game.runId, answers, {
      score: 999_999,
      xpAwarded: 999_999,
      userId: OTHER_USER_ID,
    });
    expect(response.status).toBe(200);
    const result = (await response.json()) as Finished;
    expect(result.score).toBe(100);
    expect(result.correctCount).toBe(5);
    expect(result.maxCombo).toBe(5);
    expect(result.xpAwarded).toBe(60);
    expect(result.xpRemainingToday).toBe(40);
    expect(result.replayed).toBe(false);

    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp).toBe(60);
    expect(user!.level).toBe(1);

    const replay = await finish(game.runId, answers);
    expect(replay.status).toBe(200);
    const replayed = (await replay.json()) as Finished;
    expect(replayed).toEqual({ ...result, replayed: true });
    const [afterReplay] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(afterReplay!.xp).toBe(60);
    const medals = await testDb.db.select().from(schema.achievementsTable);
    expect(medals).toHaveLength(0);
  });

  it('rejeita respostas inválidas sem fechar o run', async () => {
    const game = await startGame();
    const answers = game.cards.map((card) => answerFor(card, true));
    answers[1] = { questionId: answers[1]!.questionId, optionKey: 'Z' };
    const response = await finish(game.runId, answers);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toContain('5 cartas');

    const [run] = await testDb.db
      .select()
      .from(schema.cardGameRunsTable)
      .where(eq(schema.cardGameRunsTable.id, game.runId));
    expect(run!.status).toBe('open');
    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp ?? 0).toBe(0);
  });

  it('expira run aberto há mais de 30 minutos', async () => {
    const game = await startGame();
    await testDb.db
      .update(schema.cardGameRunsTable)
      .set({ startedAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(schema.cardGameRunsTable.id, game.runId));
    const response = await finish(
      game.runId,
      game.cards.map((card) => answerFor(card, true)),
    );
    expect(response.status).toBe(410);
    expect(((await response.json()) as { error: string }).error).toContain('30 minutos');

    const [run] = await testDb.db
      .select()
      .from(schema.cardGameRunsTable)
      .where(eq(schema.cardGameRunsTable.id, game.runId));
    expect(run!.status).toBe('expired');
    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp ?? 0).toBe(0);
  });

  it('aplica o teto diário de 100 XP sem limitar o score', async () => {
    await finishedRun(80, new Date());
    const game = await startGame();
    expect(game.xpAwardedToday).toBe(80);
    expect(game.xpRemainingToday).toBe(20);
    const answers = game.cards.map((card, index) => answerFor(card, index < 3));
    const response = await finish(game.runId, answers);
    expect(response.status).toBe(200);
    const result = (await response.json()) as Finished;
    expect(result.correctCount).toBe(3);
    expect(result.score).toBe(45);
    expect(result.xpAwarded).toBe(20);
    expect(result.xpRemainingToday).toBe(0);
  });

  it('desfaz XP e resultado se o avaliador falhar na transação', async () => {
    const game = await startGame();
    state.failEvaluator = true;
    try {
      const response = await finish(
        game.runId,
        game.cards.map((card) => answerFor(card, true)),
      );
      expect(response.status).toBe(500);
    } finally {
      state.failEvaluator = false;
    }

    const [run] = await testDb.db
      .select()
      .from(schema.cardGameRunsTable)
      .where(eq(schema.cardGameRunsTable.id, game.runId));
    expect(run!.status).toBe('open');
    expect(run!.finishedAt).toBeNull();
    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp ?? 0).toBe(0);
  });

  it('usa o dia do servidor, não o horário enviado pelo cliente', async () => {
    await finishedRun(100, new Date(Date.now() - 86_400_000));
    const game = await startGame();
    expect(game.xpRemainingToday).toBe(100);
    const response = await finish(
      game.runId,
      game.cards.map((card) => answerFor(card, true)),
      { startedAt: new Date(Date.now() - 86_400_000).toISOString() },
    );
    expect(response.status).toBe(200);
    const result = (await response.json()) as Finished;
    expect(result.xpAwarded).toBe(60);
  });
});
