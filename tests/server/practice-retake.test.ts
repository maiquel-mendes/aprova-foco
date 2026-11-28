import { and, eq } from 'drizzle-orm';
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
const {
  pgFindQuestionById,
  pgQueryQuestions,
  pgResetQuestionAnswer,
  pgSubmitAttempt,
  pgSubmitMockExam,
} = await import('../../src/server/repositories/postgres.ts');

const USER_ID = '44444444-4444-4444-8444-444444444444';

async function seedQuestion(code: string) {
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
      status: 'approved',
      answerOrigin: 'answer_key',
    })
    .returning();
  return question!;
}

async function submit(questionId: string, selectedOption: string, isBookmarked?: boolean) {
  return pgSubmitAttempt(USER_ID, {
    questionId,
    selectedOption,
    timeSpentSec: 30,
    profileId: null,
    ...(isBookmarked === undefined ? {} : { isBookmarked }),
  });
}

async function getUser() {
  const [user] = await testDb.db
    .select()
    .from(schema.usersTable)
    .where(eq(schema.usersTable.id, USER_ID));
  return user!;
}

async function getAttempts(questionId: string) {
  return testDb.db
    .select()
    .from(schema.questionAttemptsTable)
    .where(
      and(
        eq(schema.questionAttemptsTable.userId, USER_ID),
        eq(schema.questionAttemptsTable.questionId, questionId),
      ),
    );
}

