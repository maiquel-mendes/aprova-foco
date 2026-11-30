import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const state = vi.hoisted(() => ({ db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado nestes testes');
  },
}));
vi.mock('../../src/server/gamification/evaluator.ts', () => ({
  evaluateAchievements: async () => {
    throw new Error('falha forçada no avaliador');
  },
}));

delete process.env.DATABASE_URL;

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { buildBoard, BOARD_SIZE, LADDERS } = await import('../../src/server/gamification/trilha.ts');
const { pgFinishTrilhaRun } = await import('../../src/server/repositories/trilha-runs.ts');
const { answerTrilha, finishTrilha, startTrilha, TrilhaError } = await import(
  '../../src/server/gamification/trilha-service.ts'
);
const { TRILHA_MESSAGES } = await import('../../src/shared/games/trilha.ts');

const QUESTION_ID = '10000000-0000-4000-8000-000000000001';
const BONUS_ID = '10000000-0000-4000-8000-000000000002';

async function seed() {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values({
    id: USER_ID,
    email: 'invariantes@example.test',
    role: 'user',
  });
  await testDb.db.insert(schema.questionsTable).values(
    Array.from({ length: 6 }, (_, index) => ({
      id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      code: `Q${index + 1}`,
      board: 'FGV',
      career: 'Tribunais',
      subject: 'Direito Constitucional',
      topic: 'Tema',
      organ: 'FGV',
      year: 2025,
      difficulty: 'medio',
      statement: 'Enunciado',
      optionsJson: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário',
      status: 'approved',
      canonicalKey: `chave-${index + 1}`,
    })),
  );
}

async function openRun(startedAt: Date, position = 1) {
  const [run] = await testDb.db
    .insert(schema.trilhaRunsTable)
    .values({
      userId: USER_ID,
      seed: 'invariante',
      subject: null,
      tiles: buildBoard('invariante'),
      position,
      questionIds: [QUESTION_ID],
      bonusQuestionIds: [],
      answers: [],
      status: 'open',
      startedAt,
    })
    .returning();
  return run!;
}

describe('invariantes da Trilha', () => {
  beforeEach(async () => {
    await seed();
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('rollback sem XP quando o avaliador falha na transação do finish', async () => {
    const run = await openRun(new Date());
    await expect(pgFinishTrilhaRun(run.id, USER_ID)).rejects.toThrow('falha forçada');
    const [stored] = await testDb.db
      .select()
      .from(schema.trilhaRunsTable)
      .where(eq(schema.trilhaRunsTable.id, run.id));
    expect(stored).toMatchObject({ status: 'open', xpAwarded: 0 });
    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.xp).toBe(0);
  });

  it('expira run aberta há mais de 30 minutos com erro pt-BR', async () => {
    const run = await openRun(new Date(Date.now() - 31 * 60_000));
    await expect(finishTrilha(USER_ID, run.id)).rejects.toMatchObject({
      code: 'expired',
      message: TRILHA_MESSAGES.expired,
    });
    expect(TrilhaError).toBeTruthy();
    const [stored] = await testDb.db
      .select()
      .from(schema.trilhaRunsTable)
      .where(eq(schema.trilhaRunsTable.id, run.id));
    expect(stored!.status).toBe('expired');
  });

  it('a última casa também exige questão e encerra a partida', async () => {
    const run = await openRun(new Date(), BOARD_SIZE);
    const result = await answerTrilha(USER_ID, run.id, { questionId: QUESTION_ID, optionKey: 'A' });
    expect(result).toMatchObject({
      position: BOARD_SIZE,
      finished: true,
      correct: true,
      next: null,
      bonus: null,
    });
  });

  it('retoma a questão de bônus ao reabrir partida parada numa escada', async () => {
    const ladder = LADDERS[0].from;
    const [run] = await testDb.db
      .insert(schema.trilhaRunsTable)
      .values({
        userId: USER_ID,
        seed: 'retomada',
        subject: null,
        tiles: buildBoard('retomada'),
        position: ladder,
        pendingBonus: true,
        questionIds: [QUESTION_ID],
        bonusQuestionIds: [BONUS_ID],
        answers: [
          { questionId: QUESTION_ID, optionKey: 'A', correct: true, kind: 'main' as const },
        ],
        status: 'open',
      })
      .returning();
    const result = await startTrilha(USER_ID);
    expect(result).toMatchObject({
      runId: run!.id,
      position: ladder,
      subject: null,
    });
    expect(result.question?.questionId).toBe(BONUS_ID);
    expect(result.question?.code).toBe('Q2');
    expect(result.question).not.toHaveProperty('correctOption');
  });
});
