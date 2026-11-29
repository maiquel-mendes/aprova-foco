import type {
  AchievementCategory,
  AchievementGlyph,
  AchievementRarity,
} from './shared/gamification/catalog';

export interface QuestionOption {
  key: string;
  text: string;
}

export interface QuestionItem {
  id: string;
  code: string;
  board: string;
  career: string;
  subject: string;
  topic: string;
  organ: string;
  year: number;
  difficulty: 'Fácil' | 'Média' | 'Difícil' | string;
  questionType: 'multiple_choice' | 'true_false' | string;
  statement: string;
  optionsJson: QuestionOption[];
  correctOption: string;
  commentary: string;
  sourceType: 'curated' | 'pdf_import' | 'portal_scrape' | string;
  /** Estado editorial: draft | needs_key | in_review | approved | rejected | archived. */
  status: 'draft' | 'needs_key' | 'in_review' | 'approved' | 'rejected' | 'archived' | string;
  /** official_exam | doctrine | manual | scrape. */
  origin: 'official_exam' | 'doctrine' | 'manual' | 'scrape' | string;
  /** concurso | estudo — controla o rótulo visível ao aluno. */
  sourceKind: 'concurso' | 'estudo' | string;
  /** Rótulo pt-BR derivado de origin/sourceKind/answerOrigin. */
  sourceLabel: string;
  answerOrigin: 'answer_key' | 'ai_inferred' | null;
  /** Campo interno: presente apenas em respostas para admin/editor. */
  answerConfidence?: number | null;
  answerApprovedBy?: string;
  answerApprovedAt?: string;
  aiSuggestion?: string;
  warnings: string[];
  version: number;
  pdfImportId?: string;
  createdByUserId?: string;
  createdAt?: string;
  /** Estado persistido do bookmark do aluno (independente de ter respondido). */
  isBookmarked?: boolean;
  userAttempt?: {
    selectedOption: string;
    isCorrect: boolean;
    isBookmarked: boolean;
  } | null;
}

/** Resultado de uma página do banco de questões com paginação por cursor. */
export interface QuestionPage {
  questions: QuestionItem[];
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export type UserRole = 'admin' | 'editor' | 'user';

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: UserRole;
  xp: number;
  level: number;
  streakDays: number;
  lastStudyDate: string | null;
  planTier: string;
  dailyGoal: number;
  pushEnabled: boolean;
  preferredTheme: 'light' | 'dark' | string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  displayName: string | null;
  role: UserRole;
  xp: number;
  level: number;
  streakDays: number;
  createdAt: string | null;
}

export interface StudyGoalProfile {
  id: string;
  userId: string;
  name: string;
  career: string;
  targetBoard: string;
  examDate: string | null;
  dailyHours: number;
  isActive: boolean;
}

export interface AchievementBadge {
  id: string;
  badgeKey: string;
  title: string;
  description: string;
  unlockedAt: string;
  /** Presente no `GET /gamification/achievements`; linhas antigas de sync não trazem. */
  unlocked?: boolean;
  progress?: number;
  target?: number;
  progressLabel?: string;
  criterionLabel?: string;
  pinned?: boolean;
  seenAt?: string | null;
  isNew?: boolean;
  rarity?: AchievementRarity;
  category?: AchievementCategory;
  glyph?: AchievementGlyph;
}

export interface PdfImportHistory {
  id: string;
  title: string;
  fileName: string;
  board: string;
  career: string;
  year: number;
  extractedCount: number;
  status: string;
  createdAt: string;
}

export interface DetectedPdfMetadata {
  title: string;
  subject: string;
  topic: string;
  board: string;
  career: string;
  organ: string;
  year: string;
  answerKeyDetected: boolean;
}

export interface ScrapeSourcePreset {
  id: string;
  name: string;
  board: string;
  career: string;
  url: string;
  description: string;
}

export interface ScrapeJobHistory {
  id: string;
  sourceName: string;
  sourceUrl: string;
  board: string;
  career: string;
  questionsImported: number;
  status: string;
  summary: string | null;
  ranAt: string;
}

export type AiProviderKind = 'gemini' | 'openai_compatible';
export type AiProviderTier = 'free' | 'paid';
export type AiProviderTestStatus = 'untested' | 'ok' | 'error';

