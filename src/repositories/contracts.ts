import type {
  CardGameFinishPayload,
  CardGameRunResult,
  CardGameStartResult,
} from '../shared/gamification/arena';
import type {
  AchievementBadge,
  AdminUserItem,
  AiProviderItem,
  AiProviderKind,
  AiProviderModelsResult,
  AiProviderMutation,
  AiProviderPresets,
  AiProviderTestResult,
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
} from '../types';
import type { BaseRepository, RepositoryContext } from './BaseRepository';
import type { IMemoryRepository, ITrilhaRepository } from './contracts/games';

export type { AchievementDefinition } from '../shared/gamification/catalog';
export type { BaseRepository, RepositoryContext } from './BaseRepository';

/** Corpo da fixação: `userId` nunca vem do cliente, apenas da sessão. */
export interface PinnedAchievementsUpdate {
  badgeKeys: string[];
}

export interface IGamificationRepository {
  listAchievements(uid: string): Promise<AchievementBadge[]>;
  setPinnedAchievements(
    uid: string,
    payload: PinnedAchievementsUpdate,
  ): Promise<AchievementBadge[]>;
  startCardGame(uid: string): Promise<CardGameStartResult>;
  finishCardGame(
    uid: string,
    runId: string,
    payload: CardGameFinishPayload,
  ): Promise<CardGameRunResult>;
}

export interface AuthSessionUser {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
}

export interface AuthProviders {
  google: boolean;
}

