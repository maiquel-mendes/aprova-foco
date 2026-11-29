/**
 * Catálogo tipado de medalhas — única fonte de verdade para texto, categoria,
 * raridade, glifo e critério. O banco guarda apenas o desbloqueio.
 */

export const ACHIEVEMENT_CATEGORIES = ['constancia', 'precisao', 'dominio', 'comunidade'] as const;
export type AchievementCategory = (typeof ACHIEVEMENT_CATEGORIES)[number];

export const ACHIEVEMENT_RARITIES = ['bronze', 'prata', 'ouro', 'platina'] as const;
export type AchievementRarity = (typeof ACHIEVEMENT_RARITIES)[number];

export const ACHIEVEMENT_GLYPHS = [
  'flame',
  'target',
  'crown',
  'shield',
  'book',
  'scale',
  'hammer',
  'magnifier',
  'lamp',
  'coin',
  'star',
  'trophy',
] as const;
export type AchievementGlyph = (typeof ACHIEVEMENT_GLYPHS)[number];

export type AchievementDifficulty = 'facil' | 'medio' | 'dificil';

export type AchievementCriterion =
  | { kind: 'streak'; days: number }
  | { kind: 'attempts_total'; count: number }
  | {
      kind: 'accuracy_window';
      minAccuracy: number;
      minAttempts: number;
      subject?: string;
      board?: string;
    }
  | { kind: 'mock_exam_score'; minScorePct: number }
  | { kind: 'perfect_block'; size: number; difficulty?: AchievementDifficulty }
  | { kind: 'subject_mastery'; subject?: string; minAccuracy: number; minAttempts: number }
  | { kind: 'forum_help'; upvotes: number }
  | { kind: 'pdf_import'; count: number }
  | { kind: 'card_game_score'; score: number };

export interface AchievementDefinition {
  badgeKey: string;
  title: string;
  description: string;
  category: AchievementCategory;
  rarity: AchievementRarity;
  glyph: AchievementGlyph;
  criterion: AchievementCriterion;
  /** Texto legível do critério, usado em tooltip e aria-label. */
  criterionLabel: string;
  /** Unidade do progresso exibido na barra (ex.: "dias de sequência"). */
  progressLabel: string;
  /** Chaves legadas preservam o histórico e têm fallback de snapshot no banco. */
  legacy: boolean;
}

export const CATEGORY_LABELS: Readonly<Record<AchievementCategory, string>> = {
  constancia: 'Constância',
  precisao: 'Precisão',
  dominio: 'Domínio',
  comunidade: 'Comunidade',
};

