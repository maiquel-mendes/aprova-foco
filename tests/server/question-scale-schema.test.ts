import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../helpers/test-db.ts';

const testDb = await createTestDb();

const questionInput = (code: string, canonicalKey?: string) => ({
  code,
  board: 'TRF1',
  career: 'Direito',
  subject: 'Direito Constitucional',
  topic: 'Direitos fundamentais',
  organ: 'TRF1',
  year: 2025,
  difficulty: 'Média',
  questionType: 'multiple_choice',
  statement: 'Sobre os direitos fundamentais, assinale a alternativa correta.',
  optionsJson: [
    { key: 'A', text: 'Primeira' },
    { key: 'B', text: 'Segunda' },
  ],
  correctOption: 'A',
  commentary: 'Comentário sobre direitos fundamentais.',
  sourceType: 'curated',
  canonicalKey,
});

describe('schema escalável de questões em PGlite', () => {
  beforeEach(async () => {
    await testDb.reset();
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('mantém a coluna gerada e o índice GIN apenas na migração SQL', () => {
    const migration = fs.readFileSync(
      fileURLToPath(new URL('../../drizzle/0003_question_scale.sql', import.meta.url)),
      'utf8',
    );
    expect(migration).toMatch(/"search_vector" tsvector\s+GENERATED ALWAYS AS/);
    expect(migration).toMatch(/USING gin \("search_vector"\)/);

    const schemaSource = fs.readFileSync(
      fileURLToPath(new URL('../../src/server/db/schema.ts', import.meta.url)),
      'utf8',
    );
    expect(schemaSource).toMatch(/criados apenas em `drizzle\/0003_question_scale\.sql`/);
  });

  it('mantém chave canônica única para evitar duplicatas no banco', async () => {
    const { db, pg } = testDb;
    const [user] = await db
      .insert((await import('../../src/server/db/schema.ts')).usersTable)
      .values({ email: 'curador@example.test' })
      .returning();
    const schema = await import('../../src/server/db/schema.ts');

    await db.insert(schema.questionsTable).values({
      ...questionInput('Q-1', 'hash-unico'),
      createdByUserId: user.id,
    });

    await expect(
      db.insert(schema.questionsTable).values({
        ...questionInput('Q-2', 'hash-unico'),
        createdByUserId: user.id,
      }),
    ).rejects.toThrow();

    const hits = await pg.query(
      "SELECT code FROM questions WHERE search_vector @@ websearch_to_tsquery('portuguese', 'direitos fundamentais')",
    );
    expect(hits.rows).toHaveLength(1);
    expect((hits.rows[0] as { code: string }).code).toBe('Q-1');
  });

  it('consolida estado do aluno por par (usuário, questão)', async () => {
    const schema = await import('../../src/server/db/schema.ts');
    const { db } = testDb;
    const [user] = await db
      .insert(schema.usersTable)
      .values({ email: 'aluno@example.test' })
      .returning();
    const [question] = await db
      .insert(schema.questionsTable)
      .values(questionInput('Q-3'))
      .returning();

    await db.insert(schema.userQuestionStateTable).values({
      userId: user.id,
      questionId: question.id,
      isCorrect: false,
      isBookmarked: true,
    });
    await db
      .insert(schema.userQuestionStateTable)
      .values({
        userId: user.id,
        questionId: question.id,
        isCorrect: true,
        isBookmarked: false,
        attemptCount: 1,
      })
      .onConflictDoUpdate({
        target: [schema.userQuestionStateTable.userId, schema.userQuestionStateTable.questionId],
        set: { isCorrect: true, attemptCount: 2 },
      });

    const rows = await db.select().from(schema.userQuestionStateTable);
    expect(rows).toHaveLength(1);
    expect(rows[0].isCorrect).toBe(true);
    expect(rows[0].attemptCount).toBe(2);
  });
});
