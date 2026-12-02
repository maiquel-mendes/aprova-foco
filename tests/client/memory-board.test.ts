import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAMES_COPY, MEMORY_UI_COPY } from '../../src/shared/games/games-copy.ts';
import { MEMORY_MESSAGES } from '../../src/shared/games/memory.ts';

function source(relative: string): string {
  return readFileSync(new URL(`../../src/${relative}`, import.meta.url), 'utf8');
}

const hub = source('components/games/GamesHub.tsx');
const view = source('components/games/memory/MemoryView.tsx');
const board = source('components/games/memory/MemoryBoard.tsx');
const css = source('components/games/memory/memory.css');
const adapter = source('repositories/postgres/PostgresRepository.ts');

describe('UI da Memória (sem navegador)', () => {
  it('hub ativa Memória e deixa só Bingo como em breve', () => {
    expect(GAMES_COPY.memoria.hint).toContain('30 XP');
    expect(GAMES_COPY.bingo.hint).toContain('Em breve');
    expect(hub).toContain("import { MemoryView } from './memory/MemoryView';");
    expect(hub).toContain("id: 'memoria', icon: Brain, ready: true");
    expect(hub).toContain("id: 'bingo', icon: Grid3x3, ready: false");
  });

  it('view usa contrato, estados e textos pt-BR centralizados', () => {
    expect(MEMORY_MESSAGES.emptyPool).toContain('8 questões');
    expect(MEMORY_UI_COPY.matched(2)).toContain('2/8');
    expect(view).toContain('repos.memory.startMemory');
    expect(view).toContain('repos.memory.flipMemory');
    expect(view).toContain('repos.memory.finishMemory');
    expect(view).toContain('aria-live="polite"');
    expect(view).toContain('role="alert"');
    expect(view).not.toContain('fetch(');
  });

  it('board acessível e CSS responsivo/dark', () => {
    expect(board).toContain('aria-label={isOpen ? card.text :');
    expect(board).toContain('disabled={disabled || isOpen}');
    expect(css).toContain('grid-template-columns: repeat(4, minmax(0, 1fr));');
    expect(css).toContain('@media (max-width: 400px)');
    expect(css).toContain('prefers-reduced-motion');
  });

  it('adapter cliente usa contrato único', () => {
    expect(adapter).toContain('readonly memory: IMemoryRepository');
    expect(adapter).toContain("'/api/v1/gamification/memory/start'");
    expect(adapter).toContain('/flip`');
    expect(adapter).toContain('/finish`');
  });
});
