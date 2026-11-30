import { describe, expect, it } from 'vitest';
import { scoreRun } from '../../src/server/gamification/card-game.ts';
import {
  BOARD_SIZE,
  buildBoard,
  LADDERS,
  moveOnTile,
  SNAKES,
  scoreTrilha,
  tileAt,
  WRONG_STEP,
} from '../../src/server/gamification/trilha.ts';
import type { TrilhaAnswerRecord } from '../../src/shared/games/trilha.ts';

describe('regras puras da Trilha do Concurso', () => {
  it('monta 25 casas com escadas e cobras calibradas e determinísticas', () => {
    const first = buildBoard('seed-a');
    expect(first).toHaveLength(BOARD_SIZE);
    expect(first).toEqual(buildBoard('seed-a'));
    expect(first).toEqual(buildBoard('outra-seed'));
    expect(first[0]).toEqual({ index: 1, kind: 'normal' });
    expect(first[BOARD_SIZE - 1]).toEqual({ index: BOARD_SIZE, kind: 'normal' });
    expect(first.filter((tile) => tile.kind === 'escada')).toHaveLength(LADDERS.length);
    expect(first.filter((tile) => tile.kind === 'cobra')).toHaveLength(SNAKES.length);
    expect(tileAt(first, 99).index).toBe(99);
  });

  it('avança uma casa no acerto e recua uma no erro, sem baixar de 1', () => {
    const normal = { index: 2, kind: 'normal' as const };
    expect(moveOnTile(2, normal, true, false)).toMatchObject({
      position: 3,
      finished: false,
      bonusPending: false,
    });
    expect(moveOnTile(2, normal, false, false).position).toBe(2 + WRONG_STEP);
    expect(moveOnTile(1, { index: 1, kind: 'normal' }, false, false).position).toBe(1);
  });

  it('escada exige a questão bônus e cobra desce no erro da eliminatória', () => {
    const ladder = buildBoard('seed')[LADDERS[0]!.from - 1]!;
    const offered = moveOnTile(LADDERS[0]!.from, ladder, true, false);
    expect(offered).toMatchObject({ bonusPending: true, position: LADDERS[0]!.from });
    expect(moveOnTile(LADDERS[0]!.from, ladder, true, true)).toMatchObject({
      position: LADDERS[0]!.to,
      climbed: true,
    });
    expect(moveOnTile(LADDERS[0]!.from, ladder, false, true).climbed).toBe(false);

    const snake = buildBoard('seed')[SNAKES[0]!.from - 1]!;
    expect(moveOnTile(SNAKES[0]!.from, snake, false, false)).toMatchObject({
      position: SNAKES[0]!.to,
      eliminated: true,
    });
    expect(moveOnTile(SNAKES[0]!.from, snake, true, false).eliminated).toBe(false);
  });

  it('termina ao acertar a última casa e mantém o teto de 60 da Arena', () => {
    const last = tileAt(buildBoard('seed'), BOARD_SIZE);
    expect(moveOnTile(BOARD_SIZE, last, true, false)).toMatchObject({
      position: BOARD_SIZE,
      finished: true,
    });
    expect(moveOnTile(BOARD_SIZE, last, false, false)).toMatchObject({
      position: BOARD_SIZE - 1,
      finished: false,
    });

    const answers: TrilhaAnswerRecord[] = Array.from({ length: 8 }, (_, index) => ({
      questionId: `q-${index}`,
      optionKey: 'A',
      correct: true,
      kind: 'main',
    }));
    const scored = scoreTrilha(answers);
    expect(scored).toEqual(scoreRun(answers.map((answer) => answer.correct)));
    expect(scored.xpAwarded).toBe(60);
    expect(scoreTrilha([]).xpAwarded).toBe(0);
  });
});
