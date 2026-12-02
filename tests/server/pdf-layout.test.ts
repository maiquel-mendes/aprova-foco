import { describe, expect, it } from 'vitest';
import { buildPageLayout, detectGutter, type PdfTextItem } from '../../src/server/pdf/layout.ts';

/** Glifo sintético numa posição conhecida. */
function item(text: string, x: number, y: number, width = text.length * 5): PdfTextItem {
  return { text, x, y, width, height: 10 };
}

describe('groupIntoLines', () => {
  it('junta glifos da mesma faixa vertical e separa faixas diferentes', () => {
    const layout = buildPageLayout(
      [item('Primeira', 40, 700), item('linha', 90, 700), item('Segunda', 40, 680)],
      1,
      595,
      842,
    );

    expect(layout.lines.map((line) => line.text)).toEqual(['Primeira linha', 'Segunda']);
  });

  it('preserva a posição horizontal de cada palavra', () => {
    const layout = buildPageLayout([item('Item', 40, 700), item('1', 120, 700)], 1, 595, 842);
    const words = layout.lines[0]!.words;

    expect(words.map((word) => word.text)).toEqual(['Item', '1']);
    expect(words[0]!.x).toBe(40);
    expect(words[1]!.x).toBe(120);
  });
});

describe('detectGutter', () => {
  it('encontra a calha central de uma página de duas colunas', () => {
    const items = [
      ...Array.from({ length: 40 }, (_, index) => item('texto', 40, 700 - index * 14, 220)),
      ...Array.from({ length: 40 }, (_, index) => item('texto', 330, 700 - index * 14, 220)),
    ];

    // Vão entre o fim da coluna esquerda (260) e o início da direita (330).
    expect(detectGutter(items, 595)).toBeCloseTo(295, 0);
  });

  it('não inventa calha em página de coluna única', () => {
    const items = Array.from({ length: 40 }, (_, index) =>
      item('texto', 40, 700 - index * 14, 500),
    );

    expect(detectGutter(items, 595)).toBeUndefined();
  });

  it('ignora páginas com poucos itens', () => {
    expect(detectGutter([item('só', 40, 700), item('isto', 330, 700)], 595)).toBeUndefined();
  });
});

describe('buildPageLayout em duas colunas', () => {
  const rows = Array.from({ length: 40 }, (_, index) => index);

  it('não funde as duas colunas numa linha só', () => {
    const items = [
      ...rows.map((row) => item('esquerda', 40, 760 - row * 16, 200)),
      ...rows.map((row) => item('direita', 330, 760 - row * 16, 200)),
    ];
    const layout = buildPageLayout(items, 1, 595, 842);

    expect(layout.columns).toBe(2);
    // A linha da coluna esquerda não carrega texto da direita.
    for (const line of layout.lines) {
      expect(line.text.includes('esquerda') && line.text.includes('direita')).toBe(false);
    }
  });

  it('mantém a faixa vertical inteira em fullRows para leitura de tabela', () => {
    const items = [
      ...rows.map((row) => item('esquerda', 40, 760 - row * 16, 200)),
      ...rows.map((row) => item('direita', 330, 760 - row * 16, 200)),
    ];
    const layout = buildPageLayout(items, 1, 595, 842);
    const wide = layout.fullRows.filter((line) => line.text.includes('direita'));

    expect(wide.length).toBeGreaterThan(0);
  });

  it('escolhe a ordem que numera melhor', () => {
    // Coluna esquerda 1..6, direita 7..12: ler por coluna é o correto.
    // Cada linha tem três fragmentos, que é o que uma página real traz e o
    // que dá ao detector de calha massa suficiente para decidir.
    const items: PdfTextItem[] = [];
    for (let index = 0; index < 6; index += 1) {
      items.push(item(`${index + 1}.`, 40, 700 - index * 20, 12));
      items.push(item('enunciado', 58, 700 - index * 20, 60));
      items.push(item('curto', 124, 700 - index * 20, 30));
      items.push(item(`${index + 7}.`, 330, 700 - index * 20, 12));
      items.push(item('enunciado', 348, 700 - index * 20, 60));
      items.push(item('curto', 414, 700 - index * 20, 30));
    }
    const layout = buildPageLayout(items, 1, 595, 842);
    const numbers = layout.lines
      .map((line) => line.text.match(/^(\d+)\./)?.[1])
      .filter(Boolean)
      .map(Number);

    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});
