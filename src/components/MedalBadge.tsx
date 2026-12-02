import type React from 'react';
import { useId } from 'react';
import type {
  AchievementCategory,
  AchievementDefinition,
  AchievementGlyph,
  AchievementRarity,
} from '../shared/gamification/catalog';
import { getAchievementTarget, RARITY_LABELS } from '../shared/gamification/catalog';

interface MedalBadgeProps {
  definition: AchievementDefinition;
  unlocked: boolean;
  progress?: number | undefined;
  pinned?: boolean | undefined;
  isNew?: boolean | undefined;
  unlockedAt?: string | null | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
  compact?: boolean | undefined;
}

const RARITY_COLOR: Readonly<Record<AchievementRarity, string>> = {
  bronze: 'text-amber-700 dark:text-amber-500',
  prata: 'text-slate-500 dark:text-slate-300',
  ouro: 'text-yellow-600 dark:text-yellow-400',
  platina: 'text-cyan-700 dark:text-cyan-300',
};

const CATEGORY_COLOR: Readonly<Record<AchievementCategory, string>> = {
  constancia: 'text-emerald-600 dark:text-emerald-400',
  precisao: 'text-sky-600 dark:text-sky-400',
  dominio: 'text-violet-600 dark:text-violet-400',
  comunidade: 'text-rose-600 dark:text-rose-400',
};

const SIZE_CLASS: Readonly<Record<NonNullable<MedalBadgeProps['size']>, string>> = {
  sm: 'h-12 w-12',
  md: 'h-20 w-20',
  lg: 'h-28 w-28',
};

const GLYPH: Readonly<Record<AchievementGlyph, React.ReactNode>> = {
  flame: (
    <path d="M32 11c6 8 3 11 6 15 2-3 2-6 1-9 8 7 9 15 4 21-4 5-11 7-17 4-7-4-9-12-4-19 1 4 3 6 6 7-2-8 0-14 4-19Z" />
  ),
  target: (
    <>
      <circle cx="32" cy="32" r="13" />
      <circle cx="32" cy="32" r="6" />
      <path d="M32 14v5M32 45v5M14 32h5M45 32h5" />
    </>
  ),
  crown: <path d="m15 44-3-22 10 7 10-14 10 14 10-7-3 22H15Zm1 5h32" />,
  shield: <path d="M32 13 49 19v13c0 11-7 17-17 20C22 49 15 43 15 32V19l17-6Zm0 9v16m-8-8h16" />,
  book: (
    <>
      <path d="M13 18c6-3 12-3 19 1 7-4 13-4 19-1v28c-6-3-12-3-19 1-7-4-13-4-19-1V18Z" />
      <path d="M32 19v28" />
    </>
  ),
  scale: (
    <>
      <path d="M32 15v32M18 23h28M13 43h38" />
      <path d="m18 23-7 14a7 7 0 0 0 14 0l-7-14Zm28 0-7 14a7 7 0 0 0 14 0l-7-14Z" />
    </>
  ),
  hammer: (
    <>
      <path d="m23 17 14-7 12 12-7 14-19-19Z" />
      <path d="m31 31 16 16m-4-4 4-4m-8 0 4-4" />
    </>
  ),
  magnifier: (
    <>
      <circle cx="28" cy="28" r="12" />
      <path d="m37 37 13 13" />
    </>
  ),
  lamp: (
    <>
      <path d="M24 15h16l4 12H20l4-12Z" />
      <path d="M20 27c0 8 4 11 12 11s12-3 12-11M27 44h10M29 49h6" />
    </>
  ),
  coin: (
    <>
      <circle cx="32" cy="32" r="17" />
      <path d="M25 24h14M25 32h14M32 24v16" />
    </>
  ),
  star: <path d="m32 12 6 13 14 2-10 10 3 15-13-7-13 7 3-15-10-10 14-2 6-13Z" />,
  trophy: (
    <>
      <path d="M21 15h22v14c0 8-5 12-11 12s-11-4-11-12V15Z" />
      <path d="M21 20h-6v6c0 4 2 6 6 6m22-12h6v6c0 4-2 6-6 6M32 41v7m-8 0h16" />
    </>
  ),
};

