import { describe, expect, it } from 'vitest';
import { classifyExam, measureExamSignals } from '../../src/server/pdf/classify.ts';
import { buildPageLayout, type PdfTextItem } from '../../src/server/pdf/layout.ts';

/** Página sintética a partir de linhas de texto empilhadas. */
function pageFromLines(lines: string[], page = 1, columns = 1) {
  const items: PdfTextItem[] = [];
  lines.forEach((line, index) => {
    if (columns === 2) {
      items.push({ text: line, x: 40, y: 760 - index * 16, width: 200, height: 10 });
    } else {
      items.push({ text: line, x: 40, y: 760 - index * 16, width: 480, height: 10 });
    }
  });
  return buildPageLayout(items, page, 595, 842);
}

/** Questão de múltipla escolha completa. */
function choiceQuestion(number: number): string[] {
  return [
    `${number}. Sobre o tema em questão, assinale a alternativa correta.`,
    'a) Primeira alternativa apresentada ao candidato.',
    'b) Segunda alternativa apresentada ao candidato.',
    'c) Terceira alternativa apresentada ao candidato.',
    'd) Quarta alternativa apresentada ao candidato.',
    'e) Quinta alternativa apresentada ao candidato.',
  ];
}

describe('classifyExam — múltipla escolha', () => {
  it('reconhece caderno de prova com alternativas A–E', () => {
    const lines = [1, 2, 3, 4, 5, 6].flatMap(choiceQuestion);
    const result = classifyExam([pageFromLines(lines)]);

    expect(result.isExam).toBe(true);
    expect(result.format).toBe('multiple_choice');
    expect(result.signals.completeChoiceBlocks).toBeGreaterThanOrEqual(6);
  });

  it('rejeita artigo que só menciona letras em referências', () => {
    const lines = [
      'A. Smith, B. Jones, C. Taylor, D. Brown, E. Wilson. On some results.',
      ...Array.from({ length: 60 }, (_, index) => `Discussão sobre o método número ${index}.`),
    ];
    const result = classifyExam([pageFromLines(lines)]);

    expect(result.isExam).toBe(false);
  });

  it('rejeita página sem camada de texto', () => {
    const result = classifyExam([pageFromLines([])]);

    expect(result.isExam).toBe(false);
    expect(result.reason).toContain('escaneada');
  });
});

describe('classifyExam — Certo/Errado (Cebraspe)', () => {
  it('reconhece prova de julgamento sem alternativas A–E', () => {
    const lines: string[] = [];
    for (let number = 1; number <= 50; number += 1) {
      if (number % 5 === 1) lines.push('Julgue os itens seguintes a respeito do assunto.');
      lines.push(`${number} Afirmação técnica que o candidato precisa julgar.`);
    }
    const result = classifyExam([pageFromLines(lines)]);

    expect(result.isExam).toBe(true);
    expect(result.format).toBe('true_false');
    expect(result.signals.commandHits).toBeGreaterThanOrEqual(8);
  });

  it('rejeita texto com "julgue" isolado e numeração curta', () => {
    const lines = [
      'O tribunal julgue conforme o rito ordinário.',
      ...Array.from({ length: 40 }, (_, index) => `Parágrafo ${index} de prosa acadêmica.`),
    ];
    const result = classifyExam([pageFromLines(lines)]);

    expect(result.isExam).toBe(false);
    expect(result.format).toBe('unknown');
  });
});

describe('measureExamSignals', () => {
  it('não conta ano como número de questão', () => {
    const signals = measureExamSignals([
      pageFromLines(['2024. Relatório anual da instituição.', '1. Primeira questão.']),
    ]);

    expect(signals.questionMarkers).toBe(1);
  });
});
