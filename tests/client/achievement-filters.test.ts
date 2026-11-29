import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACHIEVEMENT_FILTERS,
  filterAchievementBadges,
} from '../../src/lib/achievement-filters';
import type { AchievementCategory, AchievementRarity } from '../../src/shared/gamification/catalog';
import type { AchievementBadge } from '../../src/types';

function badge(
  badgeKey: string,
  unlocked: boolean,
  category: AchievementCategory,
  rarity: AchievementRarity,
): AchievementBadge {
  return {
    id: badgeKey,
    badgeKey,
    title: badgeKey,
    description: badgeKey,
    unlockedAt: unlocked ? '2026-11-29T00:00:00.000Z' : '',
    unlocked,
    category,
    rarity,
  };
}

const badges: AchievementBadge[] = [
  badge('streak_3', true, 'constancia', 'bronze'),
  badge('streak_7', false, 'constancia', 'prata'),
  badge('streak_30', false, 'constancia', 'ouro'),
  badge('first_question', true, 'precisao', 'bronze'),
];

describe('filtros do álbum de medalhas', () => {
  it('preserva a ordem do catálogo sem filtros', () => {
    expect(
      filterAchievementBadges(badges, DEFAULT_ACHIEVEMENT_FILTERS).map((b) => b.badgeKey),
    ).toEqual(badges.map((b) => b.badgeKey));
  });

  it('filtra por categoria', () => {
    const filtered = filterAchievementBadges(badges, {
      ...DEFAULT_ACHIEVEMENT_FILTERS,
      category: 'constancia',
    });
    expect(filtered).toHaveLength(3);
    expect(filtered.every((entry) => entry.category === 'constancia')).toBe(true);
  });

  it('filtra por raridade', () => {
    const filtered = filterAchievementBadges(badges, {
      ...DEFAULT_ACHIEVEMENT_FILTERS,
      rarity: 'bronze',
    });
    expect(filtered.map((entry) => entry.badgeKey)).toEqual(['streak_3', 'first_question']);
  });

  it('filtra por estado', () => {
    const locked = filterAchievementBadges(badges, {
      ...DEFAULT_ACHIEVEMENT_FILTERS,
      status: 'locked',
    });
    expect(locked.map((entry) => entry.badgeKey)).toEqual(['streak_7', 'streak_30']);
  });
});
