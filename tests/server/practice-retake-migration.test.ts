import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';

const LEGACY_USER_ID = '55555555-5555-4555-8555-555555555555';

function migrationPath(file: string) {
  return fileURLToPath(new URL(`../../drizzle/${file}`, import.meta.url));
}

describe('migração 0004 — refazer questão como treino', () => {
  it('marca tentativas antigas pontuáveis como já creditadas', async () => {
    const pg = await PGlite.create();
    try {
      for (const file of [
        '0000_init.sql',
        '0001_ai_providers.sql',
        '0002_provider_key_ciphertext.sql',
        '0003_question_scale.sql',
      ]) {
        await pg.exec(fs.readFileSync(migrationPath(file), 'utf8'));
      }

      const schema = await import('../../src/server/db/schema.ts');
      const legacyDb = drizzle(pg, { schema });
      await legacyDb.insert(schema.usersTable).values({
        id: LEGACY_USER_ID,
        email: 'legado@example.test',
        xp: 25,
      });
      const [question] = await legacyDb
        .insert(schema.questionsTable)
        .values({
          code: 'Q-LEGADO',
          board: 'FGV',
          career: 'Direito',
          subject: 'Direito Constitucional',
          topic: 'Direitos fundamentais',
          organ: 'FGV',
          year: 2025,
          difficulty: 'Média',
          statement: 'Questão legada já respondida.',
          optionsJson: [
            { key: 'A', text: 'Correta' },
            { key: 'B', text: 'Incorreta' },
          ],
          correctOption: 'A',
          commentary: 'Comentário.',
          status: 'approved',
          answerOrigin: 'answer_key',
        })
        .returning();
      // SQL cru: as colunas de 0004 ainda não existem no banco legado.
      await pg.query(
        `insert into "question_attempts"
          ("user_id", "question_id", "subject", "topic", "board", "selected_option", "is_correct", "time_spent_sec", "is_bookmarked", "created_at")
          values ($1, $2, $3, $4, $5, $6, $7, 30, false, now())`,
        [LEGACY_USER_ID, question.id, question.subject, question.topic, question.board, 'A', true],
      );

      await pg.exec(fs.readFileSync(migrationPath('0004_practice_retake.sql'), 'utf8'));

      const result = await pg.query<{ xp_earned: number; is_current: boolean }>(
        'select "xp_earned", "is_current" from "question_attempts" where "user_id" = $1',
        [LEGACY_USER_ID],
      );
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].xp_earned).toBe(25);
      expect(result.rows[0].is_current).toBe(true);
    } finally {
      await pg.close();
    }
  }, 30_000);
});
