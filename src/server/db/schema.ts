import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { MemoryAnswerRecord } from '../../shared/games/memory.ts';
import type { TrilhaAnswerRecord, TrilhaTile } from '../../shared/games/trilha.ts';

export const usersTable = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull(),
    // Legado: o Better Auth guarda o hash da credencial em accounts.password.
    passwordHash: text('password_hash'),
    displayName: text('display_name'),
    avatarUrl: text('avatar_url'),
    emailVerified: boolean('email_verified').notNull().default(false),
    role: text('role').notNull().default('user'),
    banned: boolean('banned').notNull().default(false),
    banReason: text('ban_reason'),
    banExpires: timestamp('ban_expires', { withTimezone: true }),
    xp: integer('xp').notNull().default(0),
    level: integer('level').notNull().default(1),
    streakDays: integer('streak_days').notNull().default(1),
    lastStudyDate: text('last_study_date'),
    planTier: text('plan_tier').notNull().default('premium_trial'),
    dailyGoal: integer('daily_goal').notNull().default(20),
    pushEnabled: boolean('push_enabled').notNull().default(false),
    preferredTheme: text('preferred_theme').notNull().default('light'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_email_idx').on(table.email)],
);

export const studyProfilesTable = pgTable(
  'study_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    career: text('career').notNull(),
    targetBoard: text('target_board').notNull(),
    examDate: text('exam_date'),
    dailyHours: integer('daily_hours').notNull().default(3),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('study_profiles_user_idx').on(table.userId)],
);

export const pdfImportsTable = pgTable(
  'pdf_imports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    board: text('board').notNull(),
    career: text('career').notNull(),
    year: integer('year').notNull().default(2025),
    extractedCount: integer('extracted_count').notNull().default(0),
    status: text('status').notNull().default('processed'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('pdf_imports_user_idx').on(table.userId)],
);

/**
 * Origem imutável de um lote de questões. `fileHash` permite reenviar o mesmo
 * PDF sem duplicar questões (idempotência por origem + conteúdo do arquivo).
 */
export const questionSourcesTable = pgTable(
  'question_sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceType: text('source_type').notNull(),
    fileHash: text('file_hash'),
    fileName: text('file_name'),
    title: text('title'),
    board: text('board'),
    career: text('career'),
    year: integer('year'),
    uploadedBy: uuid('uploaded_by').references(() => usersTable.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('question_sources_file_hash_idx')
      .on(table.sourceType, table.fileHash)
      .where(sql`${table.fileHash} is not null`),
  ],
);

/** Lote retomável de ingestão: contadores e chave de idempotência por origem. */
export const questionBatchesTable = pgTable(
  'question_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sourceId: uuid('source_id').references(() => questionSourcesTable.id, {
      onDelete: 'set null',
    }),
    idempotencyKey: text('idempotency_key').notNull(),
    origin: text('origin').notNull(),
    sourceKind: text('source_kind').notNull(),
    status: text('status').notNull().default('draft'),
    requestedCount: integer('requested_count').notNull().default(0),
    importedCount: integer('imported_count').notNull().default(0),
    rejectedCount: integer('rejected_count').notNull().default(0),
    errorSummary: text('error_summary'),
    createdBy: uuid('created_by').references(() => usersTable.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('question_batches_idempotency_idx').on(table.idempotencyKey),
    index('question_batches_status_idx').on(table.status, table.createdAt),
  ],
);

/**
 * A coluna gerada `search_vector` e o índice GIN `questions_search_idx` são
 * criados apenas em `drizzle/0003_question_scale.sql` (Drizzle não os inferiria
 * com `translate()`). Antes de gerar uma nova migração, reconcilie o snapshot:
 * veja `docs/data-model.md` e `docs/runbooks/question-scale.md`.
 */
