import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../helpers/test-db.ts';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const testDb = await createTestDb();
const testDbSchema = await import('../../src/server/db/schema.ts');

beforeEach(async () => {
  await testDb.reset();
  await testDb.db.insert(testDbSchema.usersTable).values([
    { id: USER_ID, email: 'avaliado@example.test', streakDays: 7 },
    { id: OTHER_USER_ID, email: 'outro@example.test', streakDays: 1 },
  ]);
});

afterAll(async () => {
  await testDb.close();
});

async function seedQuestion(difficulty: string, code: string) {
  const [question] = await testDb.db
    .insert(testDbSchema.questionsTable)
    .values({
      code,
      board: 'FGV',
      career: 'Direito',
      subject: 'Direito Constitucional',
      topic: 'Direitos fundamentais',
      organ: 'FGV',
      year: 2025,
      difficulty,
      statement: 'Enunciado de teste.',
      optionsJson: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário.',
    })
    .returning();
  return question!;
}

async function seedAttempt(questionId: string, isCorrect: boolean) {
  await testDb.db.insert(testDbSchema.questionAttemptsTable).values({
    userId: USER_ID,
    questionId,
    subject: 'Direito Constitucional',
    topic: 'Direitos fundamentais',
    board: 'FGV',
    selectedOption: isCorrect ? 'A' : 'B',
    isCorrect,
  });
}

describe('avaliador de medalhas', () => {
  it('concede medalhas aplicáveis de forma idempotente', async () => {
    const question = await seedQuestion('Média', 'Q-AVAL-1');
    await seedAttempt(question.id, true);
    const { evaluateAchievements } = await import('../../src/server/gamification/evaluator.ts');

    await evaluateAchievements(USER_ID, { kind: 'attempt' }, testDb.db);
    await evaluateAchievements(USER_ID, { kind: 'attempt' }, testDb.db);

    const rows = await testDb.db
      .select({ badgeKey: testDbSchema.achievementsTable.badgeKey })
      .from(testDbSchema.achievementsTable)
      .where(eq(testDbSchema.achievementsTable.userId, USER_ID));
    const keys = rows.map((row) => row.badgeKey);
    expect(keys).toContain('streak_3');
    expect(keys).toContain('streak_7');
    expect(keys).toContain('first_question');
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('conta sequência de 10 acertos em questões difíceis para perfect_block', async () => {
    const question = await seedQuestion('Difícil', 'Q-AVAL-2');
    for (let index = 0; index < 10; index += 1) {
      await seedAttempt(question.id, true);
    }
    const { evaluateAchievements, getAchievementStats } = await import(
      '../../src/server/gamification/evaluator.ts'
    );

    const stats = await getAchievementStats(USER_ID, testDb.db);
    expect(stats.perfectBlock).toBe(10);

    await evaluateAchievements(USER_ID, { kind: 'attempt' }, testDb.db);
    const rows = await testDb.db
      .select({ badgeKey: testDbSchema.achievementsTable.badgeKey })
      .from(testDbSchema.achievementsTable)
      .where(eq(testDbSchema.achievementsTable.userId, USER_ID));
    expect(rows.map((row) => row.badgeKey)).toContain('perfect_block');
  });

  it('cobre streak_30, janela de precisão, simulado e PDF', async () => {
    await testDb.db
      .update(testDbSchema.usersTable)
      .set({ streakDays: 30 })
      .where(eq(testDbSchema.usersTable.id, USER_ID));
    const question = await seedQuestion('Média', 'Q-AVAL-3');
    for (let index = 0; index < 50; index += 1) {
      await seedAttempt(question.id, index < 45);
    }
    await testDb.db.insert(testDbSchema.mockExamsTable).values({
      userId: USER_ID,
      title: 'Simulado',
      board: 'FGV',
      career: 'Direito',
      totalQuestions: 10,
      correctCount: 8,
      wrongCount: 2,
      netScore: 8,
      breakdownJson: [],
    });
    await testDb.db.insert(testDbSchema.pdfImportsTable).values({
      userId: USER_ID,
      title: 'Prova',
      fileName: 'prova.pdf',
      board: 'FGV',
      career: 'Direito',
      extractedCount: 10,
    });
    const { evaluateAchievements } = await import('../../src/server/gamification/evaluator.ts');

    await evaluateAchievements(USER_ID, { kind: 'mock_exam' }, testDb.db);

    const rows = await testDb.db
      .select({ badgeKey: testDbSchema.achievementsTable.badgeKey })
      .from(testDbSchema.achievementsTable)
      .where(eq(testDbSchema.achievementsTable.userId, USER_ID));
    const keys = rows.map((row) => row.badgeKey);
    expect(keys).toEqual(
      expect.arrayContaining(['streak_30', 'accuracy_90', 'simulado_finisher', 'pdf_creator']),
    );
  });

  it('premia o autor do tópico por upvotes, nunca quem curtiu', async () => {
    await testDb.db.insert(testDbSchema.forumPostsTable).values({
      userId: USER_ID,
      subject: 'Direito Constitucional',
      title: 'Dúvida',
      body: 'Corpo',
      authorName: 'Autor',
      upvotes: 6,
    });
    const { evaluateAchievements } = await import('../../src/server/gamification/evaluator.ts');

    await evaluateAchievements(
      OTHER_USER_ID,
      { kind: 'forum_upvote', authorId: USER_ID },
      testDb.db,
    );

    const otherRows = await testDb.db
      .select()
      .from(testDbSchema.achievementsTable)
      .where(eq(testDbSchema.achievementsTable.userId, OTHER_USER_ID));
    expect(otherRows).toHaveLength(0);

    await evaluateAchievements(USER_ID, { kind: 'forum_upvote', authorId: USER_ID }, testDb.db);
    const authorRows = await testDb.db
      .select({ badgeKey: testDbSchema.achievementsTable.badgeKey })
      .from(testDbSchema.achievementsTable)
      .where(eq(testDbSchema.achievementsTable.userId, USER_ID));
    expect(authorRows.map((row) => row.badgeKey)).toContain('forum_help');
  });
});