function frameFor(rarity: AchievementRarity, gradientId: string): React.ReactNode {
  switch (rarity) {
    case 'bronze':
      return (
        <>
          <circle
            cx="32"
            cy="32"
            r="29"
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="4"
          />
          <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeOpacity="0.45" />
        </>
      );
    case 'prata':
      return (
        <>
          <circle
            cx="32"
            cy="32"
            r="29"
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="4"
          />
          <circle cx="32" cy="32" r="25" fill="none" stroke="currentColor" strokeOpacity="0.7" />
          <circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" strokeOpacity="0.35" />
        </>
      );
    case 'ouro':
      return (
        <>
          <circle
            cx="32"
            cy="32"
            r="29"
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="6"
          />
          <circle cx="32" cy="32" r="23" fill="none" stroke="currentColor" strokeOpacity="0.65" />
          <circle
            cx="32"
            cy="32"
            r="29"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.9"
            strokeDasharray="2 5"
          />
        </>
      );
    case 'platina':
      return (
        <>
          <path
            d="M32 3 56 16v32L32 61 8 48V16L32 3Z"
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="4"
          />
          <path
            d="M32 8 52 19v26L32 56 12 45V19L32 8Z"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.6"
          />
        </>
      );
  }
}

function ribbonFor(category: AchievementCategory): React.ReactNode {
  switch (category) {
    case 'constancia':
      return <path d="M18 49h28l-4 8-10-4-10 4-4-8Z" fill="currentColor" />;
    case 'precisao':
      return <path d="M16 48h32l-6 9-10-4-10 4-6-9Z" fill="currentColor" />;
    case 'dominio':
      return <path d="M17 48h30l-4 4 4 5H17l4-5-4-4Z" fill="currentColor" />;
    case 'comunidade':
      return <path d="M16 48h32l-8 9H24l-8-9Z" fill="currentColor" />;
  }
}

export const MedalBadge: React.FC<MedalBadgeProps> = ({
  definition,
  unlocked,
  progress,
  pinned = false,
  isNew = false,
  unlockedAt,
  size = 'md',
  compact = false,
}) => {
  const rawId = useId();
  const gradientId = `medal-${rawId.replace(/:/g, '')}`;
  const target = getAchievementTarget(definition.criterion);
  const current = Math.max(0, Math.min(progress ?? 0, target));
  const percent = target > 0 ? Math.round((current / target) * 100) : 0;
  const formattedDate = unlockedAt ? new Date(unlockedAt).toLocaleDateString('pt-BR') : null;
  const ariaLabel = unlocked
    ? `${definition.title}, desbloqueada${formattedDate ? ` em ${formattedDate}` : ''}${pinned ? ', fixada' : ''}`
    : `${definition.title}, bloqueada, ${current} de ${target} ${definition.progressLabel}`;

  return (
    <div className="group flex flex-col items-center gap-1.5" title={definition.criterionLabel}>
      <div
        role="img"
        aria-label={ariaLabel}
        className={`relative rounded-full ${SIZE_CLASS[size]} ${
          unlocked ? '' : 'opacity-40 grayscale'
        } ${unlocked ? 'group-hover:drop-shadow-[0_0_6px_rgba(250,204,21,0.55)]' : ''}`}
      >
        <svg
          viewBox="0 0 64 64"
          className={`h-full w-full ${RARITY_COLOR[definition.rarity]}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
              <stop offset="50%" stopColor="currentColor" stopOpacity="0.35" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.9" />
            </linearGradient>
          </defs>
          {frameFor(definition.rarity, gradientId)}
          <circle cx="32" cy="32" r="20" fill={`url(#${gradientId})`} opacity="0.85" />
          <circle cx="32" cy="32" r="20" fill="none" stroke="#ffffff" strokeOpacity="0.55" />
          <g
            className="text-slate-900/75 dark:text-slate-950/80"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {GLYPH[definition.glyph]}
          </g>
          <g className={CATEGORY_COLOR[definition.category]}>{ribbonFor(definition.category)}</g>
        </svg>
        {isNew && (
          <span className="absolute -right-1 -top-1 rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">
            Novo
          </span>
        )}
        {pinned && (
          <span
            className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white shadow-sm"
            title="Fixada no perfil da comunidade"
          >
            ★
          </span>
        )}
      </div>
      {!unlocked && (
        <div className="w-full max-w-20" aria-hidden="true">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div
              className="h-full rounded-full bg-slate-500 dark:bg-slate-400"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="mt-1 text-center text-[10px] text-slate-500 dark:text-slate-400">
            {current}/{target}
          </p>
        </div>
      )}
      {!compact && (
        <div className="text-center">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {definition.title}
          </p>
          {unlocked ? (
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {RARITY_LABELS[definition.rarity]}
              {formattedDate ? ` · ${formattedDate}` : ''}
            </p>
          ) : (
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {definition.criterionLabel}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
