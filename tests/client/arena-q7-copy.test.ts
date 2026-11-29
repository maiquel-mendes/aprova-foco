import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARENA_COPY } from '../../src/components/arena/ArenaMessages';
import { comboMeterLabel } from '../../src/components/arena/combo-display';
import { COMBO_MULTIPLIERS, multiplierForCombo } from '../../src/server/gamification/card-game';
import { ARENA_MESSAGES } from '../../src/shared/gamification/arena';

function source(relative: string): string {
  return readFileSync(new URL(`../../src/${relative}`, import.meta.url), 'utf8');
}

describe('Arena: multiplicador potencial e textos sem veredito', () => {
  it('usa multiplierForCombo do servidor como única escada no cliente', () => {
    const table = source('components/arena/CardGameTable.tsx');
    expect(table).toContain(
      "import { multiplierForCombo } from '../../server/gamification/card-game';",
    );
    expect(table).toContain('multiplierForCombo(answered)');
    expect(table).not.toContain('COMBO_MULTIPLIERS');
    expect(table).not.toContain('1.5, 2, 2.5, 3');
    for (const answered of [0, 1, 2, 3, 4, 5, 99]) {
      expect(multiplierForCombo(answered)).toBe(
        COMBO_MULTIPLIERS[Math.min(answered, COMBO_MULTIPLIERS.length - 1)]!,
      );
    }
  });

  it('mostra potencial durante a partida e confirma só no resultado', () => {
    expect(ARENA_COPY.comboIdle).toBe('Combo em disputa');
    expect(ARENA_COPY.comboPotential).toBe(
      'Multiplicador potencial — confirmado pelo servidor no fim',
    );
    expect(ARENA_COPY.comboLive).toBe('Escada em alta — valor potencial, confirmado no fim');
    expect(ARENA_COPY.comboFinal).toBe('Combo confirmado no resultado');

    expect(comboMeterLabel(0, multiplierForCombo(0))).toBe(ARENA_COPY.comboIdle);
    const live = comboMeterLabel(3, multiplierForCombo(3));
    expect(live).toContain(ARENA_COPY.comboPotential);
    expect(live).toContain(ARENA_COPY.comboLive);
    expect(live).toContain(`×${multiplierForCombo(3)}`);
    expect(live).not.toMatch(/acertou|errou/i);

    const final = comboMeterLabel(2, multiplierForCombo(2), true);
    expect(final).toContain(ARENA_COPY.comboFinal);
    expect(final).toContain(ARENA_COPY.bestCombo);
    expect(final).not.toContain(ARENA_COPY.comboPotential);
  });

  it('centraliza o texto do teto sem repetir literal no componente', () => {
    expect(ARENA_COPY.ceilingReached).toBe(ARENA_MESSAGES.noXpToday);
    const result = source('components/arena/CardGameResult.tsx');
    expect(result).toContain('{ARENA_COPY.ceilingReached}');
    expect(result).not.toContain('Teto de hoje atingido');
  });
});
