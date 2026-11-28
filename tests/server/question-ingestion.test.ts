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
const { pgEnsureQuestionBatch } = await import(
  '../../src/server/repositories/question-curation.ts'
);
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

  it('normaliza e limita answerConfidence vindo da IA', async () => {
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
});
