/** Orquestração da Arena: regras puras + persistência, sem rotas nem React. */
import {
  ARENA_MESSAGES,
  type ArenaCard,
  type CardGameFinishPayload,
  type CardGameRunResult,
  type CardGameStartResult,
} from '../../shared/gamification/arena.ts';
import * as runs from '../repositories/card-game-runs.ts';
import {
  type GameQuestion,
  pgDrawGameQuestionIds,
  pgHydrateGameCards,
} from '../repositories/game-pool-query.ts';
import { pgSumGameXpAwardedToday } from '../repositories/game-xp.ts';
import * as rules from './card-game.ts';

export type ArenaErrorCode = 'empty_pool' | 'invalid_answers' | 'expired' | 'not_found';

const ARENA_STATUS: Record<ArenaErrorCode, number> = {
  empty_pool: 409,
  invalid_answers: 400,
  expired: 410,
  not_found: 404,
};

export class ArenaError extends Error {
  constructor(
    readonly code: ArenaErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ArenaError';
  }
}

/** Tradução única erro → resposta HTTP, reaproveitada pelas duas rotas. */
export function errorResponse(error: unknown): { status: number; body: { error: string } } {
  return {
    status: error instanceof ArenaError ? ARENA_STATUS[error.code] : 500,
    body: { error: error instanceof ArenaError ? error.message : 'Falha na Arena.' },
  };
}

/** Carta pública: nunca leva gabarito, comentário ou resposta correta. */
function toCard(question: GameQuestion): ArenaCard {
  return {
    questionId: question.id,
    code: question.code,
    subject: question.subject,
    topic: question.topic,
    difficulty: question.difficulty,
    statement: question.statement,
    options: question.options.map(({ key, text }) => ({ key, text })),
  };
}

async function awardedToday(userId: string): Promise<number> {
  const { start, end } = rules.dayBounds();
  return pgSumGameXpAwardedToday(userId, start, end);
}

export async function startCardGame(userId: string): Promise<CardGameStartResult> {
  // A run aberta é reaproveitada antes de qualquer sorteio (R10).
  let run = await runs.pgFindOpenCardGameRun(userId);
  let cards: GameQuestion[];
  if (run) {
    cards = await pgHydrateGameCards(run.questionIds);
    if (cards.length !== run.questionIds.length) {
      throw new ArenaError('not_found', ARENA_MESSAGES.notFound);
    }
  } else {
    const seed = rules.createSeed();
    const ids = await pgDrawGameQuestionIds(seed);
    if (ids.length < rules.HAND_SIZE) {
      throw new ArenaError('empty_pool', ARENA_MESSAGES.emptyPool);
    }
    cards = await pgHydrateGameCards(ids);
    if (cards.length !== ids.length) throw new ArenaError('not_found', ARENA_MESSAGES.notFound);
    run = await runs.pgStartCardGameRun(userId, ids, seed);
  }

  const xpAwardedToday = await awardedToday(userId);
  return {
    runId: run.id,
    seed: run.seed,
    cards: cards.map(toCard),
    xpAwardedToday,
    xpRemainingToday: rules.applyDailyCeiling(0, xpAwardedToday).remaining,
  };
}

export async function finishCardGame(
  userId: string,
  runId: string,
  payload: CardGameFinishPayload,
): Promise<CardGameRunResult> {
  const found = await runs.pgGetCardGameRun(runId, userId);
  if (!found) throw new ArenaError('not_found', ARENA_MESSAGES.notFound);
  const { run, secrets } = found;
  if (run.status === 'finished') {
    const replay = await runs.pgReplayCardGameRun(run.id, userId);
    if (!replay) throw new ArenaError('not_found', ARENA_MESSAGES.notFound);
    return replay;
  }
  if (run.status === 'expired' || rules.isRunExpired(run.startedAt)) {
    await runs.pgExpireCardGameRun(run.id, userId);
    throw new ArenaError('expired', ARENA_MESSAGES.expired);
  }

  const answers = Array.isArray(payload?.answers) ? payload.answers : [];
  const optionKeys = Object.fromEntries(secrets.map((s) => [s.questionId, s.optionKeys]));
  if (!rules.validateAnswers(run.questionIds, answers, optionKeys)) {
    throw new ArenaError('invalid_answers', ARENA_MESSAGES.invalidAnswers);
  }

  const correctByQuestion = new Map(secrets.map((s) => [s.questionId, s.correctOption]));
  const isCorrect = (answer: { questionId: string; optionKey: string }) =>
    correctByQuestion.get(answer.questionId) === answer.optionKey;
  const scoring = rules.scoreRun(answers.map(isCorrect));
  const graded = answers.map((answer, index) => ({
    ...answer,
    correct: isCorrect(answer),
    multiplier: scoring.rounds[index]!.multiplier,
  }));
  const record = await runs.pgFinishCardGameRun(run.id, userId, {
    answers: graded,
    scoring,
  });
  if (!record) throw new ArenaError('not_found', ARENA_MESSAGES.notFound);
  return record;
}
