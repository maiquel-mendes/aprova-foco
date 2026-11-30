/** Orquestração da Trilha: regras puras + persistência compartilhada, sem rotas/React. */
import {
  TRILHA_MESSAGES,
  type TrilhaAnswerPayload,
  type TrilhaAnswerRecord,
  type TrilhaAnswerResult,
  type TrilhaFinishResult,
  type TrilhaQuestion,
  type TrilhaStartInput,
  type TrilhaStartResult,
} from '../../shared/games/trilha.ts';
import { getPgDb } from '../db/client.ts';
import {
  type GameQuestion,
  pgCountGamePool,
  pgDrawGameQuestionIds,
  pgHydrateGameCards,
} from '../repositories/game-pool-query.ts';
import { pgListGameSubjects } from '../repositories/game-subjects-query.ts';
import { dailyGameState } from '../repositories/game-xp.ts';
import * as runs from '../repositories/trilha-runs.ts';
import { createSeed, isRunExpired } from './card-game.ts';
import { buildBoard, MIN_POOL, moveOnTile, scoreTrilha, tileAt } from './trilha.ts';

type Tx = Pick<ReturnType<typeof getPgDb>, 'select' | 'insert' | 'update' | 'execute'>;

interface QuestionContext {
  seed: string;
  subject: string | null;
  position: number;
  questionIds: string[];
  bonusQuestionIds: string[];
  answers: TrilhaAnswerRecord[];
}

export type TrilhaErrorCode = 'empty_pool' | 'invalid_answer' | 'expired' | 'not_found';

const STATUS: Record<TrilhaErrorCode, number> = {
  empty_pool: 409,
  invalid_answer: 400,
  expired: 410,
  not_found: 404,
};

export class TrilhaError extends Error {
  constructor(
    readonly code: TrilhaErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'TrilhaError';
  }
}

/** Tradução única erro → resposta HTTP, reaproveitada pelas três rotas. */
export function errorResponse(error: unknown): { status: number; body: { error: string } } {
  return {
    status: error instanceof TrilhaError ? STATUS[error.code] : 500,
    body: {
      error: error instanceof TrilhaError ? error.message : 'Falha na Trilha.',
    },
  };
}

function notFound(): TrilhaError {
  return new TrilhaError('not_found', TRILHA_MESSAGES.notFound);
}

/** Carta pública: nunca leva gabarito, comentário ou resposta correta. */
function toQuestion(question: GameQuestion): TrilhaQuestion {
  return {
    questionId: question.id,
    code: question.code,
    subject: question.subject,
    topic: question.topic,
    statement: question.statement,
    options: question.options.map(({ key, text }) => ({ key, text })),
  };
}

function currentId(context: QuestionContext, bonus: boolean): string | undefined {
  const kind = bonus ? 'bonus' : 'main';
  const index = context.answers.filter((answer) => answer.kind === kind).length;
  const ids = bonus ? context.bonusQuestionIds : context.questionIds;
  return ids[index];
}

/** Uma questão por casa, sorteada só quando necessário e gravada no run. */
async function ensureQuestion(
  context: QuestionContext,
  bonus: boolean,
  tx: Tx,
): Promise<{ id: string; questionIds: string[]; bonusQuestionIds: string[] }> {
  const current = currentId(context, bonus);
  if (current) {
    return {
      id: current,
      questionIds: context.questionIds,
      bonusQuestionIds: context.bonusQuestionIds,
    };
  }
  const salt = `${bonus ? 'b' : 'm'}:${context.position}`;
  const [id] = await pgDrawGameQuestionIds(
    context.seed,
    { subject: context.subject, salt, size: 1 },
    tx,
  );
  if (!id) throw new TrilhaError('empty_pool', TRILHA_MESSAGES.emptyPool);
  return {
    id,
    questionIds: bonus ? context.questionIds : [...context.questionIds, id],
    bonusQuestionIds: bonus ? [...context.bonusQuestionIds, id] : context.bonusQuestionIds,
  };
}

async function hydrate(ids: string[], tx: Tx): Promise<TrilhaQuestion | null> {
  if (ids.length === 0) return null;
  const [card] = await pgHydrateGameCards(ids, tx);
  return card ? toQuestion(card) : null;
}

async function currentQuestion(
  run: runs.TrilhaRun,
  bonus: boolean,
  tx: Tx,
): Promise<TrilhaQuestion | null> {
  const id = currentId(run, bonus);
  return id ? hydrate([id], tx) : null;
}

/** Disciplinas do pool aprovado: o seletor nunca repete uma lista fixa. */
export async function listTrilhaSubjects(): Promise<string[]> {
  return pgListGameSubjects();
}

