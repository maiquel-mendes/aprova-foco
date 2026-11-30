/** Tipos e textos compartilhados entre cliente e servidor da Trilha do Concurso. */

export type TileKind = 'normal' | 'escada' | 'cobra';

export interface TrilhaTile {
  index: number;
  kind: TileKind;
  target?: number;
}

/** Questão pública: nunca contém gabarito, comentário ou alternativa correta. */
export interface TrilhaQuestion {
  questionId: string;
  code: string;
  subject: string;
  topic: string;
  statement: string;
  options: { key: string; text: string }[];
}

export interface TrilhaAnswerRecord {
  questionId: string;
  optionKey: string;
  correct: boolean;
  kind: 'main' | 'bonus';
}

export interface TrilhaStartInput {
  subject?: string | null;
}

export interface TrilhaStartResult {
  runId: string;
  seed: string;
  subject: string | null;
  position: number;
  tiles: TrilhaTile[];
  question: TrilhaQuestion | null;
  xpRemainingToday: number;
}

export interface TrilhaAnswerPayload {
  questionId: string;
  optionKey: string;
}

export interface TrilhaAnswerResult {
  runId: string;
  position: number;
  correct: boolean;
  next: TrilhaQuestion | null;
  bonus: TrilhaQuestion | null;
  eliminated: boolean;
  finished: boolean;
  score: number;
  xpRemainingToday: number;
}

export interface TrilhaFinishResult {
  runId: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  maxCombo: number;
  xpAwarded: number;
  xpRemainingToday: number;
  replayed: boolean;
}

export const TRILHA_MESSAGES = {
  title: 'Trilha do Concurso',
  rules: 'Acerte e avance; erre e recue. Escadas escondem bônus, cobras eliminam.',
  start: 'Começar trilha',
  emptyPool: 'São necessárias pelo menos 5 questões aprovadas para esta disciplina.',
  invalidAnswer: 'Responda a questão da casa atual com uma alternativa válida.',
  expired: 'Esta trilha expirou após 30 minutos. Comece outra.',
  notFound: 'Trilha não encontrada para esta sessão.',
  board: 'Tabuleiro da Trilha do Concurso',
  pawn: 'Peão do aluno',
  ladder: 'Escada: questão bônus',
  snake: 'Cobra: questão eliminatória',
  bonus: 'Questão bônus da escada',
  eliminated: 'Você caiu na cobra e voltou ao destino.',
  climb: 'Você venceu o bônus e subiu a escada!',
  resultTitle: 'Trilha encerrada',
  noXpToday: 'Teto de hoje atingido: a pontuação conta, o XP não.',
  errorTitle: 'Não foi possível continuar',
  back: 'Voltar aos jogos',
} as const;
