import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PINNED_KEYS = ['streak_3', 'first_question', 'pdf_creator'];
const state = vi.hoisted(() => ({ db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
}));

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const {
  PinLimitError,
  PIN_LIMIT_MESSAGE,
  pgListGamificationAchievements,
  pgSetPinnedAchievements,
} = await import('../../src/server/gamification/service.ts');

beforeEach(async () => {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values({
    id: USER_ID,
    email: 'pin@example.test',
    streakDays: 7,
  });
  for (const badgeKey of [...PINNED_KEYS, 'simulado_finisher']) {
    await testDb.db.insert(schema.achievementsTable).values({
      userId: USER_ID,
      badgeKey,
      title: badgeKey,
      description: badgeKey,
    });
  }
});

afterAll(async () => {
  await testDb.close();
});

describe('fixação de medalhas', () => {
  it('lista o catálogo completo com progresso sob demanda e marca like sem gravar progresso', async () => {
    const first = await pgListGamificationAchievements(USER_ID);
    expect(first).toHaveLength(12);
    const streak3 = first.find((badge) => badge.badgeKey === 'streak_3');
    const streak30 = first.find((badge) => badge.badgeKey === 'streak_30');
    expect(streak3?.unlocked).toBe(true);
    expect(streak3?.isNew).toBe(true);
    expect(streak30?.unlocked).toBe(false);
    expect(streak30?.progress).toBe(7);
    expect(streak30?.target).toBe(30);

    const stored = await testDb.db
      .select({ progress: schema.achievementsTable.progress })
      .from(schema.achievementsTable)
      .where(eq(schema.achievementsTable.userId, USER_ID));
    expect(stored.every((row) => row.progress === 0)).toBe(true);

    const second = await pgListGamificationAchievements(USER_ID);
    expect(second.find((badge) => badge.badgeKey === 'streak_3')?.isNew).toBe(false);
  });

  it('fixa até 3 medalhas e rejeita a 4ª em pt-BR', async () => {
    const updated = await pgSetPinnedAchievements(USER_ID, PINNED_KEYS);
    expect(updated.filter((badge) => badge.pinned === true)).toHaveLength(3);

    await expect(
      pgSetPinnedAchievements(USER_ID, [...PINNED_KEYS, 'simulado_finisher']),
    ).rejects.toMatchObject({ name: 'PinLimitError', message: PIN_LIMIT_MESSAGE });

    const stored = await testDb.db
      .select({ badgeKey: schema.achievementsTable.badgeKey })
      .from(schema.achievementsTable)
      .where(eq(schema.achievementsTable.userId, USER_ID));
    expect(stored.filter((row) => PINNED_KEYS.includes(row.badgeKey))).toHaveLength(3);
    expect(PinLimitError).toBeDefined();
  });

  it('nunca fixa medalha bloqueada', async () => {
    await expect(pgSetPinnedAchievements(USER_ID, ['streak_30'])).rejects.toThrow(
      'Somente medalhas desbloqueadas podem ser fixadas.',
    );
  });

  it('serializa fixações concorrentes sem exceder o limite', async () => {
    await Promise.all([
      pgSetPinnedAchievements(USER_ID, ['streak_3', 'first_question']),
      pgSetPinnedAchievements(USER_ID, ['pdf_creator', 'simulado_finisher']),
    ]);

    const stored = await testDb.db
      .select({ pinned: schema.achievementsTable.pinned })
      .from(schema.achievementsTable)
      .where(eq(schema.achievementsTable.userId, USER_ID));
    expect(stored.filter((row) => row.pinned).length).toBeLessThanOrEqual(3);
  });
});
