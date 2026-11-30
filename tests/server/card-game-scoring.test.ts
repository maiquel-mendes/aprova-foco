import { describe, expect, it } from 'vitest';
import {
  applyDailyCeiling,
  COMBO_MULTIPLIERS,
  createSeed,
  dayBounds,
  drawQuestions,
  HAND_SIZE,
  isRunExpired,
  MAX_XP_PER_DAY,
  MAX_XP_PER_RUN,
  multiplierForCombo,
  RUN_TTL_MINUTES,
  SCORE_STEP_XP,
  scoreRun,
  validateAnswers,
} from '../../src/server/gamification/card-game.ts';

const POOL = ['c', 'a', 'e', 'b', 'd', 'f', 'g'];
const SEED = 'prova-1';

describe('regras puras da Arena de Cartas', () => {
  it('sorteia 5 questões reprodutíveis a partir do pool ordenado', () => {
    const first = drawQuestions(POOL, SEED);
    const shuffledAgain = drawQuestions([...POOL].reverse(), SEED);
    expect(first).toHaveLength(HAND_SIZE);
    expect(first).toEqual(shuffledAgain);
    expect(new Set(first).size).toBe(HAND_SIZE);
    expect(first.every((id) => POOL.includes(id))).toBe(true);
    expect(drawQuestions(POOL, 'outra-seed')).not.toEqual(first);
  });

  it('usa as constantes nomeadas da economia', () => {
    expect(COMBO_MULTIPLIERS).toEqual([1, 1.5, 2, 2.5, 3]);
    expect(SCORE_STEP_XP).toBe(10);
    expect(MAX_XP_PER_RUN).toBe(60);
    expect(MAX_XP_PER_DAY).toBe(100);
    expect(RUN_TTL_MINUTES).toBe(30);
    expect(createSeed(1_700_000_000_000)).toMatch(/^.+-.+$/);
  });

  it('aplica o multiplicador pelo combo anterior ao acerto', () => {
    expect([0, 1, 2, 3, 4, 99].map(multiplierForCombo)).toEqual([1, 1.5, 2, 2.5, 3, 3]);

    const run = scoreRun([true, true, true, true, false]);
    expect(run.rounds.map((round) => round.multiplier)).toEqual([1, 1.5, 2, 2.5, 1]);
    expect(run.correctCount).toBe(4);
    expect(run.maxCombo).toBe(4);
    expect(run.score).toBe(10 + 15 + 20 + 25);
    expect(run.xpRaw).toBe(70);
    expect(run.xpAwarded).toBe(60);
  });

  it('mantém o score sem teto e zera o combo no erro', () => {
    const perfect = scoreRun([true, true, true, true, true]);
    expect(perfect.score).toBe(100);
    expect(perfect.maxCombo).toBe(5);
    expect(perfect.xpRaw).toBe(100);
    expect(perfect.xpAwarded).toBe(60);

    const broken = scoreRun([true, true, false, true]);
    expect(broken.rounds.map((round) => round.multiplier)).toEqual([1, 1.5, 1, 1]);
    expect(broken.score).toBe(35);
    expect(broken.maxCombo).toBe(2);
  });

  it('limita o XP a 60 por partida e 100 por dia', () => {
    expect(applyDailyCeiling(60, 0)).toEqual({ granted: 60, remaining: 40 });
    expect(applyDailyCeiling(40, 80)).toEqual({ granted: 20, remaining: 0 });
    expect(applyDailyCeiling(60, 100)).toEqual({ granted: 0, remaining: 0 });
    expect(applyDailyCeiling(-10, -50).granted).toBe(0);
  });

  it('expira depois de 30 minutos e usa a janela UTC do servidor', () => {
    const started = new Date('2026-11-29T12:00:00.000Z');
    expect(isRunExpired(started, new Date('2026-11-29T12:30:00.000Z'))).toBe(false);
    expect(isRunExpired(started, new Date('2026-11-29T12:30:01.000Z'))).toBe(true);
    expect(isRunExpired('2026-11-29T12:00:00.000Z', new Date('2026-11-29T13:00:00.000Z'))).toBe(
      true,
    );

    const bounds = dayBounds(new Date('2026-11-29T23:59:59.000Z'));
    expect(bounds.start.toISOString()).toBe('2026-11-29T00:00:00.000Z');
    expect(bounds.end.toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });

  it('aceita só o conjunto exato de respostas válidas', () => {
    const ids = ['q1', 'q2', 'q3'];
    const keys = { q1: ['A', 'B'], q2: ['A', 'C'], q3: ['B', 'C'] };
    const valid = ids.map((questionId) => ({
      questionId,
      optionKey: questionId === 'q3' ? 'B' : 'A',
    }));
    expect(validateAnswers(ids, valid, keys)).toBe(true);
    expect(validateAnswers(ids, [], keys)).toBe(false);
    expect(validateAnswers(ids, valid.slice(0, 2), keys)).toBe(false);
    expect(validateAnswers(ids, [valid[0]!, valid[0]!, valid[2]!], keys)).toBe(false);
    expect(
      validateAnswers(ids, [valid[0]!, valid[1]!, { questionId: 'q9', optionKey: 'A' }], keys),
    ).toBe(false);
    expect(
      validateAnswers(ids, [valid[0]!, valid[1]!, { questionId: 'q3', optionKey: 'D' }], keys),
    ).toBe(false);
  });
});
