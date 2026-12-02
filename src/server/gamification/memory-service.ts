/** Orquestração da Memória: regras puras + persistência, sem rotas nem React. */
import {
  MEMORY_MESSAGES,
  type MemoryAnswerRecord,
  type MemoryFinishResult,
  type MemoryFlipPayload,
  type MemoryFlipResult,
  type MemoryStartInput,
  type MemoryStartResult,
} from '../../shared/games/memory.ts';
import { getPgDb } from '../db/client.ts';
import { pgCountGamePool, pgDrawGameQuestionIds } from '../repositories/game-pool-query.ts';
import { pgListGameSubjects } from '../repositories/game-subjects-query.ts';
import { dailyGameState } from '../repositories/game-xp.ts';
import { pgFinishMemoryRun } from '../repositories/memory-finish.ts';
import * as runs from '../repositories/memory-runs.ts';
import { createSeed, isRunExpired } from './card-game.ts';
import {
  buildMemoryCards,
  buildMemoryPairMap,
  formatSource,
  isMatchingPair,
  MEMORY_POOL_SIZE,
  scoreMemory,
} from './memory.ts';

export type MemoryErrorCode = 'empty_pool' | 'invalid_flip' | 'expired' | 'not_found';

const STATUS: Record<MemoryErrorCode, number> = {
  empty_pool: 409,
  invalid_flip: 400,
  expired: 410,
  not_found: 404,
};

export class MemoryError extends Error {
  constructor(
    readonly code: MemoryErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MemoryError';
  }
}

/** Tradução única erro → resposta HTTP, reaproveitada por todas as rotas. */
export function errorResponse(error: unknown): { status: number; body: { error: string } } {
  return {
    status: error instanceof MemoryError ? STATUS[error.code] : 500,
    body: {
      error: error instanceof MemoryError ? error.message : 'Falha na Memória.',
    },
  };
}

function notFound(): MemoryError {
  return new MemoryError('not_found', MEMORY_MESSAGES.notFound);
}

/** Textos públicos vêm do registro; o verso inclui a fonte formatada no servidor. */
function toInput(secret: runs.MemorySecret) {
  return {
    id: secret.questionId,
    subject: secret.subject,
    topic: secret.topic,
    statement: secret.statement,
    answer: secret.answer,
    source: formatSource(secret.source),
  };
}

async function cardsForRun(seed: string, secrets: readonly runs.MemorySecret[]) {
  return buildMemoryCards(secrets.map(toInput), seed);
}

export async function listMemorySubjects(): Promise<string[]> {
  return pgListGameSubjects();
}

export async function startMemory(
  userId: string,
  input: MemoryStartInput = {},
): Promise<MemoryStartResult> {
  const subject =
    typeof input.subject === 'string' && input.subject.trim() ? input.subject.trim() : null;
  return getPgDb().transaction(async (tx) => {
    if ((await pgCountGamePool(subject, tx)) < MEMORY_POOL_SIZE) {
      throw new MemoryError('empty_pool', MEMORY_MESSAGES.emptyPool);
    }
    const found = await runs.pgFindOpenMemoryRun(userId, tx);
    if (found) {
      if (isRunExpired(found.startedAt)) await runs.pgExpireMemoryRun(found.id, userId, tx);
      else {
        const { remaining } = await dailyGameState(tx, userId);
        return {
          runId: found.id,
          seed: found.seed,
          subject: found.subject,
          cards: await cardsForRun(
            found.seed,
            await runs.pgGetMemorySecrets(found.questionIds, tx),
          ),
          xpRemainingToday: remaining,
        };
      }
    }
    const seed = createSeed();
    const ids = await pgDrawGameQuestionIds(seed, { subject, size: MEMORY_POOL_SIZE }, tx);
    if (ids.length < MEMORY_POOL_SIZE) {
      throw new MemoryError('empty_pool', MEMORY_MESSAGES.emptyPool);
    }
    const secrets = await runs.pgGetMemorySecrets(ids, tx);
    if (secrets.length < MEMORY_POOL_SIZE) {
      throw new MemoryError('empty_pool', MEMORY_MESSAGES.emptyPool);
    }
    const cards = await cardsForRun(seed, secrets);
    const run = await runs.pgStartMemoryRun(
      userId,
      seed,
      subject,
      cards.map((card) => card.cardId),
      ids,
      tx,
    );
    const { remaining } = await dailyGameState(tx, userId);
    return {
      runId: run.id,
      seed: run.seed,
      subject: run.subject,
      cards: cards.map((card) => ({
        cardId: card.cardId,
        side: card.side,
        subject: card.subject,
        topic: card.topic,
        text: card.text,
        ...(card.source ? { source: card.source } : {}),
      })),
      xpRemainingToday: remaining,
    };
  });
}