export const questionsTable = pgTable(
  'questions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: text('code').notNull(),
    board: text('board').notNull(),
    career: text('career').notNull(),
    subject: text('subject').notNull(),
    topic: text('topic').notNull(),
    organ: text('organ').notNull(),
    year: integer('year').notNull(),
    difficulty: text('difficulty').notNull(),
    questionType: text('question_type').notNull().default('multiple_choice'),
    statement: text('statement').notNull(),
    optionsJson: jsonb('options_json').$type<{ key: string; text: string }[]>().notNull(),
    correctOption: text('correct_option').notNull(),
    commentary: text('commentary').notNull(),
    sourceType: text('source_type').notNull().default('curated'),
    /** `official_exam` (prova), `doctrine` (doutrina), `manual`, `scrape`. */
    origin: text('origin').notNull().default('official_exam'),
    /** `concurso` ou `estudo`. Define o rótulo exibido ao aluno. */
    sourceKind: text('source_kind').notNull().default('concurso'),
    /**
     * Fluxo editorial. Linhas legadas nascem `approved` para não sumir do app;
     * itens novos de IA entram `draft`/`in_review` até aprovação humana.
     */
    status: text('status').notNull().default('approved'),
    /** `answer_key` (gabarito oficial) ou `ai_inferred` (validado por curador). */
    answerOrigin: text('answer_origin'),
    answerConfidence: real('answer_confidence'),
    answerApprovedBy: uuid('answer_approved_by').references(() => usersTable.id, {
      onDelete: 'set null',
    }),
    answerApprovedAt: timestamp('answer_approved_at', { withTimezone: true }),
    /** Resposta inferida pela IA quando ela divergiu do gabarito enviado. */
    aiSuggestion: text('ai_suggestion'),
    warnings: jsonb('warnings').$type<string[]>().notNull().default([]),
    /** Hash canônico usado para dedupe; texto normalizado + opções ordenadas. */
    canonicalKey: text('canonical_key'),
    version: integer('version').notNull().default(1),
    batchId: uuid('batch_id').references(() => questionBatchesTable.id, {
      onDelete: 'set null',
    }),
    pdfImportId: uuid('pdf_import_id').references(() => pdfImportsTable.id, {
      onDelete: 'cascade',
    }),
    createdByUserId: uuid('created_by_user_id').references(() => usersTable.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('questions_board_career_idx').on(table.board, table.career),
    index('questions_subject_idx').on(table.subject),
    index('questions_pdf_idx').on(table.pdfImportId),
    index('questions_feed_idx').on(table.status, table.createdAt.desc(), table.id.desc()),
    index('questions_filter_idx').on(
      table.status,
      table.board,
      table.career,
      table.subject,
      table.year,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('questions_batch_idx').on(table.batchId),
    uniqueIndex('questions_canonical_key_idx')
      .on(table.canonicalKey)
      .where(sql`${table.canonicalKey} is not null`),
  ],
);

export const questionAttemptsTable = pgTable(
  'question_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questionsTable.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id').references(() => studyProfilesTable.id, {
      onDelete: 'set null',
    }),
    subject: text('subject').notNull(),
    topic: text('topic').notNull(),
    board: text('board').notNull(),
    selectedOption: text('selected_option').notNull(),
    isCorrect: boolean('is_correct').notNull(),
    timeSpentSec: integer('time_spent_sec').notNull().default(45),
    isBookmarked: boolean('is_bookmarked').notNull().default(false),
    /** XP que seria creditado sob a regra vigente; decisão de crédito usa a existência de tentativa anterior, não este valor. */
    xpEarned: integer('xp_earned').notNull().default(0),
    /** Tentativa feita após um reset (treino), sem crédito de XP. */
    isPractice: boolean('is_practice').notNull().default(false),
    /** Apenas a tentativa corrente alimenta `userAttempt`; reset marca as antigas como false. */
    isCurrent: boolean('is_current').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('attempts_user_idx').on(table.userId),
    index('attempts_user_question_idx').on(table.userId, table.questionId),
    index('attempts_current_idx').on(table.userId, table.questionId, table.isCurrent),
  ],
);

/**
 * Read model dos filtros de status. Substitui varrer todos os attempts do
 * usuário em memória; o estado é consolidado por (user_id, question_id).
 */
export const userQuestionStateTable = pgTable(
  'user_question_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questionsTable.id, { onDelete: 'cascade' }),
    isCorrect: boolean('is_correct').notNull().default(false),
    isBookmarked: boolean('is_bookmarked').notNull().default(false),
    attemptCount: integer('attempt_count').notNull().default(1),
    lastSelectedOption: text('last_selected_option'),
    /** Reset lógico: a questão volta a aparecer como não respondida, sem apagar histórico. */
    isReset: boolean('is_reset').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.questionId] }),
    index('user_question_state_bookmark_idx').on(table.userId, table.isBookmarked),
    index('user_question_state_correct_idx').on(table.userId, table.isCorrect),
  ],
);

/** Payload bruto de cada item extraído, preservado antes da normalização. */
export const questionRawItemsTable = pgTable(
  'question_raw_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => questionBatchesTable.id, { onDelete: 'cascade' }),
    sourceNumber: integer('source_number'),
    fingerprint: text('fingerprint').notNull(),
    payload: jsonb('payload').notNull(),
    status: text('status').notNull().default('raw'),
    questionId: uuid('question_id').references(() => questionsTable.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('question_raw_items_batch_idx').on(table.batchId, table.sourceNumber),
    uniqueIndex('question_raw_items_fingerprint_idx').on(table.batchId, table.fingerprint),
  ],
);

