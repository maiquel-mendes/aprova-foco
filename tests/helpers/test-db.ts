import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../../src/server/db/schema.ts';

interface DrizzleJournal {
  entries: { tag: string }[];
}

const journalPath = fileURLToPath(new URL('../../drizzle/meta/_journal.json', import.meta.url));
const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as DrizzleJournal;

/** Migrações na ordem do journal: trocar o nome de um SQL não pode quebrar os testes. */
const migrationPaths = journal.entries.map((entry) =>
  fileURLToPath(new URL(`../../drizzle/${entry.tag}.sql`, import.meta.url)),
);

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