export async function startTrilha(
  userId: string,
  input: TrilhaStartInput = {},
): Promise<TrilhaStartResult> {
  const subject =
    typeof input.subject === 'string' && input.subject.trim() ? input.subject.trim() : null;
  return getPgDb().transaction(async (tx) => {
    if ((await pgCountGamePool(subject, tx)) < MIN_POOL) {
      throw new TrilhaError('empty_pool', TRILHA_MESSAGES.emptyPool);
    }
    const found = await runs.pgFindOpenTrilhaRun(userId, tx);
    if (found) {
      if (isRunExpired(found.startedAt)) await runs.pgExpireTrilhaRun(found.id, userId, tx);
      else {
        const { remaining } = await dailyGameState(tx, userId);
        return {
          runId: found.id,
          seed: found.seed,
          subject: found.subject,
          position: found.position,
          tiles: found.tiles,
          question: await currentQuestion(found, found.pendingBonus, tx),
          xpRemainingToday: remaining,
        };
      }
    }
    const seed = createSeed();
    const context: QuestionContext = {
      seed,
      subject,
      position: 1,
      questionIds: [],
      bonusQuestionIds: [],
      answers: [],
    };
    const { id } = await ensureQuestion(context, false, tx);
    const run = await runs.pgStartTrilhaRun(userId, seed, subject, buildBoard(seed), id, tx);
    const { remaining } = await dailyGameState(tx, userId);
    return {
      runId: run.id,
      seed: run.seed,
      subject: run.subject,
      position: run.position,
      tiles: run.tiles,
      question: await hydrate([id], tx),
      xpRemainingToday: remaining,
    };
  });
}

export async function answerTrilha(
  userId: string,
  runId: string,
  payload: TrilhaAnswerPayload,
): Promise<TrilhaAnswerResult> {
  return getPgDb().transaction(async (tx) => {
    const found = await runs.pgGetTrilhaRun(runId, userId, tx);
    if (!found || found.run.status !== 'open') throw notFound();
    const { run, secrets } = found;
    if (isRunExpired(run.startedAt)) {
      await runs.pgExpireTrilhaRun(run.id, userId, tx);
      throw new TrilhaError('expired', TRILHA_MESSAGES.expired);
    }
    const bonus = run.pendingBonus;
    const questionId = currentId(run, bonus);
    const secret = secrets.find((item) => item.questionId === questionId);
    const optionKey = payload?.optionKey;
    if (
      !questionId ||
      payload?.questionId !== questionId ||
      !secret ||
      !optionKey ||
      !secret.optionKeys.includes(optionKey)
    ) {
      throw new TrilhaError('invalid_answer', TRILHA_MESSAGES.invalidAnswer);
    }
    const correct = secret.correctOption === optionKey;
    const move = moveOnTile(run.position, tileAt(run.tiles, run.position), correct, bonus);
    const record: TrilhaAnswerRecord = {
      questionId,
      optionKey,
      correct,
      kind: bonus ? 'bonus' : 'main',
    };
    const answers = [...run.answers, record];
    const scoring = scoreTrilha(answers);
    const context = { ...run, position: move.position, pendingBonus: move.bonusPending, answers };
    const next = move.finished ? null : await ensureQuestion(context, move.bonusPending, tx);
    const updated = await runs.pgAdvanceTrilhaRun(
      run.id,
      userId,
      {
        position: move.position,
        pendingBonus: move.bonusPending,
        completed: move.finished,
        questionIds: next?.questionIds ?? run.questionIds,
        bonusQuestionIds: next?.bonusQuestionIds ?? run.bonusQuestionIds,
        answers,
        score: scoring.score,
        correctCount: scoring.correctCount,
        wrongCount: answers.filter((answer) => !answer.correct).length,
        maxCombo: scoring.maxCombo,
      },
      tx,
    );
    if (!updated) throw notFound();
    const question = await hydrate(next ? [next.id] : [], tx);
    const { remaining } = await dailyGameState(tx, userId);
    return {
      runId: run.id,
      position: move.position,
      correct,
      next: move.bonusPending ? null : question,
      bonus: move.bonusPending ? question : null,
      eliminated: move.eliminated,
      finished: move.finished,
      score: scoring.score,
      xpRemainingToday: remaining,
    };
  });
}

export async function finishTrilha(userId: string, runId: string): Promise<TrilhaFinishResult> {
  const found = await runs.pgGetTrilhaRun(runId, userId);
  if (!found) throw notFound();
  if (found.run.status === 'open' && isRunExpired(found.run.startedAt)) {
    await runs.pgExpireTrilhaRun(runId, userId);
    throw new TrilhaError('expired', TRILHA_MESSAGES.expired);
  }
  const result = await runs.pgFinishTrilhaRun(runId, userId);
  if (!result) throw notFound();
  return result;
}
