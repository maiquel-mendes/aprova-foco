/** Tipos e textos compartilhados do Jogo da Memória: pares pergunta → resposta. */

export type MemoryCardSide = 'statement' | 'answer';

/** Carta pública: sem gabarito, sem comentário e sem qualquer vínculo com o par. */
export interface MemoryCard {
  cardId: string;
  side: MemoryCardSide;
  subject: string;
  topic: string;
  text: string;
  /** Só no verso e só quando o registro da questão tem fonte preenchida. */
  source?: string;
}

/** Tentativa de par gravada no run: só ids e veredito, nunca o gabarito. */
export interface MemoryAnswerRecord {
  cardA: string;
  cardB: string;
  questionId: string | null;
  correct: boolean;
}

export interface MemoryStartInput {
  subject?: string | null;
}

export interface MemoryStartResult {
  runId: string;
  seed: string;
  subject: string | null;
  cards: MemoryCard[];
  xpRemainingToday: number;
}

/** O cliente envia só duas cartas; `source` existe para provar que o servidor o ignora. */
export interface MemoryFlipPayload {
  cardIds: string[];
  source?: string;
}

export interface MemoryFlipResult {
  runId: string;
  correct: boolean;
  matchedPairs: number;
  flips: number;
  score: number;
  xpRemainingToday: number;
}

export interface MemoryFinishResult {
  runId: string;
  score: number;
  matchedPairs: number;
  flips: number;
  xpAwarded: number;
  xpRemainingToday: number;
  replayed: boolean;
}

/** 8 pares (16 cartas) e 30 XP por partida: constantes únicas para cliente e servidor. */
export const MEMORY_PAIRS = 8;
export const MEMORY_CARD_COUNT = MEMORY_PAIRS * 2;
export const MEMORY_XP_PER_RUN = 30;

export const MEMORY_MESSAGES = {
  title: 'Jogo da Memória',
  rules: 'Vire duas cartas por vez: enunciado e resposta correta da mesma questão formam o par.',
  start: 'Começar partida',
  emptyPool: 'São necessárias pelo menos 8 questões aprovadas para esta disciplina.',
  invalidFlip: 'Vire exatamente duas cartas diferentes que ainda não formaram par.',
  expired: 'Esta partida expirou após 30 minutos. Comece outra.',
  notFound: 'Partida de memória não encontrada para esta sessão.',
  matched: 'Par encontrado!',
  wrong: 'Quase! Tente outro par.',
  resultTitle: 'Partida de memória encerrada',
  noXpToday: 'Teto de hoje atingido: a pontuação conta, o XP não.',
  errorTitle: 'Não foi possível continuar',
  back: 'Voltar aos jogos',
} as const;