export interface IAuthProvider {
  readonly mode: 'better-auth';
  initAuthListener(
    onAuthenticated: (user: AuthSessionUser) => void,
    onUnauthenticated: () => void,
  ): () => void;
  signInWithPassword?(email: string, password: string): Promise<AuthSessionUser>;
  registerWithPassword?(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AuthSessionUser>;
  signInWithGoogle?(): Promise<void>;
  getAuthProviders(): Promise<AuthProviders>;
  signOut(): Promise<void>;
}

export interface WorkspaceSyncResult {
  user: UserProfile;
  profiles: StudyGoalProfile[];
  achievements: AchievementBadge[];
  summary: {
    totalAttempts: number;
    correctAttempts: number;
    totalBankQuestions: number;
  };
}

export interface UserPreferencesUpdate {
  displayName?: string;
  preferredTheme?: 'light' | 'dark';
  dailyGoal?: number;
  pushEnabled?: boolean;
}

export interface IUserRepository
  extends BaseRepository<
    UserProfile,
    AuthSessionUser,
    UserPreferencesUpdate,
    RepositoryContext,
    AdminUserItem[]
  > {
  syncWorkspace(authUser: AuthSessionUser): Promise<WorkspaceSyncResult>;
  updatePreferences(uid: string, updates: UserPreferencesUpdate): Promise<UserProfile>;
  createStudyProfile(
    uid: string,
    payload: {
      name: string;
      career: string;
      targetBoard: string;
      examDate?: string | null;
      dailyHours?: number;
    },
  ): Promise<StudyGoalProfile>;
  activateStudyProfile(uid: string, profileId: string): Promise<void>;
  listAdminUsers(uid: string, email?: string | null): Promise<AdminUserItem[]>;
  updateUserRole(
    targetUid: string,
    nextRole: UserRole,
    currentAdminList: AdminUserItem[],
  ): Promise<AdminUserItem>;
}

export interface QuestionFilters {
  board?: string;
  career?: string;
  subject?: string;
  difficulty?: string;
  sourceType?: string;
  /** Estado da resposta do aluno: unanswered | wrong | correct | bookmarked. */
  status?: string;
  /** Estado editorial da questão: draft | in_review | approved | archived... */
  reviewStatus?: string;
  origin?: string;
  sourceKind?: string;
  search?: string;
  limitCount?: number;
  /** Cursor opaco da página anterior; ausente = primeira página. */
  cursor?: string | undefined;
  /** `false` evita o COUNT(*) em cada página (padrão: true, compatibilidade). */
  includeTotal?: boolean;
  /** Papel de quem consulta: editor/admin também vê rascunhos. */
  viewerRole?: UserRole;
  /** Ordenação da lista: newest | oldest | difficulty. */
  orderBy?: string | undefined;
}

/** Valores distintos existentes no banco para preencher os <select> de filtro. */
export interface FilterOptions {
  boards: string[];
  careers: string[];
  subjects: string[];
  topics: string[];
  difficulties: string[];
  sourceTypes: string[];
  origins: string[];
  sourceKinds: string[];
  statuses: string[];
  questionTypes: string[];
  years: number[];
}

export interface QuestionMutationPayload {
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
}

export interface IQuestionRepository
  extends BaseRepository<
    QuestionItem,
    QuestionMutationPayload,
    QuestionMutationPayload,
    QuestionFilters,
    QuestionPage
  > {
  query(uid: string, filters: QuestionFilters): Promise<QuestionPage>;
  setBookmark(questionId: string, isBookmarked: boolean): Promise<void>;
  fetchOfflinePack(): Promise<QuestionItem[]>;
  submitAttempt(
    uid: string,
    payload: {
      question: QuestionItem;
      selectedOption: string;
      timeSpentSec?: number;
      profileId?: string | null;
      isBookmarked?: boolean;
    },
    role?: string,
  ): Promise<{
    isCorrect: boolean;
    correctOption: string;
    commentary: string;
    xpEarned: number;
    /** `false` quando a resposta não tem autoridade ou XP já foi creditado antes. */
    scored?: boolean;
    user: UserProfile | null;
  }>;
  /** Apaga a resposta visível para refazer como treino, preservando histórico e XP. */
  resetAnswer(questionId: string): Promise<{ ok: true }>;
  /** Retorna os valores distintos existentes no banco para preencher os <select> de filtro. */
  listFilterOptions(): Promise<FilterOptions>;
}

/** Contadores opcionais da coleta, persistidos no resumo do job/lote. */
export interface CollectionMetrics {
  found?: number | undefined;
  duplicatesDiscarded?: number | undefined;
  failed?: number | undefined;
  retries?: number | undefined;
  durationMs?: number | undefined;
  partial?: boolean | undefined;
}

export interface PdfImportCommitPayload {
  title: string;
  fileName: string;
  board: string;
  career: string;
  year: number;
  /** `official_exam` (padrão) ou `doctrine` (fonte de estudo). */
  origin?: 'official_exam' | 'doctrine';
  sourceKind?: 'concurso' | 'estudo';
  /** Indica se veio gabarito externo no lote (mesmo que não aplicado a um item). */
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
    /** Preenchido quando o gabarito divergiu da resposta inferida pela IA. */
    aiSuggestion?: string;
    /** Confiança da IA na resposta inferida, entre 0 e 1. */
    answerConfidence?: number;
    /** Gabarito localizado automaticamente; entra como inferência para curadoria. */
    answerKeyLookup?: boolean;
  }[];
  metrics?: CollectionMetrics | undefined;
}

export interface IPdfImportRepository
  extends BaseRepository<
    PdfImportHistory,
    PdfImportCommitPayload,
    Partial<PdfImportHistory>,
    RepositoryContext,
    PdfImportHistory[]
  > {
  listImports(uid: string, email?: string | null): Promise<PdfImportHistory[]>;
  commitExtracted(
    uid: string,
    payload: PdfImportCommitPayload,
  ): Promise<{ insertedCount: number; duplicateCount?: number; user: UserProfile | null }>;
  deleteImport(pdfId: string): Promise<void>;
}

export interface IScraperRepository {
  listHistory(uid: string, email?: string | null): Promise<ScrapeJobHistory[]>;
  listSources(): Promise<ScrapeSourcePreset[]>;
  createSource(
    uid: string,
    payload: {
      sourceName: string;
      sourceUrl: string;
      board: string;
      career: string;
      description?: string | null;
    },
  ): Promise<ScrapeSourcePreset>;
  deleteSource(sourceId: string): Promise<void>;
  saveScraped(
    uid: string,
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
      }[];
      metrics?: CollectionMetrics | undefined;
    },
  ): Promise<{
    insertedCount: number;
    duplicateCount?: number;
    questions: QuestionItem[];
    job: ScrapeJobHistory;
  }>;
}

