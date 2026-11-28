import { eq } from 'drizzle-orm';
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
  commitDecision,
  pgApproveQuestionAnswer,
  pgDecideDuplicate,
  pgDecideQuestionReview,
  pgListDuplicateCandidates,
} = await import('../../src/server/repositories/question-curation.ts');

const AUTHOR_ID = '44444444-4444-4444-8444-444444444444';
const REVIEWER_ID = '55555555-5555-4555-8555-555555555555';

describe('decisões editoriais com lock otimista', () => {
  beforeEach(async () => {
    await testDb.reset();
    await testDb.db.insert(schema.usersTable).values([
      { id: AUTHOR_ID, email: 'autor@example.test' },
      { id: REVIEWER_ID, email: 'curador@example.test' },
    ]);
  });

  afterAll(async () => {
    await testDb.close();
  });

  async function seedQuestion(version = 3, code = 'Q-LOCK') {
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
        statement: 'Enunciado sobre direitos fundamentais.',
        optionsJson: [
          { key: 'A', text: 'Correta' },
          { key: 'B', text: 'Incorreta' },
        ],
        correctOption: 'A',
        commentary: 'Comentário.',
        sourceType: 'curated',
        status: 'in_review',
        answerOrigin: 'ai_inferred',
        version,
        createdByUserId: AUTHOR_ID,
      })
      .returning();
    return question!;
  }

  async function revisionsFor(questionId: string) {
    return testDb.db
      .select()
      .from(schema.questionRevisionsTable)
      .where(eq(schema.questionRevisionsTable.questionId, questionId));
  }

  it('avança versão e grava auditoria uma única vez', async () => {
    const question = await seedQuestion();
    expect(question).toBeDefined();
    const result = await pgApproveQuestionAnswer(question.id, REVIEWER_ID);

    expect(result.version).toBe(4);
    const [stored] = await testDb.db
      .select()
      .from(schema.questionsTable)
      .where(eq(schema.questionsTable.id, question.id));
    expect(stored!.version).toBe(4);
    expect(stored!.answerApprovedBy).toBe(REVIEWER_ID);
    expect((await revisionsFor(question.id)).map((row) => row.version)).toEqual([4]);
  });

  it('desfazer aprovação também avança a versão sem duplicar auditoria', async () => {
    const question = await seedQuestion();
    await pgApproveQuestionAnswer(question.id, REVIEWER_ID);
    const result = await pgDecideQuestionReview(question.id, REVIEWER_ID, 'in_review');

    expect(result).toMatchObject({ status: 'in_review', version: 5 });
    expect((await revisionsFor(question.id)).map((row) => row.version).sort()).toEqual([4, 5]);
  });

  it('decide duplicata pendente e arquiva o candidato no merge', async () => {
    const original = await seedQuestion(1, 'Q-DUP-1');
    const candidate = await seedQuestion(1, 'Q-DUP-2');
    const [duplicate] = await testDb.db
      .insert(schema.questionDuplicatesTable)
      .values({
        questionId: original.id,
        candidateId: candidate.id,
        score: 0.9,
      })
      .returning();

    expect((await pgListDuplicateCandidates()).map((row) => row.id)).toContain(duplicate!.id);
    await pgDecideDuplicate(duplicate!.id, REVIEWER_ID, 'merge');

    const [storedDuplicate] = await testDb.db
      .select()
      .from(schema.questionDuplicatesTable)
      .where(eq(schema.questionDuplicatesTable.id, duplicate!.id));
    expect(storedDuplicate!.decision).toBe('merge');
    expect(storedDuplicate!.decidedBy).toBe(REVIEWER_ID);

    const [storedCandidate] = await testDb.db
      .select()
      .from(schema.questionsTable)
      .where(eq(schema.questionsTable.id, candidate.id));
    expect(storedCandidate!.status).toBe('archived');
    expect(storedCandidate!.version).toBe(2);
    expect((await pgListDuplicateCandidates()).map((row) => row.id)).not.toContain(duplicate!.id);
  });

  it('não grava decisão se a versão mudou após a leitura', async () => {
    const question = await seedQuestion(3);
    await expect(
      commitDecision(state.db, question.id, REVIEWER_ID, 'answer_approved', undefined, 2, {
        status: 'approved',
      }),
    ).rejects.toThrow(/alterada por outro revisor/);

    const [stored] = await testDb.db
      .select()
      .from(schema.questionsTable)
      .where(eq(schema.questionsTable.id, question.id));
    expect(stored!.version).toBe(3);
    expect(stored!.status).toBe('in_review');
    expect(await revisionsFor(question.id)).toHaveLength(0);
  });
});
