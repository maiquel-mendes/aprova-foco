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
  pgFetchOfflinePack,
  pgFindQuestionById,
  pgQueryQuestions,
  pgSetQuestionBookmark,
  pgSubmitAttempt,
  pgSubmitMockExam,
} = await import('../../src/server/repositories/postgres.ts');

const USER_ID = '33333333-3333-4333-8333-333333333333';

async function seedQuestion(
  code: string,
  answerOrigin: string | null,
  approved: boolean,
  status = 'approved',
) {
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
      status,
      answerOrigin,
      answerApprovedBy: approved ? USER_ID : null,
    })
    .returning();
  return question!;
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

  it('não pontua tentativa isolada em questão fora do estado aprovado', async () => {
    const question = await seedQuestion('Q-REV', 'ai_inferred', false, 'in_review');

    const result = await pgSubmitAttempt(
      USER_ID,
      {
        questionId: question.id,
        selectedOption: 'A',
      },
      'editor',
    );

    expect(result.scored).toBe(false);
    expect(result.xpEarned).toBe(0);
    expect(result.user?.xp).toBe(0);
  });

  it('pagina por cursor sem perder linhas com microsegundos iguais', async () => {
    const questions = [];
    for (let i = 0; i < 5; i += 1) {
      questions.push(await seedQuestion(`Q-P${i}`, null, false));
    }
    for (const question of questions) {
      await testDb.pg.query(
        "UPDATE questions SET created_at = '2026-11-27 12:00:00.123456+00' WHERE id = $1",
        [question.id],
      );
    }

    const first = await pgQueryQuestions(USER_ID, {
      limitCount: 2,
      includeTotal: false,
      viewerRole: 'user',
    });
    expect(first.questions).toHaveLength(2);
    expect(first.total).toBe(0);
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toBeTruthy();

    const second = await pgQueryQuestions(USER_ID, {
      limitCount: 2,
      includeTotal: false,
      viewerRole: 'user',
      cursor: first.nextCursor!,
    });
    const third = await pgQueryQuestions(USER_ID, {
      limitCount: 2,
      includeTotal: false,
      viewerRole: 'user',
      cursor: second.nextCursor!,
    });

    const ids = [...first.questions, ...second.questions, ...third.questions].map((q) => q.id);
    expect(new Set(ids).size).toBe(5);
    expect(third.hasMore).toBe(false);
    expect(third.nextCursor).toBeNull();
  });

  it('persiste bookmark explícito sem tentativa e permite desfazer', async () => {
    const question = await seedQuestion('Q-BKM', 'answer_key', false);

    await pgSetQuestionBookmark(USER_ID, question.id, true);
    const marked = await pgQueryQuestions(USER_ID, { status: 'bookmarked' });
    expect(marked.questions.map((q) => q.id)).toEqual([question.id]);
    expect(marked.questions[0]!.isBookmarked).toBe(true);

    await pgSetQuestionBookmark(USER_ID, question.id, false);
    const unmarked = await pgQueryQuestions(USER_ID, { status: 'bookmarked' });
    expect(unmarked.questions).toHaveLength(0);
  });

  it('erro em simulado não transforma a questão em bookmark', async () => {
    const question = await seedQuestion('Q-SIM-BKM', 'answer_key', false);

    await pgSubmitMockExam(USER_ID, {
      title: 'Simulado de bookmark',
      board: 'FGV',
      career: 'Direito',
      durationMinutes: 30,
      elapsedSeconds: 30,
      cebraspePenalty: false,
      questionIds: [question.id],
      answers: { [question.id]: 'B' },
    });

    const filtered = await pgQueryQuestions(USER_ID, { status: 'bookmarked' });
    expect(filtered.questions).toHaveLength(0);
  });

  it('esconde questão em curadoria do aluno, mas não do editor', async () => {
    const question = await seedQuestion('Q-HIDDEN', 'ai_inferred', false, 'in_review');

    expect(await pgFindQuestionById(question.id, USER_ID, 'user')).toBeNull();
    expect(await pgFindQuestionById(question.id, USER_ID, 'editor')).toMatchObject({
      id: question.id,
    });
  });

  it('preserva bookmark persistido quando a resposta não informa o campo', async () => {
    const question = await seedQuestion('Q-KEEP-BKM', 'answer_key', false);
    await pgSetQuestionBookmark(USER_ID, question.id, true);

    await pgSubmitAttempt(USER_ID, {
      questionId: question.id,
      selectedOption: 'B',
    });

    const bookmarked = await pgQueryQuestions(USER_ID, { status: 'bookmarked' });
    expect(bookmarked.questions.map((q) => q.id)).toEqual([question.id]);
    const [attempt] = await testDb.db
      .select()
      .from(schema.questionAttemptsTable)
      .where(
        and(
          eq(schema.questionAttemptsTable.userId, USER_ID),
          eq(schema.questionAttemptsTable.questionId, question.id),
        ),
      );
    expect(attempt!.isBookmarked).toBe(true);
  });

  it('nega tentativa e bookmark em questão em curadoria para o aluno', async () => {
    const question = await seedQuestion('Q-LOCKED', 'ai_inferred', false, 'in_review');

    await expect(
      pgSubmitAttempt(USER_ID, { questionId: question.id, selectedOption: 'A' }, 'user'),
    ).rejects.toThrow(/não encontrada/);
    await expect(pgSetQuestionBookmark(USER_ID, question.id, true, 'user')).rejects.toThrow(
      /não encontrada/,
    );
    const attempts = await testDb.db.select().from(schema.questionAttemptsTable);
    expect(attempts).toHaveLength(0);
  });

  it('não expõe metadados internos de curadoria ao aluno', async () => {
    const question = await seedQuestion('Q-INTERNAL', 'ai_inferred', true);
    await testDb.db
      .update(schema.questionsTable)
      .set({
        answerConfidence: 0.42,
        aiSuggestion: 'B',
        answerApprovedBy: USER_ID,
      })
      .where(eq(schema.questionsTable.id, question.id));

    const student = await pgFindQuestionById(question.id, USER_ID, 'user');
    expect(student).not.toHaveProperty('answerConfidence');
    expect(student).not.toHaveProperty('aiSuggestion');
    expect(student).not.toHaveProperty('answerApprovedBy');

    const editor = await pgFindQuestionById(question.id, USER_ID, 'editor');
    expect(editor?.answerConfidence).toBe(0.42);
    expect(editor?.aiSuggestion).toBe('B');
  });
});
