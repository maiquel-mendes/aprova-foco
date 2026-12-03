import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { FilterOptions } from '../../repositories/contracts.ts';
import type {
  AchievementBadge,
  AdminUserItem,
  AiProviderItem,
  AiProviderMutation,
  AiProviderTestStatus,
  ChatMessageItem,
  ForumPostItem,
  MockExamRecord,
  PdfImportHistory,
  QuestionItem,
  QuestionOption,
  QuestionPage,
  RankingEntry,
  ScrapeJobHistory,
  ScrapeSourcePreset,
  StudyGoalProfile,
  StudyScheduleItem,
  SubjectStat,
  UserProfile,
  UserRole,
} from '../../types.ts';
import {
  invalidateProviderCache,
  MAX_PROVIDERS,
  normalizeProviderInput,
  slugifyProviderName,
} from '../ai/provider-config.ts';
import {
  assertProviderEncryptionConfigured,
  decryptProviderKey,
  encryptProviderKey,
  type ProviderWithKey,
  providerKeyHint,
} from '../ai/provider-key.ts';
import { getPgDb } from '../db/client.ts';
import {
  achievementsTable,
  aiProvidersTable,
  chatMessagesTable,
  forumPostsTable,
  mockExamsTable,
  pdfImportsTable,
  questionAttemptsTable,
  questionReviewsTable,
  questionRevisionsTable,
  questionsTable,
  scrapeJobsTable,
  scrapeSourcesTable,
  studyProfilesTable,
  studySchedulesTable,
  userQuestionStateTable,
  usersTable,
} from '../db/schema.ts';
import { ensurePostgresSeeded } from '../db/seed.ts';
import { evaluateAchievements } from '../gamification/evaluator.ts';
import { pgListPinnedAchievements } from '../gamification/service.ts';
import {
  collapseSpaces,
  normalizeBoard,
  normalizeCareer,
  normalizeDifficulty,
  normalizeQuestionFields,
  normalizeQuestionType,
  normalizeSubject,
} from '../normalization.ts';
import {
  buildQuestionWarnings,
  canonicalQuestionKey,
  canScoreQuestion,
  checkAnswerKeyDivergence,
  normalizeSearchText,
  sourceLabelFor,
} from '../questions/curation.ts';
import { assertOwnedStudyProfile } from './profile-ownership.ts';
import {
  loadQuestionForReview,
  pgArchiveQuestion,
  pgDetectDuplicateCandidates,
  pgEnsureQuestionBatch,
  pgFinishQuestionBatch,
  pgSaveRawItems,
  sourceFileHash,
} from './question-curation.ts';

function clampStr(val: unknown, fallback: string, min: number, max: number): string {
  const s = String(val ?? '').trim();
  const base = s.length >= min ? s : fallback;
  return base.slice(0, max);
}

function mapUser(row: typeof usersTable.$inferSelect): UserProfile {
  return {
    id: row.id,
    uid: row.id,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    role: (row.role as UserRole) || 'user',
    xp: row.xp,
    level: row.level,
    streakDays: row.streakDays,
    lastStudyDate: row.lastStudyDate,
    planTier: row.planTier,
    dailyGoal: row.dailyGoal,
    pushEnabled: row.pushEnabled,
    preferredTheme: row.preferredTheme === 'dark' ? 'dark' : 'light',
  };
}

function mapQuestion(
  row: typeof questionsTable.$inferSelect,
  attempt?: {
    selectedOption: string;
    isCorrect: boolean;
    isBookmarked: boolean;
  } | null,
  isBookmarked?: boolean | null,
  includeInternal = false,
): QuestionItem {
  const base: QuestionItem = {
    id: row.id,
    code: row.code,
    board: row.board,
    career: row.career,
    subject: row.subject,
    topic: row.topic,
    organ: row.organ,
    year: row.year,
    difficulty: row.difficulty,
    questionType: row.questionType,
    statement: row.statement,
    optionsJson: Array.isArray(row.optionsJson) ? row.optionsJson : [],
    correctOption: row.correctOption,
    commentary: row.commentary,
    sourceType: row.sourceType,
    status: row.status,
    origin: row.origin,
    sourceKind: row.sourceKind,
    sourceLabel: sourceLabelFor(row.origin, row.sourceKind, row.answerOrigin),
    answerOrigin: row.answerOrigin as QuestionItem['answerOrigin'],
    warnings: Array.isArray(row.warnings) ? row.warnings : [],
    version: row.version,
    ...(row.pdfImportId ? { pdfImportId: row.pdfImportId } : {}),
    ...(row.createdByUserId ? { createdByUserId: row.createdByUserId } : {}),
    createdAt: row.createdAt.toISOString(),
    isBookmarked: isBookmarked ?? attempt?.isBookmarked ?? false,
    userAttempt: attempt ?? null,
  };

  if (!includeInternal) return base;

  return {
    ...base,
    ...(row.answerConfidence !== null && row.answerConfidence !== undefined
      ? { answerConfidence: row.answerConfidence }
      : {}),
    ...(row.answerApprovedBy ? { answerApprovedBy: row.answerApprovedBy } : {}),
    ...(row.answerApprovedAt ? { answerApprovedAt: row.answerApprovedAt.toISOString() } : {}),
    ...(row.aiSuggestion ? { aiSuggestion: row.aiSuggestion } : {}),
  };
}

/** Contrato mínimo compartilhado por `db` e pela transação do Drizzle. */
type QueryExecutor = Pick<ReturnType<typeof getPgDb>, 'select' | 'insert' | 'update' | 'execute'>;

/** Remove variações textuais que o Postgres aceita para o mesmo UUID. */
function canonicalId(value: string): string {
  return String(value).trim().toLowerCase();
}

/**
 * Serializa submit e reset da mesma questão. A ordem dos locks é fixa para
 * evitar deadlock entre as duas operações.
 */
async function lockPracticePair(
  executor: QueryExecutor,
  userId: string,
  questionId: string,
): Promise<void> {
  await executor.execute(
    sql`select pg_advisory_xact_lock(hashtext(${userId}), hashtext(${questionId}))`,
  );
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
}

async function awardAchievementIfMissing(
  userId: string,
  badgeKey: string,
  title: string,
  description: string,
  executor: QueryExecutor = getPgDb(),
) {
  await executor
    .insert(achievementsTable)
    .values({
      userId,
      badgeKey,
      title: clampStr(title, 'Conquista', 2, 120),
      description: clampStr(description, 'Marco alcançado.', 2, 240),
    })
    .onConflictDoNothing({
      target: [achievementsTable.userId, achievementsTable.badgeKey],
    });
}

export async function addXpAndCheckStreak(
  userId: string,
  xpDelta: number,
  executor: QueryExecutor = getPgDb(),
): Promise<UserProfile | null> {
  const [current] = await executor
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!current) return null;

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  let nextStreak = current.streakDays || 1;
  if (current.lastStudyDate === yesterday) {
    nextStreak += 1;
  } else if (current.lastStudyDate !== today) {
    nextStreak = Math.max(1, nextStreak);
  }

  const nextXp = (current.xp || 0) + xpDelta;
  const nextLevel = Math.floor(nextXp / 250) + 1;

  const [updated] = await executor
    .update(usersTable)
    .set({
      xp: nextXp,
      level: nextLevel,
      streakDays: nextStreak,
      lastStudyDate: today,
      updatedAt: new Date(),
    })
    .where(eq(usersTable.id, userId))
    .returning();

  if (nextStreak >= 3) {
    await awardAchievementIfMissing(
      userId,
      'streak_3',
      'Constância Inabalável',
      'Manteve 3 dias consecutivos de prática no edital.',
      executor,
    );
  }

  // Mesma transação do XP: streak, tentativas, precisão, simulados e PDFs.
  await evaluateAchievements(userId, { kind: 'streak' }, executor);

  return updated ? mapUser(updated) : null;
}

export async function initStarterWorkspaceForUser(userId: string): Promise<void> {
  const db = getPgDb();
  const existingProfiles = await db
    .select({ id: studyProfilesTable.id })
    .from(studyProfilesTable)
    .where(eq(studyProfilesTable.userId, userId))
    .limit(1);

  if (existingProfiles.length === 0) {
    await db.insert(studyProfilesTable).values([
      {
        userId,
        name: 'Tribunais — Analista Judiciário',
        career: 'Tribunais',
        targetBoard: 'FGV',
        dailyHours: 4,
        isActive: true,
      },
      {
        userId,
        name: 'Receita & Fiscos Estaduais',
        career: 'Fiscal',
        targetBoard: 'Cebraspe',
        dailyHours: 3,
        isActive: false,
      },
    ]);
  }

  const existingSchedules = await db
    .select({ id: studySchedulesTable.id })
    .from(studySchedulesTable)
    .where(eq(studySchedulesTable.userId, userId))
    .limit(1);

  if (existingSchedules.length === 0) {
    await db.insert(studySchedulesTable).values([
      {
        userId,
        dayOfWeek: 1,
        startTime: '19:00',
        durationMinutes: 90,
        subject: 'Direito Constitucional',
        focusType: 'Questões',
      },
      {
        userId,
        dayOfWeek: 2,
        startTime: '19:00',
        durationMinutes: 90,
        subject: 'Direito Administrativo',
        focusType: 'Teoria PDF',
      },
      {
        userId,
        dayOfWeek: 3,
        startTime: '19:00',
        durationMinutes: 90,
        subject: 'Língua Portuguesa',
        focusType: 'Questões',
      },
      {
        userId,
        dayOfWeek: 4,
        startTime: '19:00',
        durationMinutes: 90,
        subject: 'Raciocínio Lógico',
        focusType: 'Revisão IA',
      },
      {
        userId,
        dayOfWeek: 5,
        startTime: '19:00',
        durationMinutes: 90,
        subject: 'Direito Tributário',
        focusType: 'Questões',
      },
      {
        userId,
        dayOfWeek: 6,
        startTime: '09:00',
        durationMinutes: 120,
        subject: 'Simulado Semanal',
        focusType: 'Simulado',
      },
    ]);
  }
}

export async function pgSyncWorkspace(userId: string): Promise<{
  user: UserProfile;
  profiles: StudyGoalProfile[];
  achievements: AchievementBadge[];
  summary: {
    totalAttempts: number;
    correctAttempts: number;
    totalBankQuestions: number;
  };
}> {
  const db = getPgDb();
  const [userRow] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!userRow) {
    throw new Error('Usuário não encontrado.');
  }

  await ensurePostgresSeeded(userRow.role === 'admin' ? userRow.id : undefined);
  await initStarterWorkspaceForUser(userRow.id);

  const [profRows, achRows, attSummary, qCountRow] = await Promise.all([
    db
      .select()
      .from(studyProfilesTable)
      .where(eq(studyProfilesTable.userId, userId))
      .orderBy(desc(studyProfilesTable.isActive)),
    db
      .select()
      .from(achievementsTable)
      .where(eq(achievementsTable.userId, userId))
      .orderBy(desc(achievementsTable.unlockedAt)),
    db
      .select({
        total: sql<number>`count(*)::int`,
        correct: sql<number>`coalesce(sum(case when ${questionAttemptsTable.isCorrect} then 1 else 0 end), 0)::int`,
      })
      .from(questionAttemptsTable)
      .where(
        and(eq(questionAttemptsTable.userId, userId), eq(questionAttemptsTable.isPractice, false)),
      ),
    db.select({ count: sql<number>`count(*)::int` }).from(questionsTable),
  ]);

  return {
    user: mapUser(userRow),
    profiles: profRows.map((p) => ({
      id: p.id,
      userId: p.userId,
      name: p.name,
      career: p.career,
      targetBoard: p.targetBoard,
      examDate: p.examDate,
      dailyHours: p.dailyHours,
      isActive: p.isActive,
    })),
    achievements: achRows.map((a) => ({
      id: a.id,
      badgeKey: a.badgeKey,
      title: a.title,
      description: a.description,
      unlockedAt: a.unlockedAt.toISOString(),
    })),
    summary: {
      totalAttempts: attSummary[0]?.total ?? 0,
      correctAttempts: attSummary[0]?.correct ?? 0,
      totalBankQuestions: qCountRow[0]?.count ?? 0,
    },
  };
}

