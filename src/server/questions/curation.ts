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

/** Curador não pode aprovar item que ele próprio criou/enviou. */
export function assertIndependentReviewer(input: {
  reviewerId: string;
  createdBy?: string | null;
  batchCreatedBy?: string | null;
}): void {
  if (input.createdBy && input.createdBy === input.reviewerId) {
    throw new Error('Revisão independente exigida: o autor não pode revisar seu item.');
  }
  if (input.batchCreatedBy && input.batchCreatedBy === input.reviewerId) {
    throw new Error('Revisão independente exigida: o autor do lote não pode revisá-lo.');
  }
}
