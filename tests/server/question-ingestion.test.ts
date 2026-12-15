import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  db: null as any,
}));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
}));

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { pgDetectDuplicateCandidates, pgEnsureQuestionBatch, pgListDuplicateCandidates } =
  await import('../../src/server/repositories/question-curation.ts');
const { pgCommitPdfQuestions, pgSaveScrapedQuestions } = await import(
  '../../src/server/repositories/postgres.ts'
);

describe('ingestão idempotente de origem e lote', () => {
  beforeEach(async () => {
    await testDb.reset();
  });

  afterAll(async () => {
    await testDb.close();
  });

  async function seedUser() {
    const [user] = await testDb.db
      .insert(schema.usersTable)
      .values({ email: 'ingest@example.test' })
      .returning();
    return user!;
  }

  it('reaproveita origem e lote sem falhar no ON CONFLICT do índice parcial', async () => {
    const user = await seedUser();
    const input = {
      sourceType: 'scrape' as const,
      fileHash: 'hash-origem',
      fileName: 'https://portal.example.test/prova',
      title: 'Prova oficial',
      board: 'Cebraspe',
      career: 'Tribunais',
      year: 2025,
      origin: 'official_exam',
      sourceKind: 'concurso',
      requestedCount: 1,
      createdBy: user.id,
    };

    const first = await pgEnsureQuestionBatch(input);
    const second = await pgEnsureQuestionBatch(input);

    expect(second.id).toBe(first.id);
    const sources = await testDb.db.select().from(schema.questionSourcesTable);
    expect(sources).toHaveLength(1);
    expect(sources[0]?.id).toBeTruthy();
    const batches = await testDb.db.select().from(schema.questionBatchesTable);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.sourceId).toBe(sources[0]?.id);
  });

  it('importa scrape uma vez e reenvio não duplica questões', async () => {
    const user = await seedUser();
    const payload = {
      sourceName: 'Portal Oficial',
      sourceUrl: 'https://portal.example.test/provas',
      board: 'Cebraspe',
      career: 'Tribunais',
      summary: 'Caderno oficial',
      questions: [
        {
          subject: 'Direito Constitucional',
          topic: 'Direitos fundamentais',
          organ: 'CEBRASPE',
          difficulty: 'Média',
          questionType: 'multiple_choice' as const,
          statement: 'Sobre os direitos fundamentais, assinale a alternativa correta.',
          options: [
            { key: 'A', text: 'Correta' },
            { key: 'B', text: 'Incorreta' },
          ],
          correctOption: 'A',
          commentary: 'Comentário de teste.',
        },
      ],
    };

    const first = await pgSaveScrapedQuestions(user.id, payload);
    const second = await pgSaveScrapedQuestions(user.id, payload);

    expect(first.insertedCount).toBe(1);
    expect(second.insertedCount).toBe(0);
    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows).toHaveLength(1);
  });

  it('persiste a confiança da IA na importação de PDF de doutrina', async () => {
    const user = await seedUser();
    const result = await pgCommitPdfQuestions(user.id, {
      title: 'Caderno de doutrina',
      fileName: 'doutrina.pdf',
      board: 'FGV',
      career: 'Direito',
      year: 2025,
      origin: 'doctrine',
      sourceKind: 'estudo',
      hasAnswerKey: false,
      items: [
        {
          subject: 'Direito Constitucional',
          topic: 'Direitos fundamentais',
          organ: 'FGV',
          difficulty: 'Média',
          questionType: 'multiple_choice',
          statement: 'Afirmação doutrinária sobre direitos fundamentais.',
          options: [
            { key: 'A', text: 'Correta' },
            { key: 'B', text: 'Incorreta' },
          ],
          correctOption: 'A',
          commentary: 'Comentário de teste.',
          aiSuggestion: 'A',
          answerConfidence: 0.72,
        },
      ],
    });

    expect(result.insertedCount).toBe(1);
    const [row] = await testDb.db.select().from(schema.questionsTable);
    expect(row!.answerConfidence).toBeCloseTo(0.72);
    expect(row!.answerOrigin).toBe('ai_inferred');
    expect(row!.warnings).toContain('NO_ANSWER_KEY');
  });

  it('normaliza e limita answerConfidence vindo da IA', { timeout: 15000 }, async () => {
    const { parsePdfExtractionPayload } = await import('../../src/server/gemini.ts');
    const payload = {
      questions: [
        {
          subject: 'Direito Constitucional',
          topic: 'Direitos fundamentais',
          organ: 'FGV',
          difficulty: 'Média',
          questionType: 'multiple_choice',
          sourceNumber: '1',
          statement: 'Enunciado sobre direitos fundamentais.',
          options: [
            { key: 'A', text: 'Correta' },
            { key: 'B', text: 'Incorreta' },
          ],
          correctOption: 'A',
          commentary: 'Comentário.',
          answerConfidence: -1,
        },
        {
          subject: 'Direito Constitucional',
          topic: 'Direitos fundamentais',
          organ: 'FGV',
          difficulty: 'Média',
          questionType: 'multiple_choice',
          sourceNumber: '2',
          statement: 'Outro enunciado sobre direitos fundamentais.',
          options: [
            { key: 'A', text: 'Correta' },
            { key: 'B', text: 'Incorreta' },
          ],
          correctOption: 'A',
          commentary: 'Comentário.',
          answerConfidence: 1.7,
        },
      ],
    };

    const result = parsePdfExtractionPayload(JSON.stringify(payload));
    expect(result.questions.map((q) => q.answerConfidence)).toEqual([0, 1]);
  });

  async function seedQuestion(user: { id: string }, code: string, statement: string) {
    const [row] = await testDb.db
      .insert(schema.questionsTable)
      .values({
        code,
        board: 'Cebraspe',
        career: 'Tribunais',
        subject: 'Direito Constitucional',
        topic: 'Direitos fundamentais',
        organ: 'CEBRASPE',
        year: 2025,
        difficulty: 'Média',
        statement,
        optionsJson: [
          { key: 'A', text: 'Correta' },
          { key: 'B', text: 'Incorreta' },
        ],
        correctOption: 'A',
        commentary: 'Comentário de teste.',
        createdByUserId: user.id,
      })
      .returning();
    return row!;
  }

  const originalStatement =
    'A dignidade da pessoa humana é fundamento da República Federativa do Brasil e orienta a interpretação de toda a ordem jurídica nacional, inclusive as normas de direito constitucional e administrativo.';

  it('enfileira paráfrase semântica para decisão humana', async () => {
    const user = await seedUser();
    const original = await seedQuestion(user, 'DUP-1', originalStatement);
    const paraphrase =
      'A dignidade da pessoa humana é o fundamento da República Federativa do Brasil e orienta a interpretação de toda a ordem jurídica nacional, inclusive as normas de direito constitucional e administrativo.';
    const candidate = await seedQuestion(user, 'DUP-2', paraphrase);

    const result = await pgDetectDuplicateCandidates({
      questionIds: [candidate.id],
      reviewerId: user.id,
      autoThreshold: 0.999,
    });

    expect(result.pending).toBe(1);
    expect(result.autoMerged).toBe(0);
    expect(result.pairs[0]).toMatchObject({
      questionId: original.id,
      candidateId: candidate.id,
      decision: 'pending',
    });
    expect(result.pairs[0]!.score).toBeGreaterThanOrEqual(0.85);
    const [listed] = await pgListDuplicateCandidates();
    expect(listed).toMatchObject({ questionCode: 'DUP-1', candidateCode: 'DUP-2' });
    expect(listed!.questionStatement).toBe(originalStatement);
    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows.find((row) => row.id === candidate.id)?.status).toBe('approved');
  });

  it('arquiva duplicata quase idêntica com auditoria', async () => {
    const user = await seedUser();
    const original = await seedQuestion(user, 'DUP-3', originalStatement);
    const nearDuplicate =
      'A dignidade da pessoa humana é fundamento da República Federativa do Brasil e orienta a interpretação de toda a ordem jurídica naciona, inclusive as normas de direito constitucional e administrativo.';
    const candidate = await seedQuestion(user, 'DUP-4', nearDuplicate);

    const result = await pgDetectDuplicateCandidates({
      questionIds: [candidate.id],
      reviewerId: user.id,
    });

    expect(result.autoMerged).toBe(1);
    expect(result.pending).toBe(0);
    expect(result.pairs[0]).toMatchObject({
      questionId: original.id,
      candidateId: candidate.id,
      decision: 'merge',
    });
    const rows = await testDb.db.select().from(schema.questionsTable);
    expect(rows.find((row) => row.id === candidate.id)?.status).toBe('archived');
    expect(rows.find((row) => row.id === original.id)?.status).toBe('approved');
    const reviews = await testDb.db.select().from(schema.questionReviewsTable);
    expect(
      reviews.filter(
        (review) => review.questionId === candidate.id && review.decision === 'duplicate_merge',
      ),
    ).toHaveLength(1);
  });
});