export async function pgUpdatePreferences(
  userId: string,
  updates: {
    displayName?: string;
    preferredTheme?: 'light' | 'dark';
    dailyGoal?: number;
    pushEnabled?: boolean;
  },
): Promise<UserProfile> {
  const db = getPgDb();
  const patch: Partial<typeof usersTable.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof updates.displayName === 'string') {
    const cleaned = updates.displayName.trim();
    if (cleaned.length < 2 || cleaned.length > 60) {
      throw new Error('O nome de exibição deve ter entre 2 e 60 caracteres.');
    }
    patch.displayName = cleaned;
  }
  if (updates.preferredTheme === 'light' || updates.preferredTheme === 'dark') {
    patch.preferredTheme = updates.preferredTheme;
  }
  if (typeof updates.dailyGoal === 'number') {
    patch.dailyGoal = Math.max(5, Math.min(200, Math.round(updates.dailyGoal)));
  }
  if (typeof updates.pushEnabled === 'boolean') {
    patch.pushEnabled = updates.pushEnabled;
  }

  const [updated] = await db
    .update(usersTable)
    .set(patch)
    .where(eq(usersTable.id, userId))
    .returning();
  if (!updated) throw new Error('Usuário não encontrado.');
  return mapUser(updated);
}

export async function pgCreateStudyProfile(
  userId: string,
  payload: {
    name: string;
    career: string;
    targetBoard: string;
    examDate?: string | null;
    dailyHours?: number;
  },
): Promise<StudyGoalProfile> {
  const db = getPgDb();
  await db
    .update(studyProfilesTable)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(studyProfilesTable.userId, userId));

  const [created] = await db
    .insert(studyProfilesTable)
    .values({
      userId,
      name: clampStr(payload.name, 'Novo Edital', 2, 100),
      career: clampStr(payload.career, 'Tribunais', 2, 60),
      targetBoard: clampStr(payload.targetBoard, 'FGV', 2, 40),
      examDate: payload.examDate ? String(payload.examDate).trim().slice(0, 30) : null,
      dailyHours: Math.max(1, Math.min(18, Number(payload.dailyHours) || 3)),
      isActive: true,
    })
    .returning();

  if (!created) throw new Error('Falha ao criar perfil de estudos.');

  return {
    id: created.id,
    userId: created.userId,
    name: created.name,
    career: created.career,
    targetBoard: created.targetBoard,
    examDate: created.examDate,
    dailyHours: created.dailyHours,
    isActive: created.isActive,
  };
}

export async function pgActivateStudyProfile(userId: string, profileId: string): Promise<void> {
  const db = getPgDb();
  await db
    .update(studyProfilesTable)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(studyProfilesTable.userId, userId));
  await db
    .update(studyProfilesTable)
    .set({ isActive: true, updatedAt: new Date() })
    .where(and(eq(studyProfilesTable.id, profileId), eq(studyProfilesTable.userId, userId)));
}

export async function pgListAdminUsers(): Promise<AdminUserItem[]> {
  const db = getPgDb();
  const rows = await db.select().from(usersTable).orderBy(usersTable.createdAt);
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    displayName: r.displayName,
    role: (r.role as UserRole) || 'user',
    xp: r.xp,
    level: r.level,
    streakDays: r.streakDays,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function pgUpdateUserRole(
  targetUid: string,
  nextRole: UserRole,
): Promise<AdminUserItem> {
  const db = getPgDb();
  const [target] = await db.select().from(usersTable).where(eq(usersTable.id, targetUid)).limit(1);
  if (!target) throw new Error('Usuário não encontrado.');

  if (target.role === 'admin' && nextRole !== 'admin') {
    const adminCountResult = await db
      .select({ adminCount: sql<number>`count(*)::int` })
      .from(usersTable)
      .where(eq(usersTable.role, 'admin'));
    const adminCount = adminCountResult[0]?.adminCount ?? 0;
    if (adminCount <= 1) {
      throw new Error('Não é possível remover o último administrador ativo do sistema.');
    }
  }

  const [updated] = await db
    .update(usersTable)
    .set({ role: nextRole, updatedAt: new Date() })
    .where(eq(usersTable.id, targetUid))
    .returning();

  if (!updated) throw new Error('Falha ao atualizar papel do usuário.');

  return {
    id: updated.id,
    email: updated.email,
    displayName: updated.displayName,
    role: (updated.role as UserRole) || nextRole,
    xp: updated.xp,
    level: updated.level,
    streakDays: updated.streakDays,
    createdAt: updated.createdAt.toISOString(),
  };
}

interface QuestionCursor {
  /** Texto exato do `timestamptz` do Postgres (microsegundos preservados). */
  createdAt: string;
  id: string;
}

/**
 * Cursor opaco: data exata + UUID. `Date.toISOString()` trunca para ms e
 * saltaria linhas inseridas no mesmo lote (microsegundos), por isso o texto
 * vem de `created_at::text` no próprio banco.
 */
function encodeQuestionCursor(row: { createdAtText: string; id: string }): string {
  const cursor: QuestionCursor = { createdAt: row.createdAtText, id: row.id };
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

const POSTGRES_TIMESTAMP_TEXT =
  /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}(?::?\d{2})?|Z)?$/;

function decodeQuestionCursor(value: string): QuestionCursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as QuestionCursor;
    if (
      typeof parsed?.createdAt !== 'string' ||
      !POSTGRES_TIMESTAMP_TEXT.test(parsed.createdAt) ||
      typeof parsed?.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.id)
    ) {
      throw new Error('Formato inválido.');
    }
    return parsed;
  } catch {
    throw new Error('Cursor inválido.');
  }
}

/**
 * Listagem paginada no banco: FTS com índice GIN, filtros de status em SQL e
 * cursor (created_at, id). Nunca carrega o banco inteiro nem todos os attempts.
 */
export async function pgQueryQuestions(
  userId: string,
  filters: {
    board?: string;
    career?: string;
    subject?: string;
    difficulty?: string;
    sourceType?: string;
    status?: string;
    reviewStatus?: string;
    origin?: string;
    sourceKind?: string;
    search?: string;
    limitCount?: number;
    cursor?: string | undefined;
    includeTotal?: boolean;
    /** Ordenação: newest | oldest | difficulty. */
    orderBy?: string | undefined;
    viewerRole?: string;
  },
): Promise<QuestionPage> {
  const db = getPgDb();
  const conditions = [];
  const baseConditions = [];
  const isEditor = filters.viewerRole === 'admin' || filters.viewerRole === 'editor';

  if (isEditor) {
    if (filters.reviewStatus && filters.reviewStatus !== 'Todos') {
      baseConditions.push(eq(questionsTable.status, filters.reviewStatus));
    }
  } else {
    baseConditions.push(eq(questionsTable.status, 'approved'));
  }

  if (filters.board && filters.board !== 'Todas') {
    baseConditions.push(eq(questionsTable.board, filters.board));
  }
  if (filters.career && filters.career !== 'Todas') {
    baseConditions.push(eq(questionsTable.career, filters.career));
  }
  if (filters.subject && filters.subject !== 'Todas') {
    baseConditions.push(eq(questionsTable.subject, filters.subject));
  }
  if (filters.difficulty && filters.difficulty !== 'Todas') {
    baseConditions.push(eq(questionsTable.difficulty, filters.difficulty));
  }
  if (filters.sourceType && filters.sourceType !== 'Todos') {
    baseConditions.push(eq(questionsTable.sourceType, filters.sourceType));
  }
  if (filters.origin && filters.origin !== 'Todos') {
    baseConditions.push(eq(questionsTable.origin, filters.origin));
  }
  if (filters.sourceKind && filters.sourceKind !== 'Todos') {
    baseConditions.push(eq(questionsTable.sourceKind, filters.sourceKind));
  }
  if (filters.search?.trim()) {
    const term = normalizeSearchText(filters.search.trim()).slice(0, 200);
    if (term) {
      baseConditions.push(
        sql`${sql.identifier('search_vector')} @@ websearch_to_tsquery('portuguese', ${term})`,
      );
    }
  }

  const stateConditions = [eq(userQuestionStateTable.userId, userId)];
  if (filters.status === 'unanswered') {
    baseConditions.push(
      notExists(
        db
          .select({ id: userQuestionStateTable.questionId })
          .from(userQuestionStateTable)
          .where(
            and(
              ...stateConditions,
              eq(userQuestionStateTable.questionId, questionsTable.id),
              eq(userQuestionStateTable.isReset, false),
            ),
          ),
      ),
    );
  } else if (filters.status === 'wrong' || filters.status === 'correct') {
    baseConditions.push(
      exists(
        db
          .select({ id: userQuestionStateTable.questionId })
          .from(userQuestionStateTable)
          .where(
            and(
              ...stateConditions,
              eq(userQuestionStateTable.questionId, questionsTable.id),
              eq(userQuestionStateTable.isReset, false),
              eq(userQuestionStateTable.isCorrect, filters.status === 'correct'),
            ),
          ),
      ),
    );
  } else if (filters.status === 'bookmarked') {
    baseConditions.push(
      exists(
        db
          .select({ id: userQuestionStateTable.questionId })
          .from(userQuestionStateTable)
          .where(
            and(
              ...stateConditions,
              eq(userQuestionStateTable.questionId, questionsTable.id),
              eq(userQuestionStateTable.isBookmarked, true),
            ),
          ),
      ),
    );
  }
  conditions.push(...baseConditions);

  let cursor: QuestionCursor | null = null;
  if (filters.cursor) {
    cursor = decodeQuestionCursor(filters.cursor);
    conditions.push(
      or(
        sql`${questionsTable.createdAt} < ${cursor.createdAt}::timestamptz`,
        and(
          sql`${questionsTable.createdAt} = ${cursor.createdAt}::timestamptz`,
          lt(questionsTable.id, cursor.id),
        ),
      )!,
    );
  }

  const limit = Math.max(1, Math.min(100, Math.round(Number(filters.limitCount) || 40)));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  // Ordenação: newest (padrão), oldest, difficulty (mais difícil primeiro).
  const orderBy = filters.orderBy;
  const firstOrder =
    orderBy === 'oldest'
      ? asc(questionsTable.createdAt)
      : orderBy === 'difficulty'
        ? sql`CASE ${questionsTable.difficulty} WHEN 'Muito Difícil' THEN 5 WHEN 'Difícil' THEN 4 WHEN 'Média' THEN 3 WHEN 'Fácil' THEN 2 WHEN 'Muito Fácil' THEN 1 ELSE 0 END DESC`
        : desc(questionsTable.createdAt);

  const tieBreak = orderBy === 'oldest' ? asc(questionsTable.id) : desc(questionsTable.id);

  const rows = await db
    .select({
      ...getTableColumns(questionsTable),
      createdAtText: sql<string>`${questionsTable.createdAt}::text`,
    })
    .from(questionsTable)
    .where(where)
    .orderBy(firstOrder, tieBreak)
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const pageRows = rows.slice(0, limit);
  const pageIds = pageRows.map((row) => row.id);

  const attRows = pageIds.length
    ? await db
        .select()
        .from(questionAttemptsTable)
        .where(
          and(
            eq(questionAttemptsTable.userId, userId),
            eq(questionAttemptsTable.isCurrent, true),
            inArray(questionAttemptsTable.questionId, pageIds),
          ),
        )
        .orderBy(desc(questionAttemptsTable.createdAt))
    : [];

  const attemptMap = new Map<
    string,
    { selectedOption: string; isCorrect: boolean; isBookmarked: boolean }
  >();
  for (const att of attRows) {
    if (!attemptMap.has(att.questionId)) {
      attemptMap.set(att.questionId, {
        selectedOption: att.selectedOption,
        isCorrect: att.isCorrect,
        isBookmarked: att.isBookmarked,
      });
    }
  }

  // Bookmark vive no estado consolidado: também existe em questão ainda não respondida.
  const stateRows = pageIds.length
    ? await db
        .select()
        .from(userQuestionStateTable)
        .where(
          and(
            eq(userQuestionStateTable.userId, userId),
            inArray(userQuestionStateTable.questionId, pageIds),
          ),
        )
    : [];
  const bookmarkMap = new Map(stateRows.map((state) => [state.questionId, state.isBookmarked]));

  // includeTotal=0 evita COUNT(*); total volta zerado (não é número de itens da página).
  let total = 0;
  if (filters.includeTotal !== false) {
    const baseWhere = baseConditions.length > 0 ? and(...baseConditions) : undefined;
    const [countRow] = await db.select({ value: count() }).from(questionsTable).where(baseWhere);
    total = Number(countRow?.value ?? 0);
  }

  const last = pageRows.at(-1);
  return {
    questions: pageRows.map((row) =>
      mapQuestion(row, attemptMap.get(row.id) || null, bookmarkMap.get(row.id) ?? null, isEditor),
    ),
    total,
    hasMore,
    nextCursor: hasMore && last ? encodeQuestionCursor(last) : null,
  };
}

