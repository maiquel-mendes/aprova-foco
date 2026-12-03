import { describe, expect, it } from 'vitest';
import { parseAnswerKeyFromPages, parseTextAnswerKey } from '../../src/server/pdf/answer-key.ts';
import {
  buildPageLayout,
  type PdfPageLayout,
  type PdfTextItem,
} from '../../src/server/pdf/layout.ts';

/**
 * Monta a tabela de gabarito como ela existe num PDF de banca: a linha de
 * rótulos (`Questão 1 2 3 …`) e a de respostas (`Gabarito A B C …`) na mesma
 * faixa vertical, com cada célula na sua coluna.
 */
function answerKeyPage(rows: { numbers: number[]; answers: string[] }[]): PdfPageLayout {
  const items: PdfTextItem[] = [];
  let y = 700;

  for (const row of rows) {
    items.push({ text: 'Questão', x: 40, y, width: 40, height: 10 });
    row.numbers.forEach((number, index) => {
      const text = String(number);
      items.push({ text, x: 90 + index * 25, y, width: text.length * 5, height: 10 });
    });
    items.push({ text: 'Gabarito', x: 40, y: y - 20, width: 45, height: 10 });
    row.answers.forEach((answer, index) => {
      items.push({ text: answer, x: 90 + index * 25, y: y - 20, width: 5, height: 10 });
    });
    y -= 60;
  }

  return buildPageLayout(items, 1, 595, 842);
}

describe('parseAnswerKeyFromPages (gabarito de banca)', () => {
  it('lê a tabela por alinhamento de coluna, sem deslocar as respostas', () => {
    const page = answerKeyPage([
      {
        numbers: [1, 2, 3, 4, 5],
        answers: ['A', 'A', 'D', 'C', 'B'],
      },
      {
        numbers: [6, 7, 8, 9, 10],
        answers: ['B', 'X', 'E', 'C', 'A'],
      },
    ]);
    const parsed = parseAnswerKeyFromPages([page]);

    expect(parsed.source).toBe('table');
    expect(parsed.key).toEqual({
      1: 'A',
      2: 'A',
      3: 'D',
      4: 'C',
      5: 'B',
      6: 'B',
      7: 'X',
      8: 'E',
      9: 'C',
      10: 'A',
    });
  });

  it('marca a questão anulada em vez de inventar resposta', () => {
    const page = answerKeyPage([{ numbers: [1, 2, 3, 4], answers: ['C', 'X', 'E', 'A'] }]);
    const parsed = parseAnswerKeyFromPages([page]);

    expect(parsed.annulled).toEqual([2]);
    expect(parsed.key[2]).toBe('X');
  });

  it('cobre a faixa inteira quando há várias tabelas na página', () => {
    const page = answerKeyPage([
      { numbers: [1, 2, 3, 4], answers: ['A', 'B', 'C', 'D'] },
      { numbers: [5, 6, 7, 8], answers: ['E', 'A', 'B', 'C'] },
      { numbers: [9, 10, 11, 12], answers: ['D', 'E', 'A', 'B'] },
    ]);
    const parsed = parseAnswerKeyFromPages([page]);

    expect(Object.keys(parsed.key)).toHaveLength(12);
    expect(parsed.key[12]).toBe('B');
  });

  it('recusa tabela com buraco na numeração em vez de deslocar respostas', () => {
    // Numeração 1..4 seguida de 9..12: a faixa não é contígua, então o
    // deslocamento é suspeito. Nada deve ser aplicado a partir da lacuna.
    const page = answerKeyPage([
      { numbers: [1, 2, 3, 4], answers: ['A', 'B', 'C', 'D'] },
      { numbers: [9, 10, 11, 12], answers: ['E', 'A', 'B', 'C'] },
    ]);
    const parsed = parseAnswerKeyFromPages([page]);

    // Se algo foi lido, precisa ser a associação correta — nunca 9 recebendo
    // a quinta letra por deslocamento.
    expect(parsed.key[9]).toBeUndefined();
    expect(parsed.key[5]).toBeUndefined();
  });

  it('cai para o formato textual quando não há tabela', () => {
    const page = buildPageLayout(
      [{ text: '1-C 2-E 3-B 4-A 5-D', x: 40, y: 700, width: 200, height: 10 }],
      1,
      595,
      842,
    );
    const parsed = parseAnswerKeyFromPages([page]);

    expect(parsed.source).toBe('text');
    expect(parsed.key).toEqual({ 1: 'C', 2: 'E', 3: 'B', 4: 'A', 5: 'D' });
  });
});

describe('parseTextAnswerKey', () => {
  it('aceita separadores variados sem confundir ano com questão', () => {
    const parsed = parseTextAnswerKey('Edital 2024\n1-C 02) E\n3. C\n4: E\n5 A');

    expect(parsed.key).toEqual({ 1: 'C', 2: 'E', 3: 'C', 4: 'E', 5: 'A' });
  });

  it('reconhece X como anulada', () => {
    const parsed = parseTextAnswerKey('7-X 8-B');

    expect(parsed.annulled).toEqual([7]);
  });

  it('não confunde palavra começando por letra de alternativa com gabarito', () => {
    const parsed = parseTextAnswerKey('1 - A resposta correta é a letra C.');

    expect(parsed.key[1]).toBe('A');
    expect(parsed.key[2]).toBeUndefined();
  });
});
