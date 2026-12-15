import fs from 'node:fs';
import dotenv from 'dotenv';
import pg from 'pg';
import { describe, expect, it } from 'vitest';

/**
 * Guarda de deriva de schema para o banco de desenvolvimento.
 *
 * Os testes com PGlite sempre aplicam as migrações e, por isso, não detectam
 * um banco local parado na 0002 — foi exatamente essa divergência que derrubou
 * `GET /questions` e `GET /questions/review-queue` com `column "origin" does
 * not exist`. A checagem é somente leitura, nunca imprime a URL e roda apenas
 * quando há um banco configurado (`E2E_DATABASE_URL`, `DATABASE_URL` do
 * ambiente ou `.env`).
 */
const envFile = fs.existsSync('.env')
  ? dotenv.parse(fs.readFileSync('.env', 'utf8'))
  : ({} as Record<string, string>);
const connectionString =
  process.env.E2E_DATABASE_URL || process.env.DATABASE_URL || envFile.DATABASE_URL;

const describeDb = describe.skipIf(!connectionString);

const migrationHint =
  'banco desatualizado: rode `npx drizzle-kit migrate` antes de testar as páginas de questões';

async function canConnect(url: string): Promise<boolean> {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 1500 });
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

/** Projeção exata de `pgQueryQuestions` ao paginar, incluindo `created_at::text`. */
const paginatedColumns = [
  'id',
  'code',
  'board',
  'career',
  'subject',
  'topic',
  'organ',
  'year',
  'difficulty',
  'question_type',
  'statement',
  'options_json',
  'correct_option',
  'commentary',
  'source_type',
  'origin',
  'source_kind',
  'status',
  'answer_origin',
  'answer_confidence',
  'answer_approved_by',
  'answer_approved_at',
  'ai_suggestion',
  'warnings',
  'canonical_key',
  'version',
  'batch_id',
  'pdf_import_id',
  'created_by_user_id',
  'created_at',
  'updated_at',
];

describeDb('contrato de schema do banco de desenvolvimento', () => {
  it('tem a migração 0003 aplicada para as páginas de questões', async () => {
    if (!(await canConnect(connectionString!))) {
      // Banco configurado mas indisponível (ex.: Postgres local parado).
      // A guarda só é assertiva quando o banco está acessível.
      return;
    }
    const pool = new pg.Pool({ connectionString });
    try {
      const columns = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'questions'`,
      );
      const presentColumns = new Set(columns.rows.map((row) => row.column_name));
      const requiredColumns = [
        'origin',
        'source_kind',
        'status',
        'answer_origin',
        'answer_confidence',
        'answer_approved_by',
        'answer_approved_at',
        'ai_suggestion',
        'warnings',
        'canonical_key',
        'version',
        'batch_id',
        'search_vector',
      ];
      expect(
        requiredColumns.filter((column) => !presentColumns.has(column)),
        migrationHint,
      ).toEqual([]);

      const tables = await pool.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public'`,
      );
      const presentTables = new Set(tables.rows.map((row) => row.table_name));
      const requiredTables = [
        'question_batches',
        'question_sources',
        'question_raw_items',
        'question_duplicates',
        'question_reviews',
        'question_revisions',
        'user_question_state',
        // Migration 0005_schema_sync_provider_apps_and_scrape_sources
        'scrape_sources',
      ];
      expect(
        requiredTables.filter((table) => !presentTables.has(table)),
        migrationHint,
      ).toEqual([]);

      // Colunas adicionadas pela migration 0005 (preset/applications em ai_providers)
      const providerColumns = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'ai_providers'`,
      );
      const presentProviderColumns = new Set(providerColumns.rows.map((row) => row.column_name));
      expect(
        ['preset', 'applications'].filter((column) => !presentProviderColumns.has(column)),
        migrationHint,
      ).toEqual([]);

      const indexes = await pool.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`,
      );
      const presentIndexes = new Set(indexes.rows.map((row) => row.indexname));
      expect(
        ['questions_search_idx', 'questions_canonical_key_idx'].filter(
          (index) => !presentIndexes.has(index),
        ),
        migrationHint,
      ).toEqual([]);

      // Mesma projeção/ordenação de `pgQueryQuestions`; os termos do ORDER BY
      // são qualificados porque Drizzle qualifica as colunas na query real.
      await pool.query(
        `SELECT ${paginatedColumns.map((column) => `"${column}"`).join(', ')}, "created_at"::text
         FROM "questions"
         ORDER BY "questions"."created_at" DESC, "questions"."id" DESC LIMIT $1`,
        [1],
      );
    } finally {
      await pool.end();
    }
  });
});