/** Tradução SQL de `canScoreQuestion`: gabarito, inferência aprovada ou legado. */
function scoreableQuestionFilter() {
  return or(
    isNull(questionsTable.answerOrigin),
    eq(questionsTable.answerOrigin, 'answer_key'),
    and(eq(questionsTable.answerOrigin, 'ai_inferred'), isNotNull(questionsTable.answerApprovedBy)),
  )!;
}

export async function pgFetchOfflinePack(limitCount = 100): Promise<QuestionItem[]> {
  const db = getPgDb();
  const limit = Math.max(1, Math.min(500, Math.round(Number(limitCount) || 100)));
  const rows = await db
    .select()
    .from(questionsTable)
    .where(and(eq(questionsTable.status, 'approved'), scoreableQuestionFilter()))
    .orderBy(desc(questionsTable.createdAt))
    .limit(limit);
  return rows.map((r) => mapQuestion(r, null));
}

export async function pgListFilterOptions(): Promise<FilterOptions> {
  const db = getPgDb();
  const base = eq(questionsTable.status, 'approved');

  const distinct = async (col: any) =>
    db.select({ value: col }).from(questionsTable).where(base).groupBy(col).orderBy(asc(col));

  const [
    boards,
    careers,
    subjects,
    topics,
    difficulties,
    sourceTypes,
    origins,
    sourceKinds,
    statuses,
    questionTypes,
    years,
  ] = await Promise.all([
    distinct(questionsTable.board),
    distinct(questionsTable.career),
    distinct(questionsTable.subject),
    distinct(questionsTable.topic),
    distinct(questionsTable.difficulty),
    distinct(questionsTable.sourceType),
    distinct(questionsTable.origin),
    distinct(questionsTable.sourceKind),
    distinct(questionsTable.status),
    distinct(questionsTable.questionType),
    distinct(questionsTable.year),
  ]);

  return {
    boards: boards.map((r) => String(r.value)).filter(Boolean),
    careers: careers.map((r) => String(r.value)).filter(Boolean),
    subjects: subjects.map((r) => String(r.value)).filter(Boolean),
    topics: topics.map((r) => String(r.value)).filter(Boolean),
    difficulties: difficulties.map((r) => String(r.value)).filter(Boolean),
    sourceTypes: sourceTypes.map((r) => String(r.value)).filter(Boolean),
    origins: origins.map((r) => String(r.value)).filter(Boolean),
    sourceKinds: sourceKinds.map((r) => String(r.value)).filter(Boolean),
    statuses: statuses.map((r) => String(r.value)).filter(Boolean),
    questionTypes: questionTypes.map((r) => String(r.value)).filter(Boolean),
    years: years.map((r) => Number(r.value)).filter(Boolean),
  };
}

export async function pgCreateManualQuestion(
  userId: string,
  payload: {
    board: string;
    career: string;
    subject: string;
    topic: string;
    organ: string;
    year: number;
    difficulty: string;
    questionType: 'multiple_choice' | 'true_false';
    statement: string;
    optionsJson: QuestionOption[];
    correctOption: string;
    commentary: string;
  },
): Promise<QuestionItem> {
  const db = getPgDb();
  const cleanBoard = clampStr(payload.board, 'FGV', 2, 40);
  const stamp = Date.now().toString().slice(-6);
  const code = `MAN-${cleanBoard.slice(0, 3).toUpperCase()}-${stamp}`;

  const normalized = normalizeQuestionFields({
    board: payload.board,
    career: payload.career,
    subject: payload.subject,
    topic: payload.topic,
    organ: payload.organ,
    difficulty: payload.difficulty,
    questionType: payload.questionType,
  });

  const [created] = await db
    .insert(questionsTable)
    .values({
      code,
      board: clampStr(normalized.board, 'FGV', 2, 40),
      career: clampStr(normalized.career, 'Tribunais', 2, 60),
      subject: clampStr(normalized.subject, 'Direito Constitucional', 2, 80),
      topic: clampStr(normalized.topic, 'Tópico Geral', 2, 140),
      organ: clampStr(normalized.organ, 'Órgão Público', 2, 100),
      year: Math.max(1990, Math.min(2035, Math.round(Number(payload.year) || 2025))),
      difficulty: normalized.difficulty,
      questionType: normalized.questionType,
      statement: clampStr(payload.statement, 'Enunciado da questão.', 10, 5000),
      optionsJson: payload.optionsJson.slice(0, 5),
      correctOption: clampStr(payload.correctOption.toUpperCase(), 'A', 1, 5),
      commentary: clampStr(
        payload.commentary,
        'Comentário cadastrado pela equipe editorial.',
        5,
        5000,
      ),
      sourceType: 'curated',
      origin: 'manual',
      sourceKind: 'concurso',
      status: 'approved',
      answerOrigin: 'answer_key',
      answerApprovedBy: userId,
      answerApprovedAt: new Date(),
      canonicalKey: canonicalQuestionKey(payload.statement, payload.optionsJson),
      createdByUserId: userId,
    })
    .returning();

  if (!created) throw new Error('Falha ao criar questão.');

  return mapQuestion(created, null, null, true);
}

export async function pgUpdateQuestion(
  questionId: string,
  payload: {
    board: string;
    career: string;
    subject: string;
    topic: string;
    organ: string;
    year: number;
    difficulty: string;
    questionType: 'multiple_choice' | 'true_false';
    statement: string;
    optionsJson: QuestionOption[];
    correctOption: string;
    commentary: string;
  },
  editorId?: string,
): Promise<QuestionItem> {
  const db = getPgDb();
  return db.transaction(async (tx) => {
    const current = editorId ? await loadQuestionForReview(tx, questionId) : null;

    const statement = clampStr(payload.statement, 'Enunciado da questão.', 10, 5000);
    const optionsJson = payload.optionsJson.slice(0, 5);
    const correctOption = clampStr(payload.correctOption.toUpperCase(), 'A', 1, 5);
    const answerEdited = current
      ? statement !== current.statement ||
        correctOption !== current.correctOption ||
        JSON.stringify(optionsJson) !== JSON.stringify(current.optionsJson)
      : false;

    // Trocar enunciado/opções/gabarito invalida a aprovação anterior: o curador
    // aprovou um conteúdo diferente do que passa a valer agora.
    const invalidation =
      answerEdited && (Boolean(current?.answerApprovedBy) || current?.status === 'approved')
        ? {
            answerApprovedBy: null,
            answerApprovedAt: null,
            // Gabarito oficial continua sendo gabarito; apenas perde a aprovação
            // e exige nova revisão porque o conteúdo avaliado mudou.
            answerOrigin: current?.answerOrigin === 'answer_key' ? 'answer_key' : 'ai_inferred',
            aiSuggestion: null,
            status: 'in_review',
          }
        : {};

    const [updated] = await tx
      .update(questionsTable)
      .set({
        ...invalidation,
        canonicalKey: canonicalQuestionKey(statement, optionsJson),
        version: sql`${questionsTable.version} + 1`,
        board: clampStr(normalizeBoard(payload.board), 'FGV', 2, 40),
        career: clampStr(normalizeCareer(payload.career), 'Tribunais', 2, 60),
        subject: clampStr(normalizeSubject(payload.subject), 'Direito Constitucional', 2, 80),
        topic: clampStr(collapseSpaces(payload.topic), 'Tópico Geral', 2, 140),
        organ: clampStr(collapseSpaces(payload.organ), 'Órgão Público', 2, 100),
        year: Math.max(1990, Math.min(2035, Math.round(Number(payload.year) || 2025))),
        difficulty: normalizeDifficulty(payload.difficulty),
        questionType: normalizeQuestionType(payload.questionType),
        statement,
        optionsJson,
        correctOption,
        commentary: clampStr(
          payload.commentary,
          'Comentário cadastrado pela equipe editorial.',
          5,
          5000,
        ),
        updatedAt: new Date(),
      })
      .where(
        current
          ? and(eq(questionsTable.id, questionId), eq(questionsTable.version, current.version))
          : eq(questionsTable.id, questionId),
      )
      .returning();

    if (!updated) throw new Error('Questão não encontrada ou alterada por outro editor.');
    if (editorId) {
      await tx.insert(questionRevisionsTable).values({
        questionId,
        editorId,
        version: updated.version,
        snapshot: {
          statement: updated.statement,
          correctOption: updated.correctOption,
          commentary: updated.commentary,
          ...(answerEdited ? { approvalInvalidated: true } : {}),
        },
      });
      if (answerEdited) {
        await tx.insert(questionReviewsTable).values({
          questionId,
          reviewerId: editorId,
          decision: 'answer_invalidated',
          note: 'Enunciado, opções ou gabarito alterados após aprovação.',
        });
      }
    }
    return mapQuestion(updated, null, null, true);
  });
}

/**
 * Exclusão lógica: histórico, tentativas e auditoria permanecem consultáveis.
 * Com revisor autenticado, a decisão é auditada como nas demais ações editoriais (ADR-0011).
 */
