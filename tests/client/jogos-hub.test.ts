import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAMES_COPY, TRILHA_UI_COPY } from '../../src/shared/games/games-copy.ts';
import { TRILHA_MESSAGES } from '../../src/shared/games/trilha.ts';

function source(relative: string): string {
  return readFileSync(new URL(`../../src/${relative}`, import.meta.url), 'utf8');
}

function lineCount(text: string): number {
  return text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length;
}

const app = source('App.tsx');
const hub = source('components/games/GamesHub.tsx');
const picker = source('components/games/SubjectPicker.tsx');
const view = source('components/games/trilha/TrilhaView.tsx');
const board = source('components/games/trilha/TrilhaBoard.tsx');
const hubCss = source('components/games/games.css');
const trilhaCss = source('components/games/trilha/trilha.css');
const adapter = source('repositories/postgres/PostgresRepository.ts');

describe('hub Jogos e Trilha do Concurso (sem navegador)', () => {
  it('H1/H3: item Jogos no header, Arena dentro do hub e sem item Arena solto', () => {
    expect(app).toContain("import { GamesHub } from './components/games/GamesHub';");
    expect(app).toContain("{ id: 'games', label: 'Jogos', shortLabel: 'Jogos', icon: Crown },");
    expect(app).toContain("{section === 'games' && <GamesHub uid={sessionUser.uid} />}");
    expect(app).not.toContain("| 'arena'");
    expect(app).not.toContain("id: 'arena'");
    expect(hub).toContain("import { CardGameView } from '../arena/CardGameView';");
    expect(hub).toContain("useState<Game>('arena')");
    // Guarda de tamanho de App.tsx; recalibrada após b1e4a85 (+3 linhas).
    expect(lineCount(app)).toBe(462);
  });

  it('H4: quatro cards, só o Bingo "em breve" desabilitado e navegação por teclado', () => {
    expect(hub).toContain('role="tablist"');
    expect(hub).toContain('role="tab"');
    expect((hub.match(/aria-selected=/g) ?? []).length).toBe(1);
    expect(hub).toContain('aria-current={active === game.id');
    expect(hub).toContain('aria-disabled={!game.ready}');
    expect(hub).toContain('disabled={!game.ready}');
    expect(GAMES_COPY.memoria.hint).not.toContain('Em breve');
    expect(GAMES_COPY.memoria.hint).toContain('30 XP');
    expect(GAMES_COPY.bingo.hint).toContain('Em breve');
    expect(hub).toContain('{copy.label}');
    expect(hub).not.toContain("id: 'arena', label:");
  });

  it('S1/S2: Aleatório é o default e a lista vem do repositório', () => {
    expect(GAMES_COPY.random).toContain('Aleatório');
    expect(picker).toContain('<option value="">{GAMES_COPY.random}</option>');
    expect(picker).toContain('{subjects.map((subject) => (');
    expect(hub).toContain('.listTrilhaSubjects(uid)');
    expect(hub).toContain('<TrilhaView uid={uid} subjects={subjects}');
  });

  it('H4/V3/V4: estados em pt-BR centralizados, aria-live e CSS acessível', () => {
    expect(TRILHA_MESSAGES.emptyPool).toContain('5 questões');
    expect(TRILHA_UI_COPY.correct(3)).toBe('Acertou! Você está na casa 3.');
    expect(TRILHA_UI_COPY.wrong(1)).toBe('Errou. Voltou para a casa 1.');
    expect(TRILHA_UI_COPY.summary(2, 1, 3)).toContain('Maior sequência: 3');
    expect(TRILHA_UI_COPY.score(70, 0, 40)).toContain('XP restante hoje: 40');
    expect(view).toContain('aria-live="polite"');
    expect(view).toContain('role="alert"');
    expect(view).toContain('{TRILHA_UI_COPY.summary(');
    expect(view).not.toContain('Encerrar trilha');
    expect(view).not.toContain('Preparando trilha');
    expect(board).toContain('aria-label={TRILHA_MESSAGES.board}');
    expect(board).toContain('role="img"');
    expect(hubCss).toContain('.dark .games-hub');
    expect(hubCss).toContain(':focus-visible');
    expect(hubCss).toMatch(/@media\s*\(max-width:\s*400px\)/);
    expect(hubCss).toContain('prefers-reduced-motion');
    expect(trilhaCss).toMatch(/repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
    expect(trilhaCss).toMatch(/@media\s*\(max-width:\s*640px\)/);
    expect(trilhaCss).toContain('prefers-reduced-motion');
  });

  it('T12/G2: contrato único no cliente e testes da Arena intactos', () => {
    expect(adapter).toContain('readonly trilha: ITrilhaRepository');
    expect(adapter).toContain("'/api/v1/gamification/trilha/start'");
    expect(adapter).toContain('/answer`');
    expect(adapter).toContain('/finish`');
    expect(source('repositories/contracts.ts')).toContain('readonly trilha: ITrilhaRepository;');
    expect(lineCount(source('server/routes/v1.ts'))).toBe(947);
    expect(
      lineCount(
        readFileSync(
          new URL('../../tests/server/card-game-routes.test.ts', import.meta.url),
          'utf8',
        ),
      ),
    ).toBe(369);
  });
});
