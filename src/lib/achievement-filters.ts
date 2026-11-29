import type { AchievementCategory, AchievementRarity } from '../shared/gamification/catalog';
import type { AchievementBadge } from '../types';

export interface AchievementFilterState {
  category: 'all' | AchievementCategory;
  rarity: 'all' | AchievementRarity;
  status: 'all' | 'unlocked' | 'locked';
}

export const DEFAULT_ACHIEVEMENT_FILTERS: AchievementFilterState = {
  category: 'all',
  rarity: 'all',
  status: 'all',
};

/** Filtro puro do álbum: a ordem do catálogo é preservada. */
export function filterAchievementBadges(
  badges: readonly AchievementBadge[],
  filters: AchievementFilterState,
): AchievementBadge[] {
  return badges.filter((badge) => {
    if (filters.category !== 'all' && badge.category !== filters.category) return false;
    if (filters.rarity !== 'all' && badge.rarity !== filters.rarity) return false;
    if (filters.status === 'unlocked' && badge.unlocked === false) return false;
    if (filters.status === 'locked' && badge.unlocked !== false) return false;
    return true;
  });
}
