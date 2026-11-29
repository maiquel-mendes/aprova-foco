import { createHash } from 'node:crypto';

/**
 * Regras puras de curadoria. Sem acesso a banco, rede ou segredos: podem ser
 * testadas isoladamente e reutilizadas por PDF, scraper e criação manual.
 */

export const QUESTION_STATUSES = [
  'draft',
  'needs_key',
  'in_review',
  'approved',
  'rejected',
  'archived',
] as const;

export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export const WARNING_CODES = {
  AI_DIVERGENCE: 'AI_DIVERGENCE',
  LOW_CONFIDENCE: 'LOW_CONFIDENCE',
  DUPLICATE_CANDIDATE: 'DUPLICATE_CANDIDATE',
  NO_ANSWER_KEY: 'NO_ANSWER_KEY',
} as const;

export type WarningCode = (typeof WARNING_CODES)[keyof typeof WARNING_CODES];

/** 36 caracteres em cada lado — deve coincidir com o `translate()` da migração 0003. */
const ACCENTED = 'áàâãéèêíìîóòôõúùûçÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ';
const UNACCENTED = 'aaaaeeeiiioooouuucAAAAEEEIIIOOOOUUUC';

/** Normalização estável para dedupe: sem acento, caixa baixa, pontuação dobrada. */
export function normalizeQuestionText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Mesma normalização usada pela coluna gerada `search_vector` (translate). */
export function normalizeSearchText(value: unknown): string {
  return String(value ?? '').replace(/[áàâãéèêíìîóòôõúùûçÁÀÂÃÉÈÊÍÌÎÓÒÔÕÚÙÛÇ]/g, (char) => {
    return UNACCENTED[ACCENTED.indexOf(char)] ?? char;
  });
}

export function normalizeAnswerOption(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .slice(0, 5);
}

/**
 * Hash canônico do enunciado + opções ordenadas. Duas questões com o mesmo
 * enunciado e opções (mesmo em ordem diferente) recebem a mesma chave.
 */
export function canonicalQuestionKey(statement: unknown, options: unknown): string {
  const ordered = Array.isArray(options)
    ? options
        .map((option: { text?: unknown; key?: unknown }) =>
          normalizeQuestionText(option?.text ?? option?.key),
        )
        .filter(Boolean)
        .sort()
    : [];
  const payload = `${normalizeQuestionText(statement)}|${ordered.join('|')}`;
  return createHash('sha256').update(payload).digest('hex');
}

/** Limiar para enviar um par à fila humana; configurável apenas o auto-merge. */
export const DEDUP_SIMILARITY_THRESHOLD = 0.85;
export const AUTO_DEDUP_THRESHOLD_ENV = 'AUTO_DEDUP_THRESHOLD';
const AUTO_DEDUP_THRESHOLD_DEFAULT = 0.97;

/** Auto-merge exige quase identidade; nunca abaixo do limiar da fila. */
export function autoDedupThreshold(): number {
  const raw = Number(process.env[AUTO_DEDUP_THRESHOLD_ENV]);
  if (!Number.isFinite(raw)) return AUTO_DEDUP_THRESHOLD_DEFAULT;
  return Math.min(0.999, Math.max(DEDUP_SIMILARITY_THRESHOLD, raw));
}

function trigrams(text: string): Set<string> {
  const padded = `  ${text} `;
  const grams = new Set<string>();
  for (let index = 0; index < padded.length - 2; index += 1) {
    grams.add(padded.slice(index, index + 3));
  }
  return grams;
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 && right.size === 0) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / (left.size + right.size - shared);
}

export interface SimilarityQuestion {
  statement: string;
  options?: { key?: unknown; text?: unknown }[] | null;
}

/**
 * Similaridade por trigramas no mesmo escopo editorial. O enunciado pesa 80%
 * e as opções 20%, para que paráfrases leves sejam detectadas sem comparar
 * questões de matérias diferentes (o chamador filtra board/career/subject).
 */
export function questionSimilarity(left: SimilarityQuestion, right: SimilarityQuestion): number {
  const statementScore = jaccard(
    trigrams(normalizeQuestionText(left.statement)),
    trigrams(normalizeQuestionText(right.statement)),
  );
  const optionText = (question: SimilarityQuestion) =>
    (Array.isArray(question.options) ? question.options : [])
      .map((option) => normalizeQuestionText(option?.text ?? option?.key))
      .filter(Boolean)
      .sort()
      .join(' ');
  const optionScore = jaccard(trigrams(optionText(left)), trigrams(optionText(right)));
  return Math.round((statementScore * 0.8 + optionScore * 0.2) * 1000) / 1000;
}

/** Rótulo pt-BR exibido ao aluno. A participação da IA é metadado interno. */
export function sourceLabelFor(
  origin: string | null | undefined,
  sourceKind: string | null | undefined,
  answerOrigin: string | null | undefined,
): string {
  if (origin === 'doctrine' || sourceKind === 'estudo') {
    return 'Fonte de estudo · Doutrina';
  }
  if (origin === 'manual') return 'Questão manual';
  if (answerOrigin === 'answer_key') return 'Prova oficial · gabarito';
  if (answerOrigin === 'ai_inferred') return 'Prova oficial · resposta validada';
  return 'Prova oficial';
}

/**
 * Uma resposta só pontua se vier do gabarito ou se uma inferência da IA foi
 * aprovada por humano. Linhas legadas (answerOrigin nulo) seguem valendo.
 */
export function canScoreQuestion(question: {
  status?: string | null;
  answerOrigin?: string | null;
  answerApprovedBy?: string | null;
}): boolean {
  if (question.status && question.status !== 'approved') return false;
  if (!question.answerOrigin) return true;
  if (question.answerOrigin === 'answer_key') return true;
  return question.answerOrigin === 'ai_inferred' && Boolean(question.answerApprovedBy);
}

/** Conferência cruzada: o gabarito enviado sempre prevalece sobre a IA. */
export function checkAnswerKeyDivergence(
  inferred: unknown,
  answerKey: unknown,
): { diverged: boolean; inferredOption: string; keyOption: string } {
  const inferredOption = normalizeAnswerOption(inferred);
  const keyOption = normalizeAnswerOption(answerKey);
  return {
    diverged: Boolean(inferredOption && keyOption && inferredOption !== keyOption),
    inferredOption,
    keyOption,
  };
}

/** Avisos exibidos ao curador; `NO_ANSWER_KEY` é informativo, não bloqueia. */
export function buildQuestionWarnings(input: {
  hasAnswerKey?: boolean;
  hasInferredAnswer?: boolean;
  confidence?: number | null;
  diverged?: boolean;
  duplicate?: boolean;
}): WarningCode[] {
  const warnings: WarningCode[] = [];
  if (!input.hasAnswerKey) warnings.push(WARNING_CODES.NO_ANSWER_KEY);
  if (input.hasInferredAnswer && (input.confidence ?? 1) < 0.7) {
    warnings.push(WARNING_CODES.LOW_CONFIDENCE);
  }
  if (input.diverged) warnings.push(WARNING_CODES.AI_DIVERGENCE);
  if (input.duplicate) warnings.push(WARNING_CODES.DUPLICATE_CANDIDATE);
  return warnings;
}
