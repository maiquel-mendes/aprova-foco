import { describe, expect, it } from 'vitest';
import {
  buildMemoryCards,
  formatSource,
  scoreMemory,
} from '../../src/server/gamification/memory.ts';
import { MEMORY_CARD_COUNT } from '../../src/shared/games/memory.ts';

const QUESTIONS = Array.from({ length: 8 }, (_, index) => ({
  id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  subject: 'Direito Constitucional',
  topic: 'Tema',
  statement: `Enunciado ${index + 1}`,
  answer: `Resposta ${index + 1}`,
  source: index === 0 ? 'Lei X · 2024' : undefined,
}));

describe('regras puras da Memória', () => {
  it('gera 16 cartas por seed sem gabarito público', () => {
    const cards = buildMemoryCards(QUESTIONS, 'seed-a');
    expect(cards).toHaveLength(MEMORY_CARD_COUNT);
    expect(buildMemoryCards(QUESTIONS, 'seed-a')).toEqual(cards);
    for (const card of cards) {
      const raw = card as unknown as Record<string, unknown>;
      expect(raw.correctOption).toBeUndefined();
      expect(raw.questionId).toBeUndefined();
    }
  });

  it('seeds diferentes mudam a ordem', () => {
    const a = buildMemoryCards(QUESTIONS, 'seed-a').map((card) => `${card.side}:${card.text}`);
    const b = buildMemoryCards(QUESTIONS, 'seed-b').map((card) => `${card.side}:${card.text}`);
    expect(a).not.toEqual(b);
  });

  it('pontuação reaproveita scoreRun e fonte omite vazio', () => {
    expect(scoreMemory([true, true, false, true]).score).toBe(35);
    expect(formatSource({ title: 'Lei', board: 'STF', year: 2024 })).toBe('Lei · STF · 2024');
    expect(formatSource({ title: '', board: null, year: null })).toBeUndefined();
  });
});