export const RARITY_LABELS: Readonly<Record<AchievementRarity, string>> = {
  bronze: 'Bronze',
  prata: 'Prata',
  ouro: 'Ouro',
  platina: 'Platina',
};

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    badgeKey: 'streak_3',
    title: 'Constância Inabalável',
    description: 'Três dias seguidos de estudo.',
    category: 'constancia',
    rarity: 'bronze',
    glyph: 'flame',
    criterion: { kind: 'streak', days: 3 },
    criterionLabel: 'Estude por 3 dias consecutivos',
    progressLabel: 'dias de sequência',
    legacy: true,
  },
  {
    badgeKey: 'streak_7',
    title: 'Semana de Ferro',
    description: 'Uma semana inteira sem faltar ao estudo.',
    category: 'constancia',
    rarity: 'prata',
    glyph: 'target',
    criterion: { kind: 'streak', days: 7 },
    criterionLabel: 'Estude por 7 dias consecutivos',
    progressLabel: 'dias de sequência',
    legacy: false,
  },
  {
    badgeKey: 'streak_30',
    title: 'Mês Imparável',
    description: 'Trinta dias de constância.',
    category: 'constancia',
    rarity: 'ouro',
    glyph: 'crown',
    criterion: { kind: 'streak', days: 30 },
    criterionLabel: 'Estude por 30 dias consecutivos',
    progressLabel: 'dias de sequência',
    legacy: false,
  },
  {
    badgeKey: 'first_question',
    title: 'Primeira Questão Resolvida',
    description: 'O primeiro passo na sua preparação.',
    category: 'precisao',
    rarity: 'bronze',
    glyph: 'shield',
    criterion: { kind: 'attempts_total', count: 1 },
    criterionLabel: 'Resolva sua primeira questão',
    progressLabel: 'questões resolvidas',
    legacy: true,
  },
  {
    badgeKey: 'accuracy_90',
    title: 'Mira Fina',
    description: '90% de acerto em uma janela de 50 questões.',
    category: 'precisao',
    rarity: 'prata',
    glyph: 'book',
    criterion: { kind: 'accuracy_window', minAccuracy: 90, minAttempts: 50 },
    criterionLabel: 'Acerte pelo menos 90% em 50 questões recentes',
    progressLabel: 'questões na janela',
    legacy: false,
  },
  {
    badgeKey: 'perfect_block',
    title: 'Gabarito Perfeito',
    description: 'Dez questões difíceis sem erro.',
    category: 'precisao',
    rarity: 'ouro',
    glyph: 'scale',
    criterion: { kind: 'perfect_block', size: 10, difficulty: 'dificil' },
    criterionLabel: 'Acerte 10 questões difíceis consecutivas sem erro',
    progressLabel: 'acertos consecutivos',
    legacy: false,
  },
  {
    badgeKey: 'simulado_finisher',
    title: 'Maratonista de Simulado',
    description: 'Um simulado concluído e corrigido.',
    category: 'dominio',
    rarity: 'prata',
    glyph: 'hammer',
    criterion: { kind: 'mock_exam_score', minScorePct: 0 },
    criterionLabel: 'Conclua um simulado com correção',
    progressLabel: 'simulados concluídos',
    legacy: true,
  },
  {
    badgeKey: 'pdf_creator',
    title: 'Curador de Provas PDF',
    description: 'Uma prova em PDF importada com questões.',
    category: 'dominio',
    rarity: 'prata',
    glyph: 'magnifier',
    criterion: { kind: 'pdf_import', count: 1 },
    criterionLabel: 'Importe uma prova em PDF com questões',
    progressLabel: 'importações com questões',
    legacy: true,
  },
  {
    badgeKey: 'subject_master',
    title: 'Mestre da Matéria',
    description: '85% de acerto em 100 questões de uma matéria.',
    category: 'dominio',
    rarity: 'ouro',
    glyph: 'lamp',
    criterion: { kind: 'subject_mastery', minAccuracy: 85, minAttempts: 100 },
    criterionLabel: 'Acerte pelo menos 85% em 100 questões da mesma matéria',
    progressLabel: 'questões da matéria',
    legacy: false,
  },
  {
    badgeKey: 'forum_help',
    title: 'Mão Amiga',
    description: 'Cinco upvotes recebidos no fórum.',
    category: 'comunidade',
    rarity: 'bronze',
    glyph: 'coin',
    criterion: { kind: 'forum_help', upvotes: 5 },
    criterionLabel: 'Receba 5 upvotes nas suas mensagens do fórum',
    progressLabel: 'upvotes recebidos',
    legacy: false,
  },
  {
    badgeKey: 'forum_author',
    title: 'Voz da Comunidade',
    description: 'Vinte e cinco upvotes recebidos no fórum.',
    category: 'comunidade',
    rarity: 'prata',
    glyph: 'star',
    criterion: { kind: 'forum_help', upvotes: 25 },
    criterionLabel: 'Receba 25 upvotes nas suas mensagens do fórum',
    progressLabel: 'upvotes recebidos',
    legacy: false,
  },
  {
    badgeKey: 'community_pillar',
    title: 'Pilar da Comunidade',
    description: 'Cem upvotes recebidos no fórum.',
    category: 'comunidade',
    rarity: 'platina',
    glyph: 'trophy',
    criterion: { kind: 'forum_help', upvotes: 100 },
    criterionLabel: 'Receba 100 upvotes nas suas mensagens do fórum',
    progressLabel: 'upvotes recebidos',
    legacy: false,
  },
];

export type AchievementBadgeKey = (typeof ACHIEVEMENTS)[number]['badgeKey'];

export const ACHIEVEMENT_BY_KEY: Readonly<Record<AchievementBadgeKey, AchievementDefinition>> =
  Object.fromEntries(ACHIEVEMENTS.map((entry) => [entry.badgeKey, entry])) as Readonly<
    Record<AchievementBadgeKey, AchievementDefinition>
  >;

export const LEGACY_BADGE_KEYS: readonly AchievementBadgeKey[] = ACHIEVEMENTS.filter(
  (entry) => entry.legacy,
).map((entry) => entry.badgeKey);

export function isAchievementBadgeKey(value: string): value is AchievementBadgeKey {
  return Object.hasOwn(ACHIEVEMENT_BY_KEY, value);
}

export function getAchievementDefinition(badgeKey: string): AchievementDefinition | undefined {
  return isAchievementBadgeKey(badgeKey) ? ACHIEVEMENT_BY_KEY[badgeKey] : undefined;
}

/** Alvo numérico da barra de progresso, derivado do critério declarativo. */
export function getAchievementTarget(criterion: AchievementCriterion): number {
  switch (criterion.kind) {
    case 'streak':
      return criterion.days;
    case 'attempts_total':
      return criterion.count;
    case 'accuracy_window':
      return criterion.minAttempts;
    case 'mock_exam_score':
      return 1;
    case 'perfect_block':
      return criterion.size;
    case 'subject_mastery':
      return criterion.minAttempts;
    case 'forum_help':
      return criterion.upvotes;
    case 'pdf_import':
      return criterion.count;
    case 'card_game_score':
      return criterion.score;
  }
}
