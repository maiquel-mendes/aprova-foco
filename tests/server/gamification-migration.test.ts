import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const LEGACY_USER_ID = '66666666-6666-4666-8666-666666666666';
const UNLOCKED_AT = '2026-01-15T12:00:00.000Z';

function migrationPath(file: string) {
  return fileURLToPath(new URL(`../../drizzle/${file}`, import.meta.url));
}

describe('migração 0006 — medalhas ilustradas', () => {
  it('adiciona apenas três colunas aditivas e preserva o desbloqueio legado', async () => {
    const sql = fs.readFileSync(migrationPath('0006_gamification_medals.sql'), 'utf8');
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(3);
    expect(sql).not.toMatch(/CREATE TABLE|DROP TABLE|UPDATE /i);
    expect(sql).toContain('"progress" integer DEFAULT 0 NOT NULL');
    expect(sql).toContain('"pinned" boolean DEFAULT false NOT NULL');
    expect(sql).toContain('"seen_at" timestamp with time zone');

    const pg = await PGlite.create();
    try {
      for (const file of [
        '0000_init.sql',
        '0001_ai_providers.sql',
        '0002_provider_key_ciphertext.sql',
        '0003_question_scale.sql',
        '0004_practice_retake.sql',
        '0005_schema_sync_provider_apps_and_scrape_sources.sql',
      ]) {
        await pg.exec(fs.readFileSync(migrationPath(file), 'utf8'));
      }

      await pg.query('insert into "users" ("id", "email", "xp") values ($1, $2, $3)', [
        LEGACY_USER_ID,
        'medalhas-legadas@example.test',
        125,
      ]);
      await pg.query(
        `insert into "achievements"
          ("user_id", "badge_key", "title", "description", "unlocked_at")
          values ($1, $2, $3, $4, $5)`,
        [LEGACY_USER_ID, 'streak_3', 'Constância Inabalável', 'Snapshot antigo', UNLOCKED_AT],
      );

      await pg.exec(fs.readFileSync(migrationPath('0006_gamification_medals.sql'), 'utf8'));

      const result = await pg.query<{
        badge_key: string;
        title: string;
        description: string;
        unlocked_at: string;
        progress: number;
        pinned: boolean;
        seen_at: string | null;
      }>(
        `select "badge_key", "title", "description", "unlocked_at", "progress", "pinned", "seen_at"
          from "achievements" where "user_id" = $1`,
        [LEGACY_USER_ID],
      );
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toMatchObject({
        badge_key: 'streak_3',
        title: 'Constância Inabalável',
        description: 'Snapshot antigo',
        progress: 0,
        pinned: false,
        seen_at: null,
      });
      expect(new Date(result.rows[0]!.unlocked_at).toISOString()).toBe(UNLOCKED_AT);
    } finally {
      await pg.close();
    }
  }, 30_000);
});