/** A ordem pública é a gravada no run; nenhum campo do corpo é confiado. */
export async function flipMemory(
  userId: string,
  runId: string,
  payload: MemoryFlipPayload,
): Promise<MemoryFlipResult> {
  return getPgDb().transaction(async (tx) => {
    const found = await runs.pgGetMemoryRunWithSecrets(runId, userId, tx);
    if (!found || found.run.status !== 'open') throw notFound();
    const { run, secrets } = found;
    if (isRunExpired(run.startedAt)) {
      await runs.pgExpireMemoryRun(run.id, userId, tx);
      throw new MemoryError('expired', MEMORY_MESSAGES.expired);
    }
    const ids = payload?.cardIds ?? [];
    // Só pares corretos saem do tabuleiro; erro devolve as cartas para a posição original.
    const used = new Set(
      run.answers
        .filter((answer) => answer.correct)
        .flatMap((answer) => [answer.cardA, answer.cardB]),
    );
    const pairMap = buildMemoryPairMap(secrets.map(toInput), run.seed);
    if (
      ids.length !== 2 ||
      ids[0] === ids[1] ||
      used.has(ids[0]!) ||
      used.has(ids[1]!) ||
      !pairMap.has(ids[0]!) ||
      !pairMap.has(ids[1]!)
    ) {
      throw new MemoryError('invalid_flip', MEMORY_MESSAGES.invalidFlip);
    }
    const correct = isMatchingPair(pairMap, ids[0]!, ids[1]!);
    const a = pairMap.get(ids[0]!);
    const b = pairMap.get(ids[1]!);
    if (!a || !b) throw new MemoryError('invalid_flip', MEMORY_MESSAGES.invalidFlip);
    const flags = [...run.answers.map((answer) => answer.correct), correct];
    const scoring = scoreMemory(flags);
    const answers: MemoryAnswerRecord[] = [
      ...run.answers,
      {
        cardA: ids[0]!,
        cardB: ids[1]!,
        questionId: correct ? a.questionId : null,
        correct,
      },
    ];
    const updated = await runs.pgAdvanceMemoryRun(
      run.id,
      userId,
      {
        answers,
        flips: run.flips + 1,
        matchedPairs: run.matchedPairs + (correct ? 1 : 0),
        wrongCount: run.wrongCount + (correct ? 0 : 1),
        maxCombo: scoring.maxCombo,
        score: scoring.score,
      },
      tx,
    );
    if (!updated) throw notFound();
    const { remaining } = await dailyGameState(tx, userId);
    return {
      runId: run.id,
      correct,
      matchedPairs: updated.matchedPairs,
      flips: updated.flips,
      score: updated.score,
      xpRemainingToday: remaining,
    };
  });
}

export async function finishMemory(userId: string, runId: string): Promise<MemoryFinishResult> {
  const found = await runs.pgGetMemoryRun(runId, userId);
  if (!found) throw notFound();
  if (found.status === 'open' && isRunExpired(found.startedAt)) {
    await runs.pgExpireMemoryRun(runId, userId);
    throw new MemoryError('expired', MEMORY_MESSAGES.expired);
  }
  const result = await pgFinishMemoryRun(runId, userId);
  if (!result) throw notFound();
  return result;
}
