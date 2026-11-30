/**
 * Regras puras da Trilha do Concurso: sem banco, rotas, Express ou repositórios.
 * Tabuleiro calibrado, movimento por casa e pontuação reaproveitada da Arena.
 */
import type {
  TrilhaAnswerRecord,
  TrilhaFinishResult,
  TrilhaTile,
} from '../../shared/games/trilha.ts';
import { type RunScore, scoreRun } from './card-game.ts';

export const BOARD_SIZE = 25;
export const MIN_POOL = 5;
export const WRONG_STEP = -1;

/** Escadas e cobras: posições calibradas num único lugar (from → to). */
export const LADDERS = [
  { from: 3, to: 22 },
  { from: 7, to: 15 },
  { from: 12, to: 24 },
] as const;
export const SNAKES = [
  { from: 18, to: 5 },
  { from: 21, to: 9 },
] as const;

/** O layout é calibrado; a seed determina as questões, não a geometria do tabuleiro. */
export function buildBoard(_seed: string): TrilhaTile[] {
  const tiles: TrilhaTile[] = Array.from({ length: BOARD_SIZE }, (_, index) => ({
    index: index + 1,
    kind: 'normal' as const,
  }));
  for (const ladder of LADDERS) {
    tiles[ladder.from - 1] = { index: ladder.from, kind: 'escada', target: ladder.to };
  }
  for (const snake of SNAKES) {
    tiles[snake.from - 1] = { index: snake.from, kind: 'cobra', target: snake.to };
  }
  return tiles;
}

/** Casa fora do intervalo nunca acontece, mas o fallback mantém a função total. */
export function tileAt(tiles: readonly TrilhaTile[], position: number): TrilhaTile {
  return tiles[position - 1] ?? { index: position, kind: 'normal' };
}

export interface TrilhaMove {
  position: number;
  bonusPending: boolean;
  finished: boolean;
  climbed: boolean;
  eliminated: boolean;
}

/** Aplica a regra da casa: +1/−1, escada exige bônus, cobra desce no erro. */
export function moveOnTile(
  position: number,
  tile: TrilhaTile,
  correct: boolean,
  bonusPending: boolean,
): TrilhaMove {
  const target = tile.target;
  if (bonusPending) {
    if (correct && target !== undefined) {
      return {
        position: target,
        bonusPending: false,
        finished: target === BOARD_SIZE,
        climbed: true,
        eliminated: false,
      };
    }
    const advanced = Math.min(BOARD_SIZE, position + 1);
    return {
      position: advanced,
      bonusPending: false,
      finished: advanced === BOARD_SIZE,
      climbed: false,
      eliminated: false,
    };
  }
  if (!correct) {
    const eliminated = tile.kind === 'cobra' && target !== undefined;
    return {
      position: eliminated && target !== undefined ? target : Math.max(1, position + WRONG_STEP),
      bonusPending: false,
      finished: false,
      climbed: false,
      eliminated,
    };
  }
  if (tile.kind === 'escada' && target !== undefined) {
    return {
      position,
      bonusPending: true,
      finished: false,
      climbed: false,
      eliminated: false,
    };
  }
  const advanced = Math.min(BOARD_SIZE, position + 1);
  return {
    position: advanced,
    bonusPending: false,
    finished: advanced === BOARD_SIZE,
    climbed: false,
    eliminated: false,
  };
}

/** Reaproveita `scoreRun` da Arena: mesma escada de combo, teto de 60 por partida. */
export function scoreTrilha(answers: readonly TrilhaAnswerRecord[]): RunScore {
  return scoreRun(answers.map((answer) => answer.correct));
}

/** Projeção pura do resultado: sem banco, reaproveitada pelos caminhos de replay e finish. */
export interface FinishSource {
  id: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  maxCombo: number;
  xpAwarded: number;
}

export function finishResult(
  run: FinishSource,
  replayed: boolean,
  remaining: number,
): TrilhaFinishResult {
  return {
    runId: run.id,
    score: run.score,
    correctCount: run.correctCount,
    wrongCount: run.wrongCount,
    maxCombo: run.maxCombo,
    xpAwarded: run.xpAwarded,
    xpRemainingToday: remaining,
    replayed,
  };
}
