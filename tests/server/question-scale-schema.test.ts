import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { normalizeSearchText } from '../../src/server/questions/curation.ts';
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

  it('mantém o mesmo mapa de acentos em migração, runtime e documentação', () => {
    const read = (relative: string) =>
      fs.readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
    const sources = [
      read('../../drizzle/0003_question_scale.sql'),
      read('../../src/server/questions/curation.ts'),
      read('../../docs/search-and-indexing.md'),
      read('../../docs/data-model.md'),
    ];
    const targets = sources.map((source) => source.match(/aaaaeeeiiioooouuucAAAAEEEIIIOOOOUUUC/));
    expect(targets.every(Boolean)).toBe(true);
    expect(normalizeSearchText('áàâãéèêíìîóòôõúùûç')).toBe('aaaaeeeiiioooouuuc');
    expect(normalizeSearchText('ÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ')).toBe('AAAAEEEIIIOOOOUUUC');
  });

  it('mantém chave canônica única para evitar duplicatas no banco', async () => {
    const { db, pg } = testDb;
    const [user] = await db
      .insert((await import('../../src/server/db/schema.ts')).usersTable)
      .values({ email: 'curador@example.test' })
      .returning();
    expect(user).toBeDefined();
    const schema = await import('../../src/server/db/schema.ts');

    await db.insert(schema.questionsTable).values({
      ...questionInput('Q-1', 'hash-unico'),
      createdByUserId: user!.id,
    });

    await expect(
      db.insert(schema.questionsTable).values({
        ...questionInput('Q-2', 'hash-unico'),
        createdByUserId: user!.id,
      }),
    ).rejects.toThrow();

    const hits = await pg.query(
      "SELECT code FROM questions WHERE search_vector @@ websearch_to_tsquery('portuguese', 'direitos fundamentais')",
    );
    expect(hits.rows).toHaveLength(1);
    expect((hits.rows[0] as { code: string }).code).toBe('Q-1');
  });

  it('encontra termos acentuados com busca sem acento (TS e SQL alinhados)', async () => {
    const { db, pg } = testDb;
    const schema = await import('../../src/server/db/schema.ts');
    await db.insert(schema.questionsTable).values({
      ...questionInput('Q-ACI', 'hash-acento'),
      statement: 'A ação tramita no órgão com índice e direção.',
    });

    for (const term of [
      'ação',
      'acao',
      'órgão',
      'orgao',
      'índice',
      'indice',
      'direção',
      'direcao',
    ]) {
      const hits = await pg.query(
        `SELECT code FROM questions WHERE search_vector @@ websearch_to_tsquery('portuguese', $1)`,
        [normalizeSearchText(term)],
      );
      expect(hits.rows, `termo: ${term}`).toHaveLength(1);
      expect((hits.rows[0] as { code: string }).code).toBe('Q-ACI');
    }
  });

  it('faz backfill do histórico de attempts ao aplicar a migração 0003', async () => {
    const legacy = await PGlite.create();
    const sqlFile = (name: string) =>
      fs.readFileSync(fileURLToPath(new URL(`../../drizzle/${name}`, import.meta.url)), 'utf8');
    for (const name of [
      '0000_init.sql',
      '0001_ai_providers.sql',
      '0002_provider_key_ciphertext.sql',
    ]) {
      await legacy.exec(sqlFile(name));
    }

    await legacy.query(
      `INSERT INTO users (id, email) VALUES ('44444444-4444-4444-8444-444444444444', 'legado@example.test')`,
    );
    await legacy.query(
      `INSERT INTO questions (
         id, code, board, career, subject, topic, organ, year, difficulty,
         statement, options_json, correct_option, commentary
       ) VALUES (
         '55555555-5555-4555-8555-555555555555', 'Q-LEGADO', 'FGV', 'Direito',
         'Direito Constitucional', 'Direitos fundamentais', 'FGV', 2025, 'Média',
         'Enunciado legado.', '[{"key":"A","text":"A"},{"key":"B","text":"B"}]'::jsonb,
         'A', 'Comentário.'
       )`,
    );
    await legacy.query(
      `INSERT INTO question_attempts (
         user_id, question_id, subject, topic, board, selected_option, is_correct,
         is_bookmarked, created_at
       ) VALUES
         ('44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555',
          'Direito Constitucional', 'Direitos fundamentais', 'FGV', 'B', false, true,
          '2026-01-01 10:00:00+00'),
         ('44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555',
          'Direito Constitucional', 'Direitos fundamentais', 'FGV', 'A', true, false,
          '2026-01-02 10:00:00+00')`,
    );

    await legacy.exec(sqlFile('0003_question_scale.sql'));
    const result = await legacy.query<{
      is_correct: boolean;
      is_bookmarked: boolean;
      attempt_count: number;
      last_selected_option: string;
    }>(`SELECT * FROM user_question_state`);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      is_correct: true,
      is_bookmarked: true,
      attempt_count: 2,
      last_selected_option: 'A',
    });
    await legacy.close();
  }, 30_000);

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
      userId: user!.id,
      questionId: question!.id,
      isCorrect: false,
      isBookmarked: true,
    });
    await db
      .insert(schema.userQuestionStateTable)
      .values({
        userId: user!.id,
        questionId: question!.id,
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
    expect(rows[0]!.isCorrect).toBe(true);
    expect(rows[0]!.attemptCount).toBe(2);
  });
});