describe('refazer questão como treino (ADR-0012)', () => {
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

  it('credita XP apenas na primeira tentativa da questão', async () => {
    const question = await seedQuestion('Q-XP');

    const first = await submit(question.id, 'A');
    expect(first.scored).toBe(true);
    expect(first.xpEarned).toBe(25);
    expect((await getUser()).xp).toBe(25);

    const second = await submit(question.id, 'B');
    expect(second.scored).toBe(false);
    expect(second.xpEarned).toBe(0);
    expect((await getUser()).xp).toBe(25);

    const attempts = await getAttempts(question.id);
    expect(attempts).toHaveLength(2);
    expect(attempts.map((attempt) => attempt.xpEarned)).toEqual([25, 0]);
    expect(attempts.map((attempt) => attempt.isPractice)).toEqual([false, true]);
    expect(attempts.map((attempt) => attempt.isCurrent)).toEqual([false, true]);
  });

  it('reset não permite XP mesmo se a resposta anterior não pontuou', async () => {
    const [question] = await testDb.db
      .insert(schema.questionsTable)
      .values({
        code: 'Q-IA',
        board: 'FGV',
        career: 'Direito',
        subject: 'Direito Constitucional',
        topic: 'Direitos fundamentais',
        organ: 'FGV',
        year: 2025,
        difficulty: 'Média',
        statement: 'Questão com resposta inferida ainda não aprovada.',
        optionsJson: [
          { key: 'A', text: 'Correta' },
          { key: 'B', text: 'Incorreta' },
        ],
        correctOption: 'A',
        commentary: 'Comentário.',
        status: 'approved',
        answerOrigin: 'ai_inferred',
        answerApprovedBy: null,
      })
      .returning();
    expect(question).toBeDefined();

    const first = await pgSubmitAttempt(
      USER_ID,
      { questionId: question!.id, selectedOption: 'A', timeSpentSec: 20 },
      'editor',
    );
    expect(first.scored).toBe(false);
    expect((await getUser()).xp).toBe(0);

    await pgResetQuestionAnswer(USER_ID, question!.id, 'editor');
    await testDb.db
      .update(schema.questionsTable)
      .set({ answerApprovedBy: USER_ID })
      .where(eq(schema.questionsTable.id, question!.id));

    const retake = await pgSubmitAttempt(
      USER_ID,
      { questionId: question!.id, selectedOption: 'A', timeSpentSec: 20 },
      'editor',
    );
    expect(retake.scored).toBe(false);
    expect(retake.xpEarned).toBe(0);
    expect((await getUser()).xp).toBe(0);

    const attempts = await getAttempts(question!.id);
    expect(attempts.map((attempt) => attempt.isPractice)).toEqual([false, true]);
  });

  it('reset devolve a questão para não respondida e preserva histórico e bookmark', async () => {
    const question = await seedQuestion('Q-RESET');
    await submit(question.id, 'B', true);

    await pgResetQuestionAnswer(USER_ID, question.id);

    const unanswered = await pgQueryQuestions(USER_ID, { status: 'unanswered', limitCount: 10 });
    expect(unanswered.questions.map((item) => item.code)).toContain('Q-RESET');

    const correct = await pgQueryQuestions(USER_ID, { status: 'correct', limitCount: 10 });
    expect(correct.questions.map((item) => item.code)).not.toContain('Q-RESET');

    const detail = await pgFindQuestionById(question.id, USER_ID);
    expect(detail?.userAttempt).toBeNull();
    expect(detail?.isBookmarked).toBe(true);

    const attempts = await getAttempts(question.id);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.isCurrent).toBe(false);

    const retake = await submit(question.id, 'A');
    expect(retake.scored).toBe(false);
    expect(retake.xpEarned).toBe(0);
    expect((await getUser()).xp).toBe(10);

    const [stateRow] = await testDb.db
      .select()
      .from(schema.userQuestionStateTable)
      .where(
        and(
          eq(schema.userQuestionStateTable.userId, USER_ID),
          eq(schema.userQuestionStateTable.questionId, question.id),
        ),
      );
    expect(stateRow!.isReset).toBe(false);
    expect(stateRow!.isBookmarked).toBe(true);

    const afterRetake = await getAttempts(question.id);
    expect(afterRetake.map((attempt) => attempt.isCurrent)).toEqual([false, true]);
    expect(afterRetake.map((attempt) => attempt.xpEarned)).toEqual([10, 0]);
  });

  it('reset repetido é idempotente e não cria tentativas', async () => {
    const question = await seedQuestion('Q-IDEMPOTENT');
    await submit(question.id, 'A');

    await pgResetQuestionAnswer(USER_ID, question.id);
    await pgResetQuestionAnswer(USER_ID, question.id);

    expect(await getAttempts(question.id)).toHaveLength(1);
    expect((await getUser()).xp).toBe(25);
  });

  it('nega reset de item em curadoria ao aluno', async () => {
    const [question] = await testDb.db
      .insert(schema.questionsTable)
      .values({
        code: 'Q-DRAFT',
        board: 'FGV',
        career: 'Direito',
        subject: 'Direito Constitucional',
        topic: 'Direitos fundamentais',
        organ: 'FGV',
        year: 2025,
        difficulty: 'Média',
        statement: 'Questão em curadoria.',
        optionsJson: [
          { key: 'A', text: 'Correta' },
          { key: 'B', text: 'Incorreta' },
        ],
        correctOption: 'A',
        commentary: 'Comentário.',
        status: 'in_review',
        answerOrigin: 'answer_key',
      })
      .returning();
    expect(question).toBeDefined();

    await expect(pgResetQuestionAnswer(USER_ID, question!.id)).rejects.toThrow(/não encontrada/);
  });

  it('simulado após reset limpa is_reset e mantém uma única tentativa corrente', async () => {
    const question = await seedQuestion('Q-SIM');
    await submit(question.id, 'B');
    await pgResetQuestionAnswer(USER_ID, question.id);

    const detailAfterReset = await pgFindQuestionById(question.id, USER_ID);
    expect(detailAfterReset?.userAttempt).toBeNull();

    const runExam = (selectedOption: string) =>
      pgSubmitMockExam(USER_ID, {
        title: 'Simulado de treino',
        board: 'FGV',
        career: 'Direito',
        durationMinutes: 20,
        elapsedSeconds: 60,
        cebraspePenalty: false,
        questionIds: [question.id],
        answers: { [question.id]: selectedOption },
      });

    await runExam('A');

    const detailAfterExam = await pgFindQuestionById(question.id, USER_ID);
    expect(detailAfterExam?.userAttempt?.selectedOption).toBe('A');
    expect(
      (await pgQueryQuestions(USER_ID, { status: 'unanswered' })).questions,
    ).not.toContainEqual(expect.objectContaining({ code: 'Q-SIM' }));

    await runExam('B');

    const attempts = await getAttempts(question.id);
    expect(attempts).toHaveLength(3);
    expect(attempts.filter((attempt) => attempt.isCurrent)).toHaveLength(1);
    expect(attempts[2]!.isCurrent).toBe(true);
    expect(
      attempts.slice(1).every((attempt) => !attempt.isPractice && attempt.xpEarned === 0),
    ).toBe(true);

    const [stateRow] = await testDb.db
      .select()
      .from(schema.userQuestionStateTable)
      .where(
        and(
          eq(schema.userQuestionStateTable.userId, USER_ID),
          eq(schema.userQuestionStateTable.questionId, question.id),
        ),
      );
    expect(stateRow!.isReset).toBe(false);
    expect((await getUser()).xp).toBe(210);
  });
});