/** Decisão editorial de um curador sobre um item (nunca o próprio autor). */
export const questionReviewsTable = pgTable(
  'question_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questionsTable.id, { onDelete: 'cascade' }),
    reviewerId: uuid('reviewer_id').references(() => usersTable.id, { onDelete: 'set null' }),
    decision: text('decision').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('question_reviews_question_idx').on(table.questionId, table.createdAt)],
);

/** Histórico append-only de revisões; nunca é atualizado ou removido. */
export const questionRevisionsTable = pgTable(
  'question_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questionsTable.id, { onDelete: 'cascade' }),
    editorId: uuid('editor_id').references(() => usersTable.id, { onDelete: 'set null' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('question_revisions_question_idx').on(table.questionId, table.version)],
);

/** Candidatos a duplicata para decisão humana (score de similaridade). */
export const questionDuplicatesTable = pgTable(
  'question_duplicates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    questionId: uuid('question_id')
      .notNull()
      .references(() => questionsTable.id, { onDelete: 'cascade' }),
    candidateId: uuid('candidate_id')
      .notNull()
      .references(() => questionsTable.id, { onDelete: 'cascade' }),
    score: real('score').notNull(),
    decision: text('decision').notNull().default('pending'),
    decidedBy: uuid('decided_by').references(() => usersTable.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('question_duplicates_pair_idx').on(table.questionId, table.candidateId),
    index('question_duplicates_decision_idx').on(table.decision, table.createdAt),
  ],
);

export const scrapeJobsTable = pgTable('scrape_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => usersTable.id, { onDelete: 'cascade' }),
  sourceName: text('source_name').notNull(),
  sourceUrl: text('source_url').notNull(),
  board: text('board').notNull(),
  career: text('career').notNull(),
  questionsImported: integer('questions_imported').notNull().default(0),
  status: text('status').notNull().default('completed'),
  summary: text('summary'),
  ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
});

export const mockExamsTable = pgTable(
  'mock_exams',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    board: text('board').notNull(),
    career: text('career').notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(20),
    elapsedSeconds: integer('elapsed_seconds').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(0),
    correctCount: integer('correct_count').notNull().default(0),
    wrongCount: integer('wrong_count').notNull().default(0),
    blankCount: integer('blank_count').notNull().default(0),
    netScore: integer('net_score').notNull().default(0),
    status: text('status').notNull().default('completed'),
    breakdownJson: jsonb('breakdown_json')
      .$type<{ subject: string; total: number; correct: number }[]>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('mock_exams_user_idx').on(table.userId)],
);

export const studySchedulesTable = pgTable(
  'study_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull().default(1),
    startTime: text('start_time').notNull().default('19:00'),
    durationMinutes: integer('duration_minutes').notNull().default(90),
    subject: text('subject').notNull(),
    focusType: text('focus_type').notNull().default('Questões'),
    completed: boolean('completed').notNull().default(false),
    calendarEventId: text('calendar_event_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('schedules_user_idx').on(table.userId)],
);

export const achievementsTable = pgTable(
  'achievements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    badgeKey: text('badge_key').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    unlockedAt: timestamp('unlocked_at', { withTimezone: true }).defaultNow().notNull(),
    progress: integer('progress').notNull().default(0),
    pinned: boolean('pinned').notNull().default(false),
    seenAt: timestamp('seen_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('achievements_user_badge_idx').on(table.userId, table.badgeKey)],
);

export const cardGameRunsTable = pgTable(
  'card_game_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('open'),
    seed: text('seed').notNull(),
    questionIds: uuid('question_ids').array().notNull(),
    answers:
      jsonb('answers').$type<
        { questionId: string; optionKey: string; correct: boolean; multiplier: number }[]
      >(),
    correctCount: integer('correct_count'),
    maxCombo: integer('max_combo'),
    score: integer('score'),
    xpAwarded: integer('xp_awarded').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('card_game_runs_finished_user_idx').on(table.finishedAt, table.userId)],
);

export const trilhaRunsTable = pgTable(
  'trilha_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('open'),
    seed: text('seed').notNull(),
    subject: text('subject'),
    tiles: jsonb('tiles').$type<TrilhaTile[]>().notNull(),
    position: integer('position').notNull().default(1),
    questionIds: uuid('question_ids').array().notNull(),
    bonusQuestionIds: uuid('bonus_question_ids').array().notNull(),
    pendingBonus: boolean('pending_bonus').notNull().default(false),
    completed: boolean('completed').notNull().default(false),
    answers: jsonb('answers').$type<TrilhaAnswerRecord[]>().notNull(),
    correctCount: integer('correct_count').notNull().default(0),
    wrongCount: integer('wrong_count').notNull().default(0),
    maxCombo: integer('max_combo').notNull().default(0),
    score: integer('score').notNull().default(0),
    xpAwarded: integer('xp_awarded').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('trilha_runs_finished_user_idx').on(table.finishedAt, table.userId)],
);