export async function pgDeleteQuestion(questionId: string, reviewerId?: string): Promise<void> {
  if (reviewerId) {
    await pgArchiveQuestion(questionId, reviewerId);
    return;
  }
  const db = getPgDb();
  await db
    .update(questionsTable)
    .set({ status: 'archived', version: sql`${questionsTable.version} + 1`, updatedAt: new Date() })
    .where(eq(questionsTable.id, questionId));
}

export async function pgSubmitAttempt(
  userId: string,
  payload: {
    questionId: string;
    selectedOption: string;
    timeSpentSec?: number;
    profileId?: string | null;
    isBookmarked?: boolean;
  },
  viewerRole?: string,
): Promise<{
  isCorrect: boolean;
  correctOption: string;
  commentary: string;
  xpEarned: number;
  scored: boolean;
  user: UserProfile | null;
}> {
  const db = getPgDb();
  const questionId = canonicalId(payload.questionId);
  let question!: typeof questionsTable.$inferSelect;
  let cleanOption = '';
  let isCorrect = false;
  let effectiveBookmark = false;
  let scored = false;
  let isPractice = false;
  let xpEarned = 0;

  await db.transaction(async (tx) => {
    // Serializa por questão e por usuário: duas abas não podem creditar XP duas vezes.
    await lockPracticePair(tx, userId, questionId);
    await assertOwnedStudyProfile(payload.profileId, userId, tx);

    const conditions = [eq(questionsTable.id, questionId)];
    // Gabarito/comentário de itens em curadoria não podem vazar por UUID.
    if (viewerRole !== 'admin' && viewerRole !== 'editor') {
      conditions.push(eq(questionsTable.status, 'approved'));
    }
    const [found] = await tx
      .select()
      .from(questionsTable)
      .where(and(...conditions))
      .limit(1);
    if (!found) throw new Error('Questão não encontrada.');
    question = found;

    const priorAttempts = await tx
      .select({ xpEarned: questionAttemptsTable.xpEarned })
      .from(questionAttemptsTable)
      .where(
        and(
          eq(questionAttemptsTable.userId, userId),
          eq(questionAttemptsTable.questionId, found.id),
        ),
      );
    const [priorState] = await tx
      .select({
        isBookmarked: userQuestionStateTable.isBookmarked,
        isReset: userQuestionStateTable.isReset,
      })
      .from(userQuestionStateTable)
      .where(
        and(
          eq(userQuestionStateTable.userId, userId),
          eq(userQuestionStateTable.questionId, found.id),
        ),
      )
      .limit(1);

    cleanOption = clampStr(payload.selectedOption.toUpperCase(), 'A', 1, 5);
    isCorrect = cleanOption === found.correctOption.trim().toUpperCase();
    // Quando o cliente informa o bookmark, ele é a intenção atual (marcar OU
    // desmarcar). Sem o campo, preserva-se o estado já consolidado.
    effectiveBookmark =
      typeof payload.isBookmarked === 'boolean'
        ? payload.isBookmarked
        : Boolean(priorState?.isBookmarked);

    // Qualquer resposta anterior — inclusive reset sem crédito de XP — transforma
    // a próxima em treino. A decisão vem do banco, nunca do cliente (ADR-0012).
    isPractice = priorAttempts.length > 0 || Boolean(priorState?.isReset);
    scored = canScoreQuestion(found) && !isPractice;
    xpEarned = scored ? (isCorrect ? 25 : 10) : 0;

    // Apenas a tentativa mais recente é corrente, inclusive em reenvios sem reset.
    await tx
      .update(questionAttemptsTable)
      .set({ isCurrent: false })
      .where(
        and(
          eq(questionAttemptsTable.userId, userId),
          eq(questionAttemptsTable.questionId, found.id),
          eq(questionAttemptsTable.isCurrent, true),
        ),
      );

    await tx.insert(questionAttemptsTable).values({
      userId,
      questionId: found.id,
      profileId: payload.profileId || null,
      subject: found.subject,
      topic: found.topic,
      board: found.board,
      selectedOption: cleanOption,
      isCorrect,
      timeSpentSec: Math.max(1, Math.min(3600, Math.round(Number(payload.timeSpentSec) || 45))),
      isBookmarked: effectiveBookmark,
      xpEarned,
      isPractice,
      isCurrent: true,
    });

    await tx
      .insert(userQuestionStateTable)
      .values({
        userId,
        questionId: found.id,
        isCorrect,
        isBookmarked: effectiveBookmark,
        attemptCount: 1,
        lastSelectedOption: cleanOption,
      })
      .onConflictDoUpdate({
        target: [userQuestionStateTable.userId, userQuestionStateTable.questionId],
        set: {
          isCorrect,
          isBookmarked: sql.raw('excluded."is_bookmarked"'),
          attemptCount: sql`${userQuestionStateTable.attemptCount} + 1`,
          lastSelectedOption: cleanOption,
          isReset: false,
          updatedAt: new Date(),
        },
      });

    if (scored) {
      await addXpAndCheckStreak(userId, xpEarned, tx);
      await awardAchievementIfMissing(
        userId,
        'first_question',
        'Primeira Questão Resolvida',
        'Iniciou sua jornada prática no banco de questões comentadas.',
        tx,
      );
    }
  });

  const updatedUser = await pgFindUserById(userId);

  return {
    isCorrect,
    correctOption: question.correctOption,
    commentary: question.commentary,
    xpEarned,
    scored,
    user: updatedUser,
  };
}

/**
 * Apaga a resposta visível do aluno para que ele refaça a questão como treino.
 * Histórico, XP creditado e bookmark permanecem intactos (ADR-0012).
 */
export async function pgResetQuestionAnswer(
  userId: string,
  rawQuestionId: string,
  viewerRole?: string,
): Promise<{ ok: true }> {
  const db = getPgDb();
  const questionId = canonicalId(rawQuestionId);
  await db.transaction(async (tx) => {
    // Mesmos locks do submit, na mesma ordem: reset e resposta não podem
    // interleavar e deixar uma tentativa corrente após o reset (ADR-0012).
    await lockPracticePair(tx, userId, questionId);

    const conditions = [eq(questionsTable.id, questionId)];
    if (viewerRole !== 'admin' && viewerRole !== 'editor') {
      conditions.push(eq(questionsTable.status, 'approved'));
    }
    const [question] = await tx
      .select({ id: questionsTable.id })
      .from(questionsTable)
      .where(and(...conditions))
      .limit(1);
    if (!question) throw new Error('Questão não encontrada.');

    await tx
      .update(questionAttemptsTable)
      .set({ isCurrent: false })
      .where(
        and(
          eq(questionAttemptsTable.userId, userId),
          eq(questionAttemptsTable.questionId, question.id),
          eq(questionAttemptsTable.isCurrent, true),
        ),
      );

    await tx
      .insert(userQuestionStateTable)
      .values({
        userId,
        questionId: question.id,
        isCorrect: false,
        isBookmarked: false,
        attemptCount: 0,
        lastSelectedOption: null,
        isReset: true,
      })
      .onConflictDoUpdate({
        target: [userQuestionStateTable.userId, userQuestionStateTable.questionId],
        set: {
          isCorrect: false,
          lastSelectedOption: null,
          isReset: true,
          updatedAt: new Date(),
        },
      });
  });

  return { ok: true };
}

/**
 * Bookmark é uma ação explícita do aluno e independe de haver tentativa.
 * A atribuição é exata — desfavoritar precisa apagar o estado anterior.
 */
export async function pgSetQuestionBookmark(
  userId: string,
  questionId: string,
  isBookmarked: boolean,
  viewerRole?: string,
): Promise<void> {
  const db = getPgDb();
  const conditions = [eq(questionsTable.id, questionId)];
  if (viewerRole !== 'admin' && viewerRole !== 'editor') {
    conditions.push(eq(questionsTable.status, 'approved'));
  }
  const [question] = await db
    .select({ id: questionsTable.id })
    .from(questionsTable)
    .where(and(...conditions))
    .limit(1);
  if (!question) throw new Error('Questão não encontrada.');

  await db
    .insert(userQuestionStateTable)
    .values({ userId, questionId, isBookmarked, isCorrect: false, attemptCount: 0 })
    .onConflictDoUpdate({
      target: [userQuestionStateTable.userId, userQuestionStateTable.questionId],
      set: {
        isBookmarked: sql.raw('excluded."is_bookmarked"'),
        updatedAt: new Date(),
      },
    });
}