export interface MockExamSubmitPayload {
  title: string;
  board: string;
  career: string;
  durationMinutes: number;
  elapsedSeconds: number;
  cebraspePenalty: boolean;
  questions: QuestionItem[];
  answers: Record<string, string>;
}

export interface MockExamSubmitResult {
  exam: MockExamRecord;
  detailedResults: {
    questionId: string;
    subject: string;
    statement: string;
    selectedOption: string | null;
    correctOption: string;
    isCorrect: boolean;
    commentary: string;
    sourceLabel?: string;
  }[];
  /** `false` quando nenhuma questão do simulado tinha autoridade de resposta. */
  scored?: boolean;
  user: UserProfile | null;
}

export interface IMockExamRepository
  extends BaseRepository<
    MockExamRecord,
    MockExamSubmitPayload,
    Partial<MockExamRecord>,
    RepositoryContext,
    { myExams: MockExamRecord[]; rankings: RankingEntry[] }
  > {
  listAndRankings(uid: string): Promise<{
    myExams: MockExamRecord[];
    rankings: RankingEntry[];
  }>;
  submit(uid: string, payload: MockExamSubmitPayload): Promise<MockExamSubmitResult>;
}

export interface IDashboardRepository {
  getAnalytics(uid: string): Promise<{
    subjectStats: SubjectStat[];
    recentErrors: { subject: string; topic: string; board: string }[];
  }>;
  listSchedules(uid: string): Promise<StudyScheduleItem[]>;
  createSchedule(
    uid: string,
    payload: {
      dayOfWeek: number;
      startTime: string;
      durationMinutes: number;
      subject: string;
      focusType: string;
    },
  ): Promise<StudyScheduleItem>;
  updateSchedule(
    uid: string,
    scheduleId: string,
    updates: { completed?: boolean; calendarEventId?: string },
  ): Promise<StudyScheduleItem>;
  deleteSchedule(uid: string, scheduleId: string): Promise<void>;
  exportBackup(user: UserProfile): Promise<unknown>;
}

export interface ICommunityRepository {
  listForumPosts(): Promise<ForumPostItem[]>;
  createForumPost(
    user: UserProfile,
    payload: {
      title: string;
      body: string;
      subject: string;
      questionId?: string | null;
    },
  ): Promise<ForumPostItem>;
  replyForumPost(postId: string, user: UserProfile, text: string): Promise<ForumPostItem>;
  upvoteForumPost(postId: string): Promise<ForumPostItem>;
  listChatMessages(room: string): Promise<ChatMessageItem[]>;
  saveChatMessage(user: UserProfile, room: string, message: string): Promise<ChatMessageItem>;
}

export interface IAiProvidersRepository {
  presets(): Promise<AiProviderPresets>;
  list(): Promise<AiProviderItem[]>;
  findById(id: string): Promise<AiProviderItem | null>;
  create(payload: AiProviderMutation): Promise<AiProviderItem>;
  update(id: string, payload: Partial<AiProviderMutation>): Promise<AiProviderItem>;
  delete(id: string): Promise<void>;
  reorder(orderedIds: string[]): Promise<AiProviderItem[]>;
  test(id: string): Promise<AiProviderTestResult>;
  discoverModels(input: {
    kind: AiProviderKind;
    baseUrl?: string | null;
    preset?: string | null;
    apiKey: string;
    /** Edição: o servidor resolve a chave cifrada gravada e ignora apiKey/baseUrl do cliente. */
    providerId?: string | null;
  }): Promise<AiProviderModelsResult>;
}

export interface IAppRepositories {
  readonly users: IUserRepository;
  readonly questions: IQuestionRepository;
  readonly pdfImports: IPdfImportRepository;
  readonly scraper: IScraperRepository;
  readonly aiProviders: IAiProvidersRepository;
  readonly mockExams: IMockExamRepository;
  readonly dashboard: IDashboardRepository;
  readonly community: ICommunityRepository;
  readonly gamification: IGamificationRepository;
  readonly trilha: ITrilhaRepository;
  readonly memory: IMemoryRepository;
}
