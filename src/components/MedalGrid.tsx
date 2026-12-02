import type React from 'react';
import {
  type AchievementFilterState,
  DEFAULT_ACHIEVEMENT_FILTERS,
  filterAchievementBadges,
} from '../lib/achievement-filters';
import { getAchievementDefinition } from '../shared/gamification/catalog';
import type { AchievementBadge } from '../types';
import { MedalBadge } from './MedalBadge';

interface MedalGridProps {
  badges: readonly AchievementBadge[];
  variant?: 'summary' | 'album' | 'pinned';
  filters?: AchievementFilterState;
  onTogglePin?: (badgeKey: string) => void;
  busy?: boolean;
}

const GRID_CLASS: Readonly<Record<NonNullable<MedalGridProps['variant']>, string>> = {
  summary: 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4',
  album: 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4',
  pinned: 'flex flex-wrap items-center gap-2',
};

export const MedalGrid: React.FC<MedalGridProps> = ({
  badges,
  variant = 'summary',
  filters = DEFAULT_ACHIEVEMENT_FILTERS,
  onTogglePin,
  busy = false,
}) => {
  const visible =
    variant === 'pinned'
      ? badges.filter((badge) => badge.pinned === true).slice(0, 3)
      : filterAchievementBadges(badges, filters);

  if (visible.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
        Nenhuma medalha para exibir com os filtros atuais.
      </p>
    );
  }

  return (
    <div className={GRID_CLASS[variant]}>
      {visible.map((badge) => {
        const definition = getAchievementDefinition(badge.badgeKey);
        if (!definition) return null;
        const unlocked = badge.unlocked !== false;
        const medal = (
          <MedalBadge
            definition={definition}
            unlocked={unlocked}
            progress={badge.progress}
            pinned={badge.pinned === true}
            isNew={badge.isNew === true}
            unlockedAt={badge.unlockedAt || null}
            size={variant === 'pinned' ? 'sm' : variant === 'summary' ? 'sm' : 'md'}
            compact={variant === 'pinned'}
          />
        );

        if (!onTogglePin) return <div key={badge.badgeKey}>{medal}</div>;

        return (
          <button
            key={badge.badgeKey}
            type="button"
            disabled={busy || !unlocked}
            aria-pressed={badge.pinned === true}
            aria-label={`${badge.pinned === true ? 'Desafixar' : 'Fixar'} ${definition.title}`}
            title={unlocked ? definition.criterionLabel : 'Desbloqueie a medalha para fixá-la'}
            onClick={() => onTogglePin(badge.badgeKey)}
            className={`rounded-xl border p-2 text-left transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
              badge.pinned === true
                ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
            }`}
          >
            {medal}
          </button>
        );
      })}
    </div>
  );
};