export interface AiProviderItem {
  id: string;
  /** Gerado automaticamente a partir do nome; nunca editável pelo usuário. */
  slug: string;
  displayName: string;
  kind: AiProviderKind;
  model: string;
  baseUrl: string | null;
  /** Preset comum usado quando o provedor foi criado a partir de um predefinido (ex.: "openrouter", "ollama"). */
  preset: string | null;
  /** Legado: nome da variável de ambiente usada como credencial. Nunca é um segredo. */
  secretRef: string | null;
  /** Aplicações atendidas por este provedor. Vazio = atende qualquer aplicação. */
  applications: string[];
  /** Pista não reversível para o admin reconhecer a chave salva (ex.: "•••• abcd"). */
  keyHint: string | null;
  tier: AiProviderTier;
  priority: number;
  enabled: boolean;
  isRouter: boolean;
  timeoutMs: number;
  maxOutputTokens: number;
  configured: boolean;
  lastTestStatus: AiProviderTestStatus;
  lastTestedAt: string | null;
  lastTestError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiProviderMutation {
  displayName: string;
  kind: AiProviderKind;
  model: string;
  /** Texto livre validado no servidor (HTTPS público ou Ollama local). */
  baseUrl?: string | null;
  /** Preset comum usado para derivar baseUrl/kind/modelos (opcional). */
  preset?: string | null;
  /** Chave em claro apenas no trânsito; gravada criptografada no banco. Opcional para provedores/router sem chave. */
  apiKey?: string | null;
  /** Aplicações atendidas. Vazio = atende qualquer aplicação. */
  applications?: string[];
  tier: AiProviderTier;
  priority: number;
  enabled: boolean;
  isRouter: boolean;
  timeoutMs: number;
  maxOutputTokens: number;
}

export type AiContentPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export interface AiGenerationRequest {
  prompt: string;
  systemInstruction?: string;
  parts?: AiContentPart[];
  jsonSchema?: unknown;
  maxOutputTokens?: number;
  /** Aplicação que está chamando (ex.: "questoes", "chat", "pdf"). Usada para filtrar provedores. */
  application?: string | null;
  /** Teto desta chamada; nunca aumenta o timeout configurado do provedor. */
  timeoutMs?: number;
  /** Cancelamento propagado da requisição HTTP até o provedor. */
  signal?: AbortSignal | undefined;
}

export interface AiProviderModelsResult {
  models: string[];
  /** endpoint consultado, sem segredos, para feedback na UI. */
  source: string;
}

export interface AiProviderTestResult {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  error?: string;
}

export interface AiProviderBaseUrlPreset {
  label: string;
  value: string;
  kind: AiProviderKind;
  router: boolean;
}

export interface AiProviderPreset {
  id: string;
  label: string;
  kind: AiProviderKind;
  baseUrl: string | null;
  models: string[];
  requiresApiKey: boolean;
  router: boolean;
  suggestedApplications: string[];
}

export interface AiProviderPresets {
  baseUrls: AiProviderBaseUrlPreset[];
  models: Record<AiProviderKind, string[]>;
  presets: AiProviderPreset[];
}

export interface MockExamRecord {
  id: string;
  title: string;
  board: string;
  career: string;
  durationMinutes: number;
  elapsedSeconds: number;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  netScore: number;
  breakdownJson: { subject: string; total: number; correct: number }[] | null;
  createdAt: string;
}

export interface RankingEntry {
  userId: string;
  displayName: string | null;
  xp: number;
  level: number;
  streakDays: number;
  bestScore: number;
  examsCount: number;
}

export interface SubjectStat {
  subject: string;
  total: number;
  correct: number;
  avgSeconds: number;
}

export interface AdaptiveDiagnosis {
  summary: string;
  readinessScore: number;
  weakTopics: {
    subject: string;
    topic: string;
    accuracy: number;
    priority: 'Alta' | 'Média' | 'Monitorar' | string;
    recommendation: string;
  }[];
  recommendedBlocks: {
    subject: string;
    focusType: 'Questões' | 'Revisão IA' | 'Simulado' | 'Teoria PDF' | string;
    durationMinutes: number;
    reason: string;
  }[];
}

export interface StudyScheduleItem {
  id: string;
  dayOfWeek: number;
  startTime: string;
  durationMinutes: number;
  subject: string;
  focusType: string;
  completed: boolean;
  calendarEventId: string | null;
}

export interface ForumPostItem {
  id: string;
  questionId: string | null;
  subject: string;
  title: string;
  body: string;
  authorId?: string | null;
  authorName: string;
  /** Até 3 medalhas fixadas pelo autor, já resolvidas pelo servidor. */
  pinnedAchievements?: AchievementBadge[];
  upvotes: number;
  repliesJson: {
    id: string;
    author: string;
    text: string;
    createdAt: string;
  }[];
  createdAt: string;
}

export interface ChatMessageItem {
  id: string;
  room: string;
  authorName: string;
  authorLevel: number;
  message: string;
  createdAt: string;
}