/** Terceiro jogo do hub: 16 cartas por seed; gabarito e fonte nunca são gravados aqui. */
export const memoryRunsTable = pgTable(
  'memory_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('open'),
    seed: text('seed').notNull(),
    subject: text('subject'),
    cardIds: text('card_ids').array().notNull(),
    questionIds: uuid('question_ids').array().notNull().default([]),
    answers: jsonb('answers').$type<MemoryAnswerRecord[]>().notNull().default([]),
    flips: integer('flips').notNull().default(0),
    matchedPairs: integer('matched_pairs').notNull().default(0),
    wrongCount: integer('wrong_count').notNull().default(0),
    maxCombo: integer('max_combo').notNull().default(0),
    score: integer('score').notNull().default(0),
    xpAwarded: integer('xp_awarded').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('memory_runs_finished_user_idx').on(table.finishedAt, table.userId)],
);

export const forumPostsTable = pgTable('forum_posts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => usersTable.id, { onDelete: 'cascade' }),
  questionId: uuid('question_id').references(() => questionsTable.id, {
    onDelete: 'set null',
  }),
  subject: text('subject').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  authorName: text('author_name').notNull(),
  upvotes: integer('upvotes').notNull().default(1),
  repliesJson: jsonb('replies_json')
    .$type<{ id: string; author: string; text: string; createdAt: string }[]>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const chatMessagesTable = pgTable(
  'chat_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    room: text('room').notNull(),
    authorName: text('author_name').notNull(),
    authorLevel: integer('author_level').notNull().default(1),
    message: text('message').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('chat_room_created_idx').on(table.room, table.createdAt)],
);

// --- Tabelas de sessão/identidade do Better Auth (ADR-0001) ---

export const sessionsTable = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    impersonatedBy: text('impersonated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)],
);

export const accountsTable = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('accounts_user_idx').on(table.userId),
    uniqueIndex('accounts_provider_account_idx').on(table.providerId, table.accountId),
  ],
);

export const verificationsTable = pgTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('verifications_identifier_idx').on(table.identifier)],
);

/**
 * Claim único (chave `bootstrap`) que elege o primeiro usuário como admin sem
 * race entre cadastros. A criação também é validada no start para bancos legados.
 */
export const authBootstrapClaimsTable = pgTable('auth_bootstrap_claims', {
  key: text('key').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => usersTable.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Fontes oficiais de coleta customizadas cadastradas pelo admin. */
export const scrapeSourcesTable = pgTable(
  'scrape_sources',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => usersTable.id, { onDelete: 'cascade' }),
    sourceName: text('source_name').notNull(),
    sourceUrl: text('source_url').notNull(),
    board: text('board').notNull(),
    career: text('career').notNull(),
    description: text('description'),
    isCustom: boolean('is_custom').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('scrape_sources_user_idx').on(table.userId),
    uniqueIndex('scrape_sources_url_idx').on(table.sourceUrl),
  ],
);

/** Provedores de IA; a chave colada pelo admin só existe como ciphertext (AES-256-GCM). */
export const aiProvidersTable = pgTable(
  'ai_providers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: text('slug').notNull(),
    displayName: text('display_name').notNull(),
    kind: text('kind').notNull().default('gemini'),
    model: text('model').notNull(),
    baseUrl: text('base_url'),
    /** Legado: mantenido apenas para o provedor padrão via env durante a transição. */
    secretRef: text('secret_ref').notNull().default('GEMINI_API_KEY'),
    apiKeyCiphertext: text('api_key_ciphertext'),
    keyHint: text('key_hint'),
    /** Preset comum usado quando o provedor veio de um predefinido (ex.: "openrouter"). */
    preset: text('preset'),
    /** Aplicações atendidas (vazio = qualquer aplicação). */
    applications: text('applications').array().default([]).notNull(),
    tier: text('tier').notNull().default('free'),
    priority: integer('priority').notNull().default(0),
    enabled: boolean('enabled').notNull().default(true),
    isRouter: boolean('is_router').notNull().default(false),
    timeoutMs: integer('timeout_ms').notNull().default(20000),
    maxOutputTokens: integer('max_output_tokens').notNull().default(16384),
    lastTestStatus: text('last_test_status').notNull().default('untested'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastTestError: text('last_test_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('ai_providers_slug_idx').on(table.slug),
    index('ai_providers_order_idx').on(table.tier, table.priority),
  ],
);
