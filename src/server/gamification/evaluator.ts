import { desc, eq, sql } from 'drizzle-orm';
import {
  ACHIEVEMENTS,
  type AchievementCriterion,
  type AchievementDefinition,
  getAchievementTarget,
} from '../../shared/gamification/catalog.ts';
import { getPgDb } from '../db/client.ts';
import {
  achievementsTable,
  forumPostsTable,
  mockExamsTable,
  pdfImportsTable,
  questionAttemptsTable,
  questionsTable,
  usersTable,
} from '../db/schema.ts';

/**
 * Contrato mínimo compartilhado por `db` e pela transação do Drizzle.
 * Estrutural (não um `Pick` do driver node-postgres) para aceitar também o
 * PGlite usado nos testes, sem acoplar a regra de negócio ao driver.
 */
export interface AchievementExecutor {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
  execute: (...args: any[]) => any;
}

export type AchievementEvent =
  | { kind: 'attempt' }
  | { kind: 'mock_exam' }
  | { kind: 'pdf_import' }
  | { kind: 'streak' }
  | { kind: 'forum_upvote'; authorId: string };

export interface SubjectAttemptStat {
  subject: string;
  attempts: number;
  correct: number;
  accuracy: number;
}

/** Números brutos usados tanto na concessão quanto no progresso sob demanda. */
export interface AchievementStats {
  streakDays: number;
  attemptsTotal: number;
  recentAttempts: number;
  recentCorrect: number;
  perfectBlock: number;
  subjectStats: SubjectAttemptStat[];
  completedMockExams: number;
  bestMockScorePct: number;
  pdfImports: number;
  forumUpvotes: number;
}

interface AttemptRow {
  isCorrect: boolean;
  subject: string;
  createdAt: Date;
  difficulty: string | null;
}

function normalizedDifficulty(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Lê o estado necessário para avaliar as 12 medalhas. Nada é gravado aqui:
 * progresso é sob demanda e `progress` coluna fica intocada nesta fase.
 */
export async function getAchievementStats(
  userId: string,
  executor: AchievementExecutor,
): Promise<AchievementStats> {
  const [user] = await executor
    .select({ streakDays: usersTable.streakDays })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);

  const attempts: AttemptRow[] = await executor
    .select({
      isCorrect: questionAttemptsTable.isCorrect,
      subject: questionAttemptsTable.subject,
      createdAt: questionAttemptsTable.createdAt,
      difficulty: questionsTable.difficulty,
    })
    .from(questionAttemptsTable)
    .leftJoin(questionsTable, eq(questionAttemptsTable.questionId, questionsTable.id))
    .where(eq(questionAttemptsTable.userId, userId))
    .orderBy(desc(questionAttemptsTable.createdAt));

  const recent = attempts.slice(0, 50);
  const recentCorrect = recent.filter((row) => row.isCorrect === true).length;

  let perfectBlock = 0;
  let bestPerfectBlock = 0;
  for (const row of [...attempts].reverse()) {
    if (row.isCorrect === true && normalizedDifficulty(row.difficulty) === 'dificil') {
      perfectBlock += 1;
      bestPerfectBlock = Math.max(bestPerfectBlock, perfectBlock);
    } else {
      perfectBlock = 0;
    }
  }

  const bySubject = new Map<string, { attempts: number; correct: number }>();
  for (const row of attempts) {
    const subject = row.subject ?? 'Geral';
    const current = bySubject.get(subject) ?? { attempts: 0, correct: 0 };
    current.attempts += 1;
    if (row.isCorrect === true) current.correct += 1;
    bySubject.set(subject, current);
  }
  const subjectStats = [...bySubject.entries()].map(([subject, value]) => ({
    subject,
    attempts: value.attempts,
    correct: value.correct,
    accuracy: value.attempts > 0 ? (value.correct / value.attempts) * 100 : 0,
  }));

  const domainRows = (
    await executor.execute(sql`
      select
        (select count(*)::int from ${mockExamsTable}
          where ${mockExamsTable.userId} = ${userId}
            and ${mockExamsTable.status} = 'completed'
            and ${mockExamsTable.totalQuestions} > 0) as mock_count,
        (select coalesce(max(${mockExamsTable.correctCount}::float / ${mockExamsTable.totalQuestions} * 100), 0)::float
          from ${mockExamsTable}
          where ${mockExamsTable.userId} = ${userId}
            and ${mockExamsTable.status} = 'completed'
            and ${mockExamsTable.totalQuestions} > 0) as best_score,
        (select count(*)::int from ${pdfImportsTable}
          where ${pdfImportsTable.userId} = ${userId}
            and ${pdfImportsTable.extractedCount} > 0) as pdf_count
    `)
  ).rows as Array<{ mock_count: number; best_score: number; pdf_count: number }>;
  const domain = domainRows[0];

  const communityRows = (
    await executor.execute(sql`
      select coalesce(sum(${forumPostsTable.upvotes}), 0)::int as value
      from ${forumPostsTable}
      where ${forumPostsTable.userId} = ${userId}
    `)
  ).rows as Array<{ value: number }>;

  return {
    streakDays: user?.streakDays ?? 0,
    attemptsTotal: attempts.length,
    recentAttempts: recent.length,
    recentCorrect,
    perfectBlock: bestPerfectBlock,
    subjectStats,
    completedMockExams: domain?.mock_count ?? 0,
    bestMockScorePct: Number(domain?.best_score ?? 0),
    pdfImports: domain?.pdf_count ?? 0,
    forumUpvotes: communityRows[0]?.value ?? 0,
  };
}

