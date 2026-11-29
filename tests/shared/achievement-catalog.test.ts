import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_BY_KEY,
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_GLYPHS,
  ACHIEVEMENT_RARITIES,
  ACHIEVEMENTS,
  CATEGORY_LABELS,
  getAchievementDefinition,
  getAchievementTarget,
  isAchievementBadgeKey,
  LEGACY_BADGE_KEYS,
  RARITY_LABELS,
} from '../../src/shared/gamification/catalog';

describe('catálogo de medalhas — Fase 0', () => {
  it('tem 12 chaves únicas e indexadas', () => {
    expect(ACHIEVEMENTS).toHaveLength(12);
    expect(new Set(ACHIEVEMENTS.map((entry) => entry.badgeKey)).size).toBe(12);
    expect(Object.keys(ACHIEVEMENT_BY_KEY)).toHaveLength(12);
  });

  it('mantém as quatro chaves legadas sem alteração', () => {
    expect([...LEGACY_BADGE_KEYS].sort()).toEqual(
      ['first_question', 'pdf_creator', 'simulado_finisher', 'streak_3'].sort(),
    );
    for (const key of LEGACY_BADGE_KEYS) {
      const definition = getAchievementDefinition(key);
      expect(isAchievementBadgeKey(key)).toBe(true);
      expect(definition?.legacy).toBe(true);
    }
  });

  it('tem exatamente três medalhas por categoria', () => {
    for (const category of ACHIEVEMENT_CATEGORIES) {
      const entries = ACHIEVEMENTS.filter((entry) => entry.category === category);
      expect(entries).toHaveLength(3);
      expect(CATEGORY_LABELS[category]).toBeTruthy();
    }
  });

  it('usa apenas molduras, glifos e fitas válidos', () => {
    for (const entry of ACHIEVEMENTS) {
      expect(ACHIEVEMENT_RARITIES).toContain(entry.rarity);
      expect(ACHIEVEMENT_GLYPHS).toContain(entry.glyph);
      expect(ACHIEVEMENT_CATEGORIES).toContain(entry.category);
      expect(RARITY_LABELS[entry.rarity]).toBeTruthy();
      expect(entry.criterionLabel.length).toBeGreaterThan(0);
      expect(entry.progressLabel.length).toBeGreaterThan(0);
      expect(getAchievementTarget(entry.criterion)).toBeGreaterThan(0);
    }
  });

  it('cobre as quatro raridades e os doze glifos sem repetição', () => {
    expect(new Set(ACHIEVEMENTS.map((entry) => entry.rarity)).size).toBe(
      ACHIEVEMENT_RARITIES.length,
    );
    expect(new Set(ACHIEVEMENTS.map((entry) => entry.glyph)).size).toBe(ACHIEVEMENT_GLYPHS.length);
  });
});