export async function pgListPdfImports(): Promise<PdfImportHistory[]> {
  const db = getPgDb();
  const rows = await db
    .select()
    .from(pdfImportsTable)
    .where(ne(pdfImportsTable.status, 'archived'))
    .orderBy(desc(pdfImportsTable.createdAt));
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    fileName: r.fileName,
    board: r.board,
    career: r.career,
    year: r.year,
    extractedCount: r.extractedCount,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function pgCommitPdfQuestions(
  userId: string,
  payload: {
    title: string;
    fileName: string;
    board: string;
    career: string;
    year: number;
    origin?: 'official_exam' | 'doctrine';
    sourceKind?: 'concurso' | 'estudo';
    hasAnswerKey?: boolean;
    items: {
      subject: string;
      topic: string;
      organ: string;
      difficulty: string;
      questionType: string;
      statement: string;
      options: QuestionOption[];
      correctOption: string;
      commentary: string;
      aiSuggestion?: string;
      answerConfidence?: number;
      answerKeyLookup?: boolean;
    }[];
    metrics?:
      | {
          found?: number | undefined;
          duplicatesDiscarded?: number | undefined;
          failed?: number | undefined;
          retries?: number | undefined;
          durationMs?: number | undefined;
          partial?: boolean | undefined;
        }
      | undefined;
  },
): Promise<{ insertedCount: number; duplicateCount: number; user: UserProfile | null }> {
  const db = getPgDb();
  const cleanBoard = clampStr(payload.board, 'FGV', 2, 40);
  const cleanCareer = clampStr(payload.career, 'Tribunais', 2, 60);
  const cleanYear = Math.max(1990, Math.min(2035, Math.round(Number(payload.year) || 2025)));
  const cleanItems = payload.items.slice(0, 200);
  const stamp = Date.now().toString().slice(-6);
  const origin = payload.origin === 'doctrine' ? 'doctrine' : 'official_exam';
  const sourceKind = payload.sourceKind === 'estudo' ? 'estudo' : 'concurso';
  const fileHash = sourceFileHash({
    fileName: payload.fileName,
    title: payload.title,
    board: cleanBoard,
    career: cleanCareer,
    year: cleanYear,
  });
  const batch = await pgEnsureQuestionBatch({
    sourceType: 'pdf',
    fileHash,
    fileName: payload.fileName,
    title: payload.title,
    board: cleanBoard,
    career: cleanCareer,
    year: cleanYear,
    origin,
    sourceKind,
    requestedCount: cleanItems.length,
    createdBy: userId,
  });
  if (batch.reused) {
    return {
      insertedCount: 0,
      duplicateCount: cleanItems.length,
      user: await pgFindUserById(userId),
    };
  }

  const [pdfRow] = await db
    .insert(pdfImportsTable)
    .values({
      userId,
      title: clampStr(payload.title, 'Prova Importada', 2, 160),
      fileName: clampStr(payload.fileName, 'prova.pdf', 2, 160),
      board: cleanBoard,
      career: cleanCareer,
      year: cleanYear,
      extractedCount: cleanItems.length,
      status: 'processed',
    })
    .returning();

  if (!pdfRow) throw new Error('Falha ao registrar importação de PDF.');

  let inserted = 0;
  let duplicateCount = 0;
  if (cleanItems.length > 0) {
    const values = cleanItems.map((item, idx) => {
      const validOpts =
        Array.isArray(item.options) && item.options.length >= 2
          ? item.options.slice(0, 5)
          : [
              { key: 'C', text: 'Certo' },
              { key: 'E', text: 'Errado' },
            ];
      const correctOption = clampStr(
        String(item.correctOption || validOpts[0]?.key || 'A').toUpperCase(),
        'A',
        1,
        5,
      );
      const answerKeyApplied = (item as { answerKeyApplied?: boolean }).answerKeyApplied === true;
      const answerKeyLookup = item.answerKeyLookup === true;
      const divergence = checkAnswerKeyDivergence(item.aiSuggestion, correctOption);
      // Gabarito localizado pela IA não é gabarito oficial: entra como
      // inferência e só pontua depois da aprovação humana.
      const answerOrigin = answerKeyApplied && !answerKeyLookup ? 'answer_key' : 'ai_inferred';
      const rawConfidence = item.answerConfidence;
      const answerConfidence =
        typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
          ? Math.max(0, Math.min(1, rawConfidence))
          : null;
      return {
        code: `PDF-${cleanBoard.slice(0, 3).toUpperCase()}-${stamp}-${idx + 1}`,
        board: cleanBoard,
        career: cleanCareer,
        subject: clampStr(item.subject, 'Conhecimentos Gerais', 2, 80),
        topic: clampStr(item.topic, 'Tópico Extraído', 2, 140),
        organ: clampStr(item.organ || payload.title, 'Prova Personalizada', 2, 100),
        year: cleanYear,
        difficulty:
          item.difficulty === 'Fácil' || item.difficulty === 'Difícil' ? item.difficulty : 'Média',
        questionType: item.questionType === 'true_false' ? 'true_false' : 'multiple_choice',
        statement: clampStr(item.statement, 'Enunciado extraído do PDF.', 10, 5000),
        optionsJson: validOpts,
        correctOption,
        commentary: clampStr(item.commentary, 'Comentário gerado a partir do PDF.', 5, 5000),
        sourceType: 'pdf_import',
        origin,
        sourceKind,
        status: 'in_review',
        answerOrigin,
        answerConfidence,
        aiSuggestion: divergence.diverged
          ? divergence.inferredOption
          : item.aiSuggestion
            ? clampStr(item.aiSuggestion, '', 0, 5) || null
            : null,
        warnings: buildQuestionWarnings({
          hasAnswerKey: Boolean(payload.hasAnswerKey),
          hasInferredAnswer: !answerKeyApplied || answerKeyLookup,
          diverged: divergence.diverged,
          confidence: answerConfidence,
        }),
        canonicalKey: canonicalQuestionKey(item.statement, validOpts),
        batchId: batch.id,
        pdfImportId: pdfRow.id,
        createdByUserId: userId,
      };
    });
    // B4/B3: a chave do PDF é completa e é checada no banco antes do insert.
    const keys = values.map((value) => value.canonicalKey).filter((key): key is string => !!key);
    const knownKeys = new Set<string>();
    if (keys.length > 0) {
      const rows = await db
        .select({ key: questionsTable.canonicalKey })
        .from(questionsTable)
        .where(inArray(questionsTable.canonicalKey, keys));
      for (const row of rows) if (row.key) knownKeys.add(row.key);
    }
    const seenKeys = new Set<string>();
    const freshEntries = values
      .map((value, index) => ({ value, item: cleanItems[index], sourceNumber: String(index + 1) }))
      .filter(({ value }) => {
        const key = value.canonicalKey;
        if (!key) return true;
        if (knownKeys.has(key) || seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      });
    duplicateCount = values.length - freshEntries.length;

    if (freshEntries.length > 0) {
      const saved = await db
        .insert(questionsTable)
        .values(freshEntries.map((entry) => entry.value))
        .onConflictDoNothing()
        .returning({ id: questionsTable.id });
      inserted = saved.length;
      await pgSaveRawItems(
        batch.id,
        freshEntries.map((entry) => ({
          sourceNumber: entry.sourceNumber,
          statement: entry.value.statement,
          payload: entry.item ?? entry.value,
        })),
      );

      const duplicateScan = await pgDetectDuplicateCandidates({
        questionIds: saved.slice(0, 40).map((row) => row.id),
        reviewerId: userId,
      });
      const mergedIds = new Set(
        duplicateScan.pairs
          .filter((pair) => pair.decision === 'merge')
          .map((pair) => pair.candidateId),
      );
      inserted -= mergedIds.size;
      duplicateCount += mergedIds.size;
    }
  }

  await pgFinishQuestionBatch(batch.id, {
    imported: inserted,
    rejected: cleanItems.length - inserted,
  });
  const updatedUser = await addXpAndCheckStreak(userId, 60);
  await awardAchievementIfMissing(
    userId,
    'pdf_creator',
    'Curador de Provas PDF',
    'Transformou um caderno PDF em questões comentadas no banco.',
  );

  return { insertedCount: inserted, duplicateCount, user: updatedUser };
}

/** Arquiva a origem sem cascatear para questões, tentativas ou auditoria. */
export async function pgDeletePdfImport(pdfId: string): Promise<void> {
  const db = getPgDb();
  await db.update(pdfImportsTable).set({ status: 'archived' }).where(eq(pdfImportsTable.id, pdfId));
}

export async function pgListScrapeHistory(): Promise<ScrapeJobHistory[]> {
  const db = getPgDb();
  const rows = await db.select().from(scrapeJobsTable).orderBy(desc(scrapeJobsTable.ranAt));
  return rows.map((r) => ({
    id: r.id,
    sourceName: r.sourceName,
    sourceUrl: r.sourceUrl,
    board: r.board,
    career: r.career,
    questionsImported: r.questionsImported,
    status: r.status,
    summary: r.summary,
    ranAt: r.ranAt.toISOString(),
  }));
}

/** Lista todas as fontes oficiais cadastradas no banco (presets de seed + customizadas do admin). */
export async function pgListScrapeSources(): Promise<ScrapeSourcePreset[]> {
  const db = getPgDb();
  const rows = await db
    .select()
    .from(scrapeSourcesTable)
    .orderBy(desc(scrapeSourcesTable.createdAt));
  return rows.map((r) => ({
    id: r.id,
    name: r.sourceName,
    board: r.board,
    career: r.career,
    url: r.sourceUrl,
    description: r.description ?? '',
  }));
}

export async function pgCreateScrapeSource(
  userId: string,
  payload: {
    sourceName: string;
    sourceUrl: string;
    board: string;
    career: string;
    description?: string | null;
  },
): Promise<ScrapeSourcePreset> {
  const db = getPgDb();
  const [created] = await db
    .insert(scrapeSourcesTable)
    .values({
      userId,
      sourceName: clampStr(payload.sourceName, 'Nova Fonte', 2, 120),
      sourceUrl: String(payload.sourceUrl).trim().slice(0, 500),
      board: clampStr(payload.board, 'Cebraspe', 2, 40),
      career: clampStr(payload.career, 'Tribunais', 2, 60),
      description: payload.description ? String(payload.description).slice(0, 500) : null,
    })
    .returning();
  if (!created) throw new Error('Falha ao cadastrar fonte oficial.');
  return {
    id: created.id,
    name: created.sourceName,
    board: created.board,
    career: created.career,
    url: created.sourceUrl,
    description: created.description ?? '',
  };
}

export async function pgDeleteScrapeSource(sourceId: string): Promise<void> {
  const db = getPgDb();
  const [deleted] = await db
    .delete(scrapeSourcesTable)
    .where(eq(scrapeSourcesTable.id, sourceId))
    .returning({ id: scrapeSourcesTable.id });
  if (!deleted) throw new Error('Fonte não encontrada.');
}

export async function pgSaveScrapedQuestions(
  userId: string,
  payload: {
    sourceName: string;
    sourceUrl: string;
    board: string;
    career: string;
    summary: string;
    questions: {
      subject: string;
      topic: string;
      organ: string;
      difficulty: string;
      questionType: 'multiple_choice' | 'true_false';
      statement: string;
      options: QuestionOption[];
      correctOption: string;
      commentary: string;
      answerConfidence?: number;
    }[];
    /** Métricas da coleta, persistidas no resumo do job sem mudança de schema. */
    metrics?:
      | {
          found?: number | undefined;
          duplicatesDiscarded?: number | undefined;
          failed?: number | undefined;
          retries?: number | undefined;
          durationMs?: number | undefined;
          partial?: boolean | undefined;
        }
      | undefined;
  },
): Promise<{
  insertedCount: number;
  duplicateCount: number;
  questions: QuestionItem[];
  job: ScrapeJobHistory;
}> {
  const db = getPgDb();
  const boardNormalized = normalizeBoard(payload.board);
  const careerNormalized = normalizeCareer(payload.career);
  const cleanBoard = clampStr(boardNormalized, 'Cebraspe', 2, 40);
  const cleanCareer = clampStr(careerNormalized, 'Tribunais', 2, 60);
  const items = payload.questions.slice(0, 100);
  const stamp = Date.now().toString().slice(-6);
  const fileHash = sourceFileHash({
    fileName: payload.sourceUrl,
    title: payload.sourceName,
    board: cleanBoard,
    career: cleanCareer,
    year: 2025,
  });
  const batch = await pgEnsureQuestionBatch({
    sourceType: 'scrape',
    fileHash,
    fileName: payload.sourceName,
    title: payload.summary,
    board: cleanBoard,
    career: cleanCareer,
    year: 2025,
    origin: 'official_exam',
    sourceKind: 'concurso',
    requestedCount: items.length,
    createdBy: userId,
  });

  const values = items.map((item, idx) => {
    const validOpts =
      Array.isArray(item.options) && item.options.length >= 2
        ? item.options.slice(0, 5)
        : [
            { key: 'C', text: 'Certo' },
            { key: 'E', text: 'Errado' },
          ];
    return {
      code: `SCR-${cleanBoard.slice(0, 3).toUpperCase()}-${stamp}-${idx + 1}`,
      board: cleanBoard,
      career: cleanCareer,
      subject: clampStr(normalizeSubject(item.subject), 'Conhecimentos Gerais', 2, 80),
      topic: clampStr(collapseSpaces(item.topic), 'Edital Oficial', 2, 140),
      organ: clampStr(collapseSpaces(item.organ), payload.sourceName, 2, 100),
      year: 2025,
      difficulty: normalizeDifficulty(item.difficulty),
      questionType: normalizeQuestionType(item.questionType),
      statement: clampStr(item.statement, 'Enunciado coletado.', 10, 5000),
      optionsJson: validOpts,
      correctOption: clampStr(
        String(item.correctOption || validOpts[0]?.key || 'A').toUpperCase(),
        'A',
        1,
        5,
      ),
      commentary: clampStr(item.commentary, 'Comentário estruturado na coleta.', 5, 5000),
      sourceType: 'portal_scrape',
      origin: 'official_exam',
      sourceKind: 'concurso',
      status: 'in_review' as const,
      answerOrigin: 'ai_inferred' as const,
      answerConfidence:
        typeof item.answerConfidence === 'number' && Number.isFinite(item.answerConfidence)
          ? Math.max(0, Math.min(1, item.answerConfidence))
          : null,
      canonicalKey: canonicalQuestionKey(item.statement, validOpts),
      batchId: batch.id,
      createdByUserId: userId,
    };
  });

  let insertedQuestions: QuestionItem[] = [];
  let duplicateCount = 0;

  if (batch.reused) {
    // Lote idempotente: nada é reinserido; todas as questões são repetições.
    duplicateCount = values.length;
    await pgFinishQuestionBatch(batch.id, { imported: 0, rejected: 0 });
  } else if (values.length > 0) {
    // B3: checa a chave canônica no banco antes de inserir e contabiliza.
    const keys = values.map((value) => value.canonicalKey).filter((key): key is string => !!key);
    const knownKeys = new Set<string>();
    if (keys.length > 0) {
      const rows = await db
        .select({ key: questionsTable.canonicalKey })
        .from(questionsTable)
        .where(inArray(questionsTable.canonicalKey, keys));
      for (const row of rows) if (row.key) knownKeys.add(row.key);
    }
    const seenKeys = new Set<string>();
    const freshEntries = values
      .map((value, index) => ({ value, item: items[index], sourceNumber: String(index + 1) }))
      .filter(({ value }) => {
        const key = value.canonicalKey;
        if (!key) return true;
        if (knownKeys.has(key) || seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      });
    duplicateCount = values.length - freshEntries.length;

    if (freshEntries.length > 0) {
      const qRows = await db
        .insert(questionsTable)
        .values(freshEntries.map((entry) => entry.value))
        .onConflictDoNothing()
        .returning();
      insertedQuestions = qRows.map((r) => mapQuestion(r, null, null, true));
      await pgSaveRawItems(
        batch.id,
        freshEntries.map((entry) => ({
          sourceNumber: entry.sourceNumber,
          statement: entry.value.statement,
          payload: entry.item ?? entry.value,
        })),
      );

      // B1/B2: similaridade no mesmo escopo; merge óbvio é auditado.
      const duplicateScan = await pgDetectDuplicateCandidates({
        questionIds: qRows.slice(0, 40).map((row) => row.id),
        reviewerId: userId,
      });
      const mergedIds = new Set(
        duplicateScan.pairs
          .filter((pair) => pair.decision === 'merge')
          .map((pair) => pair.candidateId),
      );
      insertedQuestions = insertedQuestions.filter((question) => !mergedIds.has(question.id));
      duplicateCount += mergedIds.size;
    }
    await pgFinishQuestionBatch(batch.id, {
      imported: insertedQuestions.length,
      rejected: values.length - insertedQuestions.length,
    });
  }

  const metricNotes = payload.metrics
    ? [
        `${payload.metrics.found ?? 0} encontradas`,
        `${duplicateCount} duplicatas`,
        `${payload.metrics.failed ?? 0} falhas`,
        `${payload.metrics.retries ?? 0} retries`,
        `${payload.metrics.durationMs ?? 0}ms`,
        payload.metrics.partial ? 'parcial' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : duplicateCount > 0
      ? `${duplicateCount} duplicatas descartadas`
      : '';
  const summaryText = clampStr(
    [payload.summary, metricNotes].filter(Boolean).join(' | '),
    'Coleta concluída.',
    0,
    600,
  );

  const [jobRow] = await db
    .insert(scrapeJobsTable)
    .values({
      userId,
      sourceName: clampStr(payload.sourceName, 'Portal Oficial', 2, 160),
      sourceUrl: clampStr(payload.sourceUrl, 'https://www.cebraspe.org.br', 8, 500),
      board: cleanBoard,
      career: cleanCareer,
      questionsImported: insertedQuestions.length,
      status: 'completed',
      summary: summaryText,
    })
    .returning();

  if (!jobRow) throw new Error('Falha ao registrar job de coleta.');

  return {
    insertedCount: insertedQuestions.length,
    duplicateCount,
    questions: insertedQuestions,
    job: {
      id: jobRow.id,
      sourceName: jobRow.sourceName,
      sourceUrl: jobRow.sourceUrl,
      board: jobRow.board,
      career: jobRow.career,
      questionsImported: jobRow.questionsImported,
      status: jobRow.status,
      summary: jobRow.summary,
      ranAt: jobRow.ranAt.toISOString(),
    },
  };
}

export async function pgListMockExamsAndRankings(userId: string): Promise<{
  myExams: MockExamRecord[];
  rankings: RankingEntry[];
}> {
  const db = getPgDb();
  const [examRows, userRows, allExamStats] = await Promise.all([
    db
      .select()
      .from(mockExamsTable)
      .where(eq(mockExamsTable.userId, userId))
      .orderBy(desc(mockExamsTable.createdAt)),
    db.select().from(usersTable).orderBy(desc(usersTable.xp)).limit(20),
    db
      .select({
        userId: mockExamsTable.userId,
        bestScore: sql<number>`coalesce(max(${mockExamsTable.netScore}), 0)::int`,
        examsCount: sql<number>`count(*)::int`,
      })
      .from(mockExamsTable)
      .groupBy(mockExamsTable.userId),
  ]);

  const statMap = new Map(
    allExamStats.map((s) => [s.userId, { bestScore: s.bestScore, examsCount: s.examsCount }]),
  );

  return {
    myExams: examRows.map((e) => ({
      id: e.id,
      title: e.title,
      board: e.board,
      career: e.career,
      durationMinutes: e.durationMinutes,
      elapsedSeconds: e.elapsedSeconds,
      totalQuestions: e.totalQuestions,
      correctCount: e.correctCount,
      wrongCount: e.wrongCount,
      blankCount: e.blankCount,
      netScore: e.netScore,
      breakdownJson: e.breakdownJson,
      createdAt: e.createdAt.toISOString(),
    })),
    rankings: userRows.map((u) => {
      const s = statMap.get(u.id);
      return {
        userId: u.id,
        displayName: u.displayName ?? u.email.split('@')[0] ?? null,
        xp: u.xp,
        level: u.level,
        streakDays: u.streakDays,
        bestScore: s?.bestScore ?? 0,
        examsCount: s?.examsCount ?? 0,
      };
    }),
  };
}

export async function pgSubmitMockExam(
  userId: string,
  payload: {
    title: string;
    board: string;
    career: string;
    durationMinutes: number;
    elapsedSeconds: number;
    cebraspePenalty: boolean;
    questionIds: string[];
    answers: Record<string, string>;
  },
) {
  const db = getPgDb();
  const ids = [...new Set(payload.questionIds.map(String))].slice(0, 200);
  const qRows = ids.length
    ? await db
        .select()
        .from(questionsTable)
        .where(
          and(
            inArray(questionsTable.id, ids),
            eq(questionsTable.status, 'approved'),
            scoreableQuestionFilter(),
          ),
        )
    : [];
  const qMap = new Map(qRows.map((q) => [q.id, q]));
  const orderedQuestions = ids
    .map((id) => qMap.get(id))
    .filter((q): q is typeof questionsTable.$inferSelect => Boolean(q));

  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  const subjectMap = new Map<string, { total: number; correct: number }>();
  const detailedResults: {
    questionId: string;
    subject: string;
    statement: string;
    selectedOption: string | null;
    correctOption: string;
    isCorrect: boolean;
    commentary: string;
    sourceLabel: string;
  }[] = [];

  const perQSec = Math.max(
    15,
    Math.min(
      3600,
      Math.round((Number(payload.elapsedSeconds) || 300) / Math.max(1, orderedQuestions.length)),
    ),
  );

  const attemptInserts: (typeof questionAttemptsTable.$inferInsert)[] = [];

  for (const q of orderedQuestions) {
    const bucket = subjectMap.get(q.subject) || { total: 0, correct: 0 };
    bucket.total += 1;

    const sel = payload.answers[q.id] ? String(payload.answers[q.id]).trim().toUpperCase() : null;
    const isCorrect = sel !== null && sel === q.correctOption.trim().toUpperCase();

    if (!sel) {
      blankCount += 1;
    } else if (isCorrect) {
      correctCount += 1;
      bucket.correct += 1;
    } else {
      wrongCount += 1;
    }
    subjectMap.set(q.subject, bucket);

    if (sel) {
      attemptInserts.push({
        userId,
        questionId: q.id,
        subject: q.subject,
        topic: q.topic,
        board: q.board,
        selectedOption: clampStr(sel, 'A', 1, 5),
        isCorrect,
        timeSpentSec: perQSec,
        // Erro em simulado não é bookmark: favoritar é decisão explícita do aluno.
        isBookmarked: false,
      });
    }

    detailedResults.push({
      questionId: q.id,
      subject: q.subject,
      statement: q.statement,
      selectedOption: sel,
      correctOption: q.correctOption,
      isCorrect,
      commentary: q.commentary,
      sourceLabel: sourceLabelFor(q.origin, q.sourceKind, q.answerOrigin),
    });
  }

  const scored = orderedQuestions.some((question) => canScoreQuestion(question));
  const lockedIds = [
    ...new Set(attemptInserts.map((attempt) => canonicalId(attempt.questionId))),
  ].sort();
  let examRow!: typeof mockExamsTable.$inferSelect;

  await db.transaction(async (tx) => {
    // Lock de par para todas as questões em ordem determinística e só depois o
    // lock de usuário: mesma ordem de submit/reset, sem inverter a aquisição.
    for (const id of lockedIds) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}), hashtext(${id}))`);
    }
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);

    if (attemptInserts.length > 0) {
      await tx
        .update(questionAttemptsTable)
        .set({ isCurrent: false })
        .where(
          and(
            eq(questionAttemptsTable.userId, userId),
            inArray(questionAttemptsTable.questionId, lockedIds),
            eq(questionAttemptsTable.isCurrent, true),
          ),
        );
      await tx.insert(questionAttemptsTable).values(
        attemptInserts.map((attempt) => ({
          ...attempt,
          xpEarned: 0,
          isPractice: false,
          isCurrent: true,
        })),
      );
      await tx
        .insert(userQuestionStateTable)
        .values(
          attemptInserts.map((attempt) => ({
            userId: attempt.userId,
            questionId: attempt.questionId,
            isCorrect: attempt.isCorrect,
            isBookmarked: attempt.isBookmarked,
            attemptCount: 1,
            lastSelectedOption: attempt.selectedOption,
          })),
        )
        .onConflictDoUpdate({
          target: [userQuestionStateTable.userId, userQuestionStateTable.questionId],
          set: {
            isCorrect: sql.raw('excluded."is_correct"'),
            // Simulado não altera bookmark; apenas a rota explícita pode mudá-lo.
            attemptCount: sql`${userQuestionStateTable.attemptCount} + 1`,
            lastSelectedOption: sql.raw('excluded."last_selected_option"'),
            isReset: false,
            updatedAt: new Date(),
          },
        });
    }

    const rawNet = payload.cebraspePenalty ? Math.max(0, correctCount - wrongCount) : correctCount;
    const netScore =
      orderedQuestions.length > 0 ? Math.round((rawNet / orderedQuestions.length) * 100) : 0;

    const breakdownJson = Array.from(subjectMap.entries()).map(([subject, val]) => ({
      subject,
      total: val.total,
      correct: val.correct,
    }));

    const [row] = await tx
      .insert(mockExamsTable)
      .values({
        userId,
        title: clampStr(payload.title, 'Simulado Personalizado', 2, 140),
        board: clampStr(payload.board, 'Todas', 2, 40),
        career: clampStr(payload.career, 'Todas', 2, 60),
        durationMinutes: Math.max(
          1,
          Math.min(360, Math.round(Number(payload.durationMinutes) || 20)),
        ),
        elapsedSeconds: Math.max(
          0,
          Math.min(21600, Math.round(Number(payload.elapsedSeconds) || 0)),
        ),
        totalQuestions: orderedQuestions.length,
        correctCount,
        wrongCount,
        blankCount,
        netScore,
        status: 'completed',
        breakdownJson:
          breakdownJson.length > 0
            ? breakdownJson
            : [
                {
                  subject: 'Geral',
                  total: orderedQuestions.length,
                  correct: correctCount,
                },
              ],
      })
      .returning();
    if (!row) throw new Error('Falha ao registrar simulado.');
    examRow = row;

    if (scored) {
      await addXpAndCheckStreak(userId, 100, tx);
      await awardAchievementIfMissing(
        userId,
        'simulado_finisher',
        'Maratonista de Simulado',
        'Concluiu um simulado cronometrado completo com diagnóstico.',
        tx,
      );
    }
  });

  if (!examRow) throw new Error('Falha ao registrar simulado.');

  const updatedUser = await pgFindUserById(userId);

  return {
    exam: {
      id: examRow.id,
      title: examRow.title,
      board: examRow.board,
      career: examRow.career,
      durationMinutes: examRow.durationMinutes,
      elapsedSeconds: examRow.elapsedSeconds,
      totalQuestions: examRow.totalQuestions,
      correctCount: examRow.correctCount,
      wrongCount: examRow.wrongCount,
      blankCount: examRow.blankCount,
      netScore: examRow.netScore,
      breakdownJson: examRow.breakdownJson,
      createdAt: examRow.createdAt.toISOString(),
    },
    detailedResults,
    scored,
    user: updatedUser,
  };
}

export async function pgGetAnalytics(userId: string): Promise<{
  subjectStats: SubjectStat[];
  recentErrors: { subject: string; topic: string; board: string }[];
}> {
  const db = getPgDb();
  const attempts = await db
    .select()
    .from(questionAttemptsTable)
    .where(eq(questionAttemptsTable.userId, userId))
    .orderBy(desc(questionAttemptsTable.createdAt));

  const buckets = new Map<string, { total: number; correct: number; totalSec: number }>();
  for (const att of attempts) {
    const b = buckets.get(att.subject) || {
      total: 0,
      correct: 0,
      totalSec: 0,
    };
    b.total += 1;
    if (att.isCorrect) b.correct += 1;
    b.totalSec += att.timeSpentSec;
    buckets.set(att.subject, b);
  }

  return {
    subjectStats: Array.from(buckets.entries()).map(([subject, b]) => ({
      subject,
      total: b.total,
      correct: b.correct,
      avgSeconds: Math.round(b.totalSec / Math.max(1, b.total)),
    })),
    recentErrors: attempts
      .filter((a) => !a.isCorrect)
      .slice(0, 12)
      .map((a) => ({
        subject: a.subject,
        topic: a.topic,
        board: a.board,
      })),
  };
}

export async function pgListSchedules(userId: string): Promise<StudyScheduleItem[]> {
  const db = getPgDb();
  const rows = await db
    .select()
    .from(studySchedulesTable)
    .where(eq(studySchedulesTable.userId, userId))
    .orderBy(studySchedulesTable.dayOfWeek, studySchedulesTable.startTime);
  return rows.map((r) => ({
    id: r.id,
    dayOfWeek: r.dayOfWeek,
    startTime: r.startTime,
    durationMinutes: r.durationMinutes,
    subject: r.subject,
    focusType: r.focusType,
    completed: r.completed,
    calendarEventId: r.calendarEventId,
  }));
}

export async function pgCreateSchedule(
  userId: string,
  payload: {
    dayOfWeek: number;
    startTime: string;
    durationMinutes: number;
    subject: string;
    focusType: string;
  },
): Promise<StudyScheduleItem> {
  const db = getPgDb();
  const [created] = await db
    .insert(studySchedulesTable)
    .values({
      userId,
      dayOfWeek: Math.max(0, Math.min(6, Math.round(Number(payload.dayOfWeek) || 0))),
      startTime: clampStr(payload.startTime, '19:00', 4, 10),
      durationMinutes: Math.max(
        10,
        Math.min(480, Math.round(Number(payload.durationMinutes) || 90)),
      ),
      subject: clampStr(payload.subject, 'Disciplina', 2, 100),
      focusType: clampStr(payload.focusType, 'Questões', 2, 40),
      completed: false,
    })
    .returning();

  if (!created) throw new Error('Falha ao criar agenda de estudo.');

  return {
    id: created.id,
    dayOfWeek: created.dayOfWeek,
    startTime: created.startTime,
    durationMinutes: created.durationMinutes,
    subject: created.subject,
    focusType: created.focusType,
    completed: created.completed,
    calendarEventId: created.calendarEventId,
  };
}

export async function pgUpdateSchedule(
  userId: string,
  scheduleId: string,
  updates: { completed?: boolean; calendarEventId?: string },
): Promise<StudyScheduleItem> {
  const db = getPgDb();
  const patch: Partial<typeof studySchedulesTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (typeof updates.completed === 'boolean') {
    patch.completed = updates.completed;
  }
  if (typeof updates.calendarEventId === 'string' && updates.calendarEventId) {
    patch.calendarEventId = updates.calendarEventId.slice(0, 256);
  }

  const [updated] = await db
    .update(studySchedulesTable)
    .set(patch)
    .where(and(eq(studySchedulesTable.id, scheduleId), eq(studySchedulesTable.userId, userId)))
    .returning();
  if (!updated) throw new Error('Sessão do cronograma não encontrada.');

  return {
    id: updated.id,
    dayOfWeek: updated.dayOfWeek,
    startTime: updated.startTime,
    durationMinutes: updated.durationMinutes,
    subject: updated.subject,
    focusType: updated.focusType,
    completed: updated.completed,
    calendarEventId: updated.calendarEventId,
  };
}

export async function pgDeleteSchedule(userId: string, scheduleId: string): Promise<void> {
  const db = getPgDb();
  await db
    .delete(studySchedulesTable)
    .where(and(eq(studySchedulesTable.id, scheduleId), eq(studySchedulesTable.userId, userId)));
}

export async function pgExportBackup(userId: string) {
  const db = getPgDb();
  const [[userRow], profiles, schedules, mockExams] = await Promise.all([
    db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1),
    db.select().from(studyProfilesTable).where(eq(studyProfilesTable.userId, userId)),
    db.select().from(studySchedulesTable).where(eq(studySchedulesTable.userId, userId)),
    db.select().from(mockExamsTable).where(eq(mockExamsTable.userId, userId)),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    platform: 'AprovaFoco',
    user: userRow
      ? {
          email: userRow.email,
          displayName: userRow.displayName,
          xp: userRow.xp,
          level: userRow.level,
          streakDays: userRow.streakDays,
        }
      : null,
    profiles,
    schedules,
    mockExams,
  };
}

export async function pgListForumPosts(): Promise<ForumPostItem[]> {
  const db = getPgDb();
  const rows = await db
    .select()
    .from(forumPostsTable)
    .orderBy(desc(forumPostsTable.createdAt))
    .limit(40);
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      questionId: r.questionId,
      subject: r.subject,
      title: r.title,
      body: r.body,
      authorId: r.userId,
      authorName: r.authorName,
      pinnedAchievements: r.userId ? await pgListPinnedAchievements(r.userId) : [],
      upvotes: r.upvotes,
      repliesJson: Array.isArray(r.repliesJson) ? r.repliesJson : [],
      createdAt: r.createdAt.toISOString(),
    })),
  );
}

export async function pgCreateForumPost(
  userId: string,
  authorName: string,
  payload: {
    title: string;
    body: string;
    subject: string;
    questionId?: string | null;
  },
): Promise<ForumPostItem> {
  const db = getPgDb();
  const [created] = await db
    .insert(forumPostsTable)
    .values({
      userId,
      questionId: payload.questionId || null,
      subject: clampStr(payload.subject, 'Direito Constitucional', 2, 80),
      title: clampStr(payload.title, 'Dúvida de estudo', 3, 140),
      body: clampStr(payload.body, 'Descrição da dúvida.', 3, 3000),
      authorName: clampStr(authorName, 'Estudante', 1, 60),
      upvotes: 1,
      repliesJson: [],
    })
    .returning();

  if (!created) throw new Error('Falha ao criar postagem do fórum.');

  return {
    id: created.id,
    questionId: created.questionId,
    subject: created.subject,
    title: created.title,
    body: created.body,
    authorName: created.authorName,
    upvotes: created.upvotes,
    repliesJson: created.repliesJson,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function pgReplyForumPost(
  postId: string,
  authorName: string,
  text: string,
): Promise<ForumPostItem> {
  const db = getPgDb();
  const [existing] = await db
    .select()
    .from(forumPostsTable)
    .where(eq(forumPostsTable.id, postId))
    .limit(1);
  if (!existing) throw new Error('Tópico não encontrado.');

  const updatedReplies = [
    ...(Array.isArray(existing.repliesJson) ? existing.repliesJson : []),
    {
      id: `${Date.now()}`,
      author: clampStr(authorName, 'Estudante', 1, 60),
      text: text.trim().slice(0, 1200),
      createdAt: new Date().toISOString(),
    },
  ];

  const [updated] = await db
    .update(forumPostsTable)
    .set({ repliesJson: updatedReplies, updatedAt: new Date() })
    .where(eq(forumPostsTable.id, postId))
    .returning();

  if (!updated) throw new Error('Tópico não encontrado.');

  return {
    id: updated.id,
    questionId: updated.questionId,
    subject: updated.subject,
    title: updated.title,
    body: updated.body,
    authorName: updated.authorName,
    upvotes: updated.upvotes,
    repliesJson: updated.repliesJson,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function pgUpvoteForumPost(postId: string): Promise<ForumPostItem> {
  const db = getPgDb();
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(forumPostsTable)
      .set({
        upvotes: sql`${forumPostsTable.upvotes} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(forumPostsTable.id, postId))
      .returning();
    if (!updated) throw new Error('Tópico não encontrado.');

    // O gatilho de comunidade premia o autor do tópico, nunca quem curtiu.
    if (updated.userId) {
      await evaluateAchievements(
        updated.userId,
        { kind: 'forum_upvote', authorId: updated.userId },
        tx,
      );
    }

    return {
      id: updated.id,
      questionId: updated.questionId,
      subject: updated.subject,
      title: updated.title,
      body: updated.body,
      authorName: updated.authorName,
      upvotes: updated.upvotes,
      repliesJson: updated.repliesJson,
      createdAt: updated.createdAt.toISOString(),
    };
  });
}

