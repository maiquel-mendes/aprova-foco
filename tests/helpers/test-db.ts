import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../../src/server/db/schema.ts';

const migrationPaths = [
  '0000_init.sql',
  '0001_ai_providers.sql',
  '0002_provider_key_ciphertext.sql',
  '0003_question_scale.sql',
  '0004_practice_retake.sql',
  '0005_ai_provider_preset_and_apps.sql',
].map((file) => fileURLToPath(new URL(`../../drizzle/${file}`, import.meta.url)));

/**
 * Banco Postgres em memória para testes: motor real, sem servidor, rede ou secrets.
 * Cada chamada devolve uma instância isolada, com todas as migrações aplicadas.
 */
export async function createTestDb() {
  const pg = await PGlite.create();
  for (const path of migrationPaths) {
    await pg.exec(fs.readFileSync(path, 'utf8'));
  }
  const db = drizzle(pg, { schema });

  return {
    db,
    pg,
    async reset() {
      const result = await pg.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      );
      const tables = result.rows.map((row) => `"${row.tablename}"`);
      if (tables.length > 0) {
        await pg.exec(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
      }
    },
    async close() {
      await pg.close();
    },
  };
}