export function meetsCriterion(criterion: AchievementCriterion, stats: AchievementStats): boolean {
  switch (criterion.kind) {
    case 'streak':
      return stats.streakDays >= criterion.days;
    case 'attempts_total':
      return stats.attemptsTotal >= criterion.count;
    case 'accuracy_window':
      return (
        stats.recentAttempts >= criterion.minAttempts &&
        (stats.recentCorrect / stats.recentAttempts) * 100 >= criterion.minAccuracy
      );
    case 'perfect_block':
      return stats.perfectBlock >= criterion.size;
    case 'mock_exam_score':
      return stats.completedMockExams >= 1 && stats.bestMockScorePct >= criterion.minScorePct;
    case 'pdf_import':
      return stats.pdfImports >= criterion.count;
    case 'subject_mastery':
      return stats.subjectStats.some(
        (entry) =>
          (criterion.subject === undefined || entry.subject === criterion.subject) &&
          entry.attempts >= criterion.minAttempts &&
          entry.accuracy >= criterion.minAccuracy,
      );
    case 'forum_help':
      return stats.forumUpvotes >= criterion.upvotes;
    case 'card_game_score':
      return false;
  }
}

/** Valor atual da barra; nunca é persistido pela avaliação. */
export function progressForDefinition(
  definition: AchievementDefinition,
  stats: AchievementStats,
): number {
  const criterion = definition.criterion;
  const target = getAchievementTarget(criterion);
  let current = 0;

  switch (criterion.kind) {
    case 'streak':
      current = stats.streakDays;
      break;
    case 'attempts_total':
      current = stats.attemptsTotal;
      break;
    case 'accuracy_window':
      current = stats.recentCorrect;
      break;
    case 'perfect_block':
      current = stats.perfectBlock;
      break;
    case 'mock_exam_score':
      current = stats.completedMockExams;
      break;
    case 'pdf_import':
      current = stats.pdfImports;
      break;
    case 'subject_mastery': {
      const candidates = stats.subjectStats.filter(
        (entry) => criterion.subject === undefined || entry.subject === criterion.subject,
      );
      current = candidates.reduce((best, entry) => Math.max(best, entry.correct), 0);
      break;
    }
    case 'forum_help':
      current = stats.forumUpvotes;
      break;
    case 'card_game_score':
      current = 0;
      break;
  }

  return Math.max(0, Math.min(current, target));
}

/**
 * Concede medalhas de forma idempotente, na mesma transação do crédito de XP.
 * `userId` é sempre derivado da sessão ou de registro servidor — nunca do corpo.
 */
export async function evaluateAchievements(
  userId: string,
  event: AchievementEvent,
  executor: AchievementExecutor = getPgDb(),
): Promise<void> {
  if (event.kind === 'forum_upvote' && event.authorId !== userId) return;

  const stats = await getAchievementStats(userId, executor);
  for (const definition of ACHIEVEMENTS) {
    if (!meetsCriterion(definition.criterion, stats)) continue;
    await executor
      .insert(achievementsTable)
      .values({
        userId,
        badgeKey: definition.badgeKey,
        title: definition.title,
        description: definition.description,
      })
      .onConflictDoNothing({
        target: [achievementsTable.userId, achievementsTable.badgeKey],
      });
  }
}
