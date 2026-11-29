/** Tipos e textos compartilhados entre cliente e servidor da Arena de Cartas. */

export interface ArenaOption {
  key: string;
  text: string;
}

/** Carta pública: nunca contém gabarito nem comentário. */
export interface ArenaCard {
  questionId: string;
  code: string;
  subject: string;
  topic: string;
  difficulty: string;
  statement: string;
  options: ArenaOption[];
}

export interface CardGameAnswer {
  questionId: string;
  optionKey: string;
}

export interface CardGameStartResult {
  runId: string;
  seed: string;
  cards: ArenaCard[];
  xpAwardedToday: number;
  xpRemainingToday: number;
}

export interface CardGameFinishPayload {
  answers: CardGameAnswer[];
}

export interface ArenaRoundFeedback {
  questionId: string;
  correct: boolean;
  multiplier: number;
}

export interface CardGameRunResult {
  runId: string;
  score: number;
  correctCount: number;
  maxCombo: number;
  xpAwarded: number;
  xpRemainingToday: number;
  rounds: ArenaRoundFeedback[];
  replayed: boolean;
}

export const ARENA_MESSAGES = {
  lobbyTitle: 'Arena de Cartas',
  lobbyRules: 'Cinco cartas, até 60 XP por partida. O gabarito só aparece no fim.',
  start: 'Começar partida',
  playing: 'Escolha uma alternativa para virar a carta.',
  emptyPool: 'São necessárias pelo menos 5 questões aprovadas para jogar.',
  expired: 'Esta partida expirou após 30 minutos. Comece outra.',
  invalidAnswers: 'Responda as 5 cartas com alternativas válidas, sem repetir questões.',
  notFound: 'Partida não encontrada para esta sessão.',
  resultTitle: 'Partida encerrada',
  noXpToday: 'Teto de hoje atingido: a pontuação conta, o XP não.',
  playAgain: 'Jogar de novo',
  errorTitle: 'Não foi possível continuar',
  back: 'Voltar ao início',
} as const;
