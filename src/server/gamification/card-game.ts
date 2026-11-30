/**
 * Regras puras da Arena de Cartas: sem banco, rotas, Express ou repositórios.
 * Toda calibragem de economia vive nas constantes exportadas abaixo.
 */
import type { CardGameAnswer } from '../../shared/gamification/arena.ts';

export const HAND_SIZE = 5;
export const COMBO_MULTIPLIERS = [1, 1.5, 2, 2.5, 3] as const;
export const SCORE_STEP_XP = 10;
export const MAX_XP_PER_RUN = 60;
export const MAX_XP_PER_DAY = 100;
export const RUN_TTL_MINUTES = 30;

const RUN_TTL_MS = RUN_TTL_MINUTES * 60_000;

function seedToUint(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed curta e auditável; a pureza das regras não depende dela. */
export function createSeed(now = Date.now()): string {
  return `${now.toString(36)}-${Math.floor(Math.random() * 0xffffff).toString(36)}`;
}

/** Ordem canônica por id antes da seed: mesma seed + mesmo pool ⇒ mesma mão. */
export function drawQuestions(
  poolIds: readonly string[],
  seed: string,
  size = HAND_SIZE,
): string[] {
  const pool = [...new Set(poolIds)].sort();
  const random = randomFrom(seedToUint(seed));
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [pool[index], pool[target]] = [pool[target]!, pool[index]!];
  }
  return pool.slice(0, Math.min(size, pool.length));
}

export interface ScoreRound {
  correct: boolean;
  multiplier: number;
}

export interface RunScore {
  score: number;
  correctCount: number;
  maxCombo: number;
  xpRaw: number;
  xpAwarded: number;
  rounds: ScoreRound[];
}

export function multiplierForCombo(combo: number): number {
  const index = Math.max(0, Math.min(combo, COMBO_MULTIPLIERS.length - 1));
  return COMBO_MULTIPLIERS[index]!;
}

/** Multiplicador usa o combo antes do acerto atual; erro zera a sequência. */
export function scoreRun(correctFlags: readonly boolean[]): RunScore {
  let combo = 0;
  let maxCombo = 0;
  let score = 0;
  let xpRaw = 0;
  const rounds: ScoreRound[] = [];

  for (const correct of correctFlags) {
    const multiplier = correct ? multiplierForCombo(combo) : 1;
    if (correct) {
      combo += 1;
      maxCombo = Math.max(maxCombo, combo);
      score += SCORE_STEP_XP * multiplier;
      xpRaw += Math.round(SCORE_STEP_XP * multiplier);
    } else {
      combo = 0;
    }
    rounds.push({ correct, multiplier });
  }

  return {
    score,
    correctCount: correctFlags.filter(Boolean).length,
    maxCombo,
    xpRaw,
    xpAwarded: Math.min(xpRaw, MAX_XP_PER_RUN),
    rounds,
  };
}

/** Teto diário conta só XP da Arena; o dia vem de `now()` no servidor. */
export function applyDailyCeiling(
  xp: number,
  alreadyAwardedToday: number,
): { granted: number; remaining: number } {
  const available = Math.max(0, MAX_XP_PER_DAY - Math.max(0, alreadyAwardedToday));
  const granted = Math.max(0, Math.min(Math.max(0, xp), available));
  return { granted, remaining: available - granted };
}

export function isRunExpired(startedAt: Date | string, now = new Date()): boolean {
  const started = startedAt instanceof Date ? startedAt.getTime() : Date.parse(startedAt);
  return Number.isFinite(started) && now.getTime() - started > RUN_TTL_MS;
}

/** Janela UTC do dia do servidor, usada no finish — nunca vinda do cliente. */
export function dayBounds(now = new Date()): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return { start, end: new Date(start.getTime() + 86_400_000) };
}

/** Conjunto exato de 5 respostas, sem duplicatas e com alternativas válidas. */
export function validateAnswers(
  questionIds: readonly string[],
  answers: readonly CardGameAnswer[],
  optionKeys: Readonly<Record<string, readonly string[]>>,
): boolean {
  if (questionIds.length === 0 || answers.length !== questionIds.length) return false;
  const allowed = new Set(questionIds);
  const seen = new Set<string>();
  for (const answer of answers) {
    if (!allowed.has(answer.questionId) || seen.has(answer.questionId)) return false;
    seen.add(answer.questionId);
    const options = optionKeys[answer.questionId];
    if (!options || !options.includes(answer.optionKey)) return false;
  }
  return seen.size === questionIds.length;
}
