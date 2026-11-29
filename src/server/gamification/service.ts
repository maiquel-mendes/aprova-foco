import { eq, inArray, sql } from 'drizzle-orm';
import {
  ACHIEVEMENTS,
  getAchievementDefinition,
  getAchievementTarget,
  isAchievementBadgeKey,
} from '../../shared/gamification/catalog.ts';
import type { AchievementBadge } from '../../types.ts';
import { getPgDb } from '../db/client.ts';
import { achievementsTable } from '../db/schema.ts';
import {
  type AchievementExecutor,
  getAchievementStats,
  progressForDefinition,
} from './evaluator.ts';

export const PINNED_ACHIEVEMENT_LIMIT = 3;
export const PIN_LIMIT_MESSAGE = 'Você pode fixar no máximo 3 medalhas.';

export class PinLimitError extends Error {
  constructor() {
    super(PIN_LIMIT_MESSAGE);
    this.name = 'PinLimitError';
  }
}

/**
 * Álbum completo: o catálogo manda no texto e na ordem; o banco só guarda
 * desbloqueio, fixação e visualização. Progresso é calculado sob demanda.
 */
export async function pgListGamificationAchievements(
  userId: string,
  executor: AchievementExecutor = getPgDb(),
): Promise<AchievementBadge[]> {
  const stats = await getAchievementStats(userId, executor);
  const rows = (await executor
    .select()
    .from(achievementsTable)
    .where(eq(achievementsTable.userId, userId))) as (typeof achievementsTable.$inferSelect)[];
  const byKey = new Map(rows.map((row) => [row.badgeKey, row]));
  const unseenIds: string[] = [];

  const badges = ACHIEVEMENTS.map((definition) => {
    const row = byKey.get(definition.badgeKey);
    const unlocked = Boolean(row);
    const target = getAchievementTarget(definition.criterion);
    const isNew = unlocked && row?.seenAt === null;

    if (isNew && row) unseenIds.push(row.id);

    return {
      id: row?.id ?? definition.badgeKey,
      badgeKey: definition.badgeKey,
      title: definition.title,
      description: definition.description,
      unlockedAt: row?.unlockedAt.toISOString() ?? '',
      unlocked,
      progress: unlocked ? target : progressForDefinition(definition, stats),
      target,
      progressLabel: definition.progressLabel,
      criterionLabel: definition.criterionLabel,
      pinned: row?.pinned === true,
      seenAt: row?.seenAt?.toISOString() ?? null,
      isNew,
      rarity: definition.rarity,
      category: definition.category,
      glyph: definition.glyph,
    } satisfies AchievementBadge;
  });

  if (unseenIds.length > 0) {
    await executor
      .update(achievementsTable)
      .set({ seenAt: new Date() })
      .where(inArray(achievementsTable.id, unseenIds));
  }

  return badges;
}

/** Até 3 medalhas desbloqueadas, com lock transacional e 409 pt-BR na 4ª. */
export async function pgSetPinnedAchievements(
  userId: string,
  badgeKeys: readonly string[],
): Promise<AchievementBadge[]> {
  const uniqueKeys = [...new Set(badgeKeys)];
  if (uniqueKeys.length > PINNED_ACHIEVEMENT_LIMIT) throw new PinLimitError();
  if (uniqueKeys.some((key) => !isAchievementBadgeKey(key))) {
    throw new Error('Somente medalhas desbloqueadas podem ser fixadas.');
  }

  return getPgDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const rows = await tx
      .select({ id: achievementsTable.id, badgeKey: achievementsTable.badgeKey })
      .from(achievementsTable)
      .where(eq(achievementsTable.userId, userId));

    const allowed = rows.filter((row) => uniqueKeys.includes(row.badgeKey)).map((row) => row.id);
    if (allowed.length !== uniqueKeys.length) {
      throw new Error('Somente medalhas desbloqueadas podem ser fixadas.');
    }

    await tx
      .update(achievementsTable)
      .set({ pinned: false })
      .where(eq(achievementsTable.userId, userId));
    if (allowed.length > 0) {
      await tx
        .update(achievementsTable)
        .set({ pinned: true })
        .where(inArray(achievementsTable.id, allowed));
    }

    return pgListGamificationAchievements(userId, tx);
  });
}

/** Medalhas fixadas por um autor, para a vitrine da comunidade. */
export async function pgListPinnedAchievements(userId: string): Promise<AchievementBadge[]> {
  const db = getPgDb();
  const rows = await db
    .select()
    .from(achievementsTable)
    .where(eq(achievementsTable.userId, userId))
    .orderBy(achievementsTable.unlockedAt);
  return rows
    .filter((row) => row.pinned === true)
    .slice(0, PINNED_ACHIEVEMENT_LIMIT)
    .map((row) => {
      const definition = getAchievementDefinition(row.badgeKey);
      return {
        id: row.id,
        badgeKey: row.badgeKey,
        title: definition?.title ?? row.title,
        description: definition?.description ?? row.description,
        unlockedAt: row.unlockedAt.toISOString(),
        pinned: true,
        ...(definition
          ? {
              rarity: definition.rarity,
              category: definition.category,
              glyph: definition.glyph,
              criterionLabel: definition.criterionLabel,
            }
          : {}),
      } satisfies AchievementBadge;
    });
}
