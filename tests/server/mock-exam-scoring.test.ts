import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
}));

vi.mock('../../src/server/db/seed.ts', () => ({
  ensurePostgresSeeded: async () => {},
}));

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { pgFetchOfflinePack, pgSubmitMockExam } = await import(
  '../../src/server/repositories/postgres.ts'
);

const USER_ID = '33333333-3333-4333-8333-333333333333';

async function seedQuestion(code: string, answerOrigin: string | null, approved: boolean) {
  const [question] = await testDb.db
    .insert(schema.questionsTable)
    .values({
      code,
      board: 'FGV',
      career: 'Direito',
      subject: 'Direito Constitucional',
      topic: 'Direitos fundamentais',
      organ: 'FGV',
      year: 2025,
      difficulty: 'Média',
      statement: `Questão ${code} sobre direitos fundamentais.`,
      optionsJson: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário.',
      sourceType: 'pdf_import',
      status: 'approved',
      answerOrigin,
      answerApprovedBy: approved ? USER_ID : null,
    })
    .returning();
  return question;
}

describe('pontuação autorizada em simulado e pacote offline', () => {
  beforeEach(async () => {
    await testDb.reset();
    await testDb.db.insert(schema.usersTable).values({
      id: USER_ID,
      email: 'aluno@example.test',
      xp: 0,
    });
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('exclui inferência não aprovada do simulado e do pacote offline', async () => {
    const inferred = await seedQuestion('Q-IA', 'ai_inferred', false);
    const validated = await seedQuestion('Q-OK', 'ai_inferred', true);
    const keyed = await seedQuestion('Q-GB', 'answer_key', false);

    const pack = await pgFetchOfflinePack(100);
    expect(pack.map((q) => q.code).sort()).toEqual(['Q-GB', 'Q-OK']);

    const result = await pgSubmitMockExam(USER_ID, {
      title: 'Simulado de validação',
      board: 'FGV',
      career: 'Direito',
      durationMinutes: 30,
      elapsedSeconds: 90,
      cebraspePenalty: false,
      questionIds: [inferred.id, validated.id, keyed.id],
      answers: {
        [inferred.id]: 'A',
        [validated.id]: 'A',
        [keyed.id]: 'A',
      },
    });

    expect(result.detailedResults.map((item) => item.questionId).sort()).toEqual(
      [validated.id, keyed.id].sort(),
    );
    expect(result.detailedResults.every((item) => Boolean(item.sourceLabel))).toBe(true);
    expect(result.scored).toBe(true);
    expect(result.user?.xp).toBe(100);
  });

  it('não concede XP quando nenhuma questão tem autoridade de resposta', async () => {
    const inferred = await seedQuestion('Q-IA', 'ai_inferred', false);

    const result = await pgSubmitMockExam(USER_ID, {
      title: 'Simulado de validação',
      board: 'FGV',
      career: 'Direito',
      durationMinutes: 30,
      elapsedSeconds: 30,
      cebraspePenalty: false,
      questionIds: [inferred.id],
      answers: { [inferred.id]: 'A' },
    });

    expect(result.detailedResults).toHaveLength(0);
    expect(result.scored).toBe(false);
    expect(result.user?.xp).toBe(0);
  });
});