export async function pgListChatMessages(room: string): Promise<ChatMessageItem[]> {
  const db = getPgDb();
  const rows = await db
    .select()
    .from(chatMessagesTable)
    .where(eq(chatMessagesTable.room, room))
    .orderBy(desc(chatMessagesTable.createdAt))
    .limit(50);

  return rows.reverse().map((r) => ({
    id: r.id,
    room: r.room,
    authorName: r.authorName,
    authorLevel: r.authorLevel,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function pgSaveChatMessage(
  userId: string,
  authorName: string,
  authorLevel: number,
  room: string,
  message: string,
): Promise<ChatMessageItem> {
  const db = getPgDb();
  const [created] = await db
    .insert(chatMessagesTable)
    .values({
      userId,
      room: clampStr(room, 'geral', 2, 40),
      authorName: clampStr(authorName, 'Estudante', 1, 60),
      authorLevel: Math.max(1, Math.min(1000, authorLevel || 1)),
      message: clampStr(message, 'Mensagem', 1, 800),
    })
    .returning();

  if (!created) throw new Error('Falha ao criar mensagem.');

  return {
    id: created.id,
    room: created.room,
    authorName: created.authorName,
    authorLevel: created.authorLevel,
    message: created.message,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function pgFindUserById(userId: string): Promise<UserProfile | null> {
  const db = getPgDb();
  const [row] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  return row ? mapUser(row) : null;
}

export async function pgFindQuestionById(
  questionId: string,
  userId?: string,
  viewerRole?: string,
): Promise<QuestionItem | null> {
  const db = getPgDb();
  const conditions = [eq(questionsTable.id, questionId)];
  // Itens em curadoria só são visíveis para admin/editor; UUID vazado não basta.
  if (viewerRole !== 'admin' && viewerRole !== 'editor') {
    conditions.push(eq(questionsTable.status, 'approved'));
  }
  const [row] = await db
    .select()
    .from(questionsTable)
    .where(and(...conditions))
    .limit(1);
  if (!row) return null;

  let attempt: {
    selectedOption: string;
    isCorrect: boolean;
    isBookmarked: boolean;
  } | null = null;
  let bookmarkState: boolean | null = null;

  if (userId) {
    const [att] = await db
      .select()
      .from(questionAttemptsTable)
      .where(
        and(
          eq(questionAttemptsTable.userId, userId),
          eq(questionAttemptsTable.questionId, questionId),
          eq(questionAttemptsTable.isCurrent, true),
        ),
      )
      .orderBy(desc(questionAttemptsTable.createdAt))
      .limit(1);
    if (att) {
      attempt = {
        selectedOption: att.selectedOption,
        isCorrect: att.isCorrect,
        isBookmarked: att.isBookmarked,
      };
    }

    const [state] = await db
      .select({ isBookmarked: userQuestionStateTable.isBookmarked })
      .from(userQuestionStateTable)
      .where(
        and(
          eq(userQuestionStateTable.userId, userId),
          eq(userQuestionStateTable.questionId, questionId),
        ),
      )
      .limit(1);
    bookmarkState = state?.isBookmarked ?? null;
  }

  return mapQuestion(
    row,
    attempt,
    bookmarkState,
    viewerRole === 'admin' || viewerRole === 'editor',
  );
}

export async function pgFindMockExamById(
  examId: string,
  userId: string,
): Promise<MockExamRecord | null> {
  const db = getPgDb();
  const [row] = await db
    .select()
    .from(mockExamsTable)
    .where(and(eq(mockExamsTable.id, examId), eq(mockExamsTable.userId, userId)))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    board: row.board,
    career: row.career,
    durationMinutes: row.durationMinutes,
    elapsedSeconds: row.elapsedSeconds,
    totalQuestions: row.totalQuestions,
    correctCount: row.correctCount,
    wrongCount: row.wrongCount,
    blankCount: row.blankCount,
    netScore: row.netScore,
    breakdownJson: row.breakdownJson,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function pgFindPdfImportById(pdfId: string): Promise<PdfImportHistory | null> {
  const db = getPgDb();
  const [row] = await db
    .select()
    .from(pdfImportsTable)
    .where(eq(pdfImportsTable.id, pdfId))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    fileName: row.fileName,
    board: row.board,
    career: row.career,
    year: row.year,
    extractedCount: row.extractedCount,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type AiProviderRow = typeof aiProvidersTable.$inferSelect;

function mapAiProvider(row: AiProviderRow): ProviderWithKey {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    kind: row.kind as AiProviderItem['kind'],
    model: row.model,
    baseUrl: row.baseUrl,
    preset: row.preset ?? null,
    secretRef: row.secretRef ?? null,
    applications: row.applications ?? [],
    keyHint: row.keyHint,
    tier: row.tier as AiProviderItem['tier'],
    priority: row.priority,
    enabled: row.enabled,
    isRouter: row.isRouter,
    timeoutMs: row.timeoutMs,
    maxOutputTokens: row.maxOutputTokens,
    configured: Boolean(decryptProviderKey(row.apiKeyCiphertext)),
    lastTestStatus: row.lastTestStatus as AiProviderItem['lastTestStatus'],
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    lastTestError: row.lastTestError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    // Campo interno: nunca deve sair da camada servidor (as rotas fazem sanitização).
    apiKeyCiphertext: row.apiKeyCiphertext,
  };
}

async function uniqueProviderSlug(desired: string, excludeId?: string): Promise<string> {
  const base = desired.replace(/-+$/, '').slice(0, 40);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${attempt + 1}`;
    const candidate = `${base.slice(0, 40 - suffix.length)}${suffix}`;
    const [existing] = await getPgDb()
      .select({ id: aiProvidersTable.id })
      .from(aiProvidersTable)
      .where(eq(aiProvidersTable.slug, candidate))
      .limit(1);
    if (!existing || existing.id === excludeId) return candidate;
  }
  throw new Error('Não foi possível gerar um identificador único para o provedor.');
}

export async function pgListAiProviders(): Promise<ProviderWithKey[]> {
  const rows = await getPgDb()
    .select()
    .from(aiProvidersTable)
    .orderBy(
      asc(aiProvidersTable.tier),
      asc(aiProvidersTable.priority),
      asc(aiProvidersTable.slug),
    );
  return rows.map(mapAiProvider);
}

export async function pgFindAiProvider(id: string): Promise<ProviderWithKey | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const [row] = await getPgDb()
    .select()
    .from(aiProvidersTable)
    .where(eq(aiProvidersTable.id, id))
    .limit(1);
  return row ? mapAiProvider(row) : null;
}

export async function pgCreateAiProvider(input: AiProviderMutation): Promise<ProviderWithKey> {
  const { input: payload, apiKey } = normalizeProviderInput(input);
  // A criptografia só é exigida quando há uma chave para salvar.
  if (apiKey) {
    assertProviderEncryptionConfigured();
  }
  const countResult = await getPgDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(aiProvidersTable);
  const count = countResult[0]?.count ?? 0;
  if (count >= MAX_PROVIDERS) {
    throw new Error(`Limite de ${MAX_PROVIDERS} provedores atingido.`);
  }
  const slug = await uniqueProviderSlug(slugifyProviderName(payload.displayName));
  const [row] = await getPgDb()
    .insert(aiProvidersTable)
    .values({
      slug,
      displayName: payload.displayName,
      kind: payload.kind,
      model: payload.model,
      baseUrl: payload.baseUrl,
      preset: payload.preset ?? null,
      applications: payload.applications,
      ...(apiKey
        ? {
            apiKeyCiphertext: encryptProviderKey(apiKey),
            keyHint: providerKeyHint(apiKey),
          }
        : {}),
      tier: payload.tier,
      priority: payload.priority,
      enabled: payload.enabled,
      isRouter: payload.isRouter,
      timeoutMs: payload.timeoutMs,
      maxOutputTokens: payload.maxOutputTokens,
    })
    .returning();
  if (!row) throw new Error('Falha ao criar provedor de IA.');
  invalidateProviderCache();
  return mapAiProvider(row);
}

export async function pgUpdateAiProvider(
  id: string,
  patch: Partial<AiProviderMutation>,
): Promise<ProviderWithKey> {
  if (!UUID_PATTERN.test(id)) throw new Error('Provedor não encontrado.');
  const [current] = await getPgDb()
    .select()
    .from(aiProvidersTable)
    .where(eq(aiProvidersTable.id, id))
    .limit(1);
  if (!current) throw new Error('Provedor não encontrado.');
  const clearingKey = Object.hasOwn(patch, 'apiKey') && patch.apiKey === null;
  const {
    input: payload,
    apiKey,
    clearApiKey,
  } = normalizeProviderInput(
    { ...mapAiProvider(current), ...patch },
    { forcedSlug: current.slug, requireApiKey: false, allowClearApiKey: clearingKey },
  );
  const desiredSlug = slugifyProviderName(payload.displayName);
  const slug =
    desiredSlug === current.slug ? current.slug : await uniqueProviderSlug(desiredSlug, current.id);
  if (apiKey) assertProviderEncryptionConfigured();
  const [row] = await getPgDb()
    .update(aiProvidersTable)
    .set({
      slug,
      displayName: payload.displayName,
      kind: payload.kind,
      model: payload.model,
      baseUrl: payload.baseUrl,
      preset: payload.preset ?? null,
      applications: payload.applications,
      ...(clearApiKey
        ? { apiKeyCiphertext: null, keyHint: null }
        : apiKey
          ? { apiKeyCiphertext: encryptProviderKey(apiKey), keyHint: providerKeyHint(apiKey) }
          : {}),
      tier: payload.tier,
      priority: payload.priority,
      enabled: payload.enabled,
      isRouter: payload.isRouter,
      timeoutMs: payload.timeoutMs,
      maxOutputTokens: payload.maxOutputTokens,
      updatedAt: new Date(),
    })
    .where(eq(aiProvidersTable.id, id))
    .returning();
  if (!row) throw new Error('Falha ao atualizar provedor de IA.');
  invalidateProviderCache();
  return mapAiProvider(row);
}

export async function pgDeleteAiProvider(id: string): Promise<void> {
  if (!UUID_PATTERN.test(id)) throw new Error('Provedor não encontrado.');
  await getPgDb().delete(aiProvidersTable).where(eq(aiProvidersTable.id, id));
  invalidateProviderCache();
}

export async function pgReorderAiProviders(ids: string[]): Promise<AiProviderItem[]> {
  if (!Array.isArray(ids) || ids.length > MAX_PROVIDERS) {
    throw new Error(`Lista inválida: no máximo ${MAX_PROVIDERS} provedores.`);
  }
  if (ids.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
    throw new Error('Lista de provedores inválida.');
  }
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw new Error('Provedor duplicado na ordem informada.');

  const existing = await pgListAiProviders();
  if (
    unique.length !== existing.length ||
    existing.some((provider) => !unique.includes(provider.id))
  ) {
    throw new Error('A ordem deve conter exatamente os provedores cadastrados.');
  }
  if (unique.length === 0) return [];

  // Uma única UPDATE com CASE: evita transação longa e contenção de lock.
  const cases = sql.join(
    unique.map((id, index) => sql`when ${id} then ${index}`),
    sql` `,
  );
  await getPgDb()
    .update(aiProvidersTable)
    .set({
      priority: sql<number>`case ${aiProvidersTable.id} ${cases} else ${aiProvidersTable.priority} end`,
      updatedAt: new Date(),
    })
    .where(inArray(aiProvidersTable.id, unique));
  invalidateProviderCache();
  return pgListAiProviders();
}

export async function pgRecordAiProviderTest(
  id: string,
  status: AiProviderTestStatus,
  _latencyMs: number,
  error?: string | null,
): Promise<void> {
  if (!UUID_PATTERN.test(id)) return;
  await getPgDb()
    .update(aiProvidersTable)
    .set({
      lastTestStatus: status,
      lastTestedAt: new Date(),
      lastTestError: error ? clampStr(error, 'Falha no teste de conexão.', 4, 500) : null,
      updatedAt: new Date(),
    })
    .where(eq(aiProvidersTable.id, id));
}
