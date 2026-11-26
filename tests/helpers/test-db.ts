import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import * as schema from '../../src/server/db/schema.ts';

const migrationPath = fileURLToPath(new URL('../../drizzle/0000_init.sql', import.meta.url));

/**
 * Banco Postgres em memória para testes: motor real, sem servidor, rede ou secrets.
 * Cada chamada devolve uma instância isolada.
 */
export async function createTestDb() {
  const pg = await PGlite.create();
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await pg.exec(migration);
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
