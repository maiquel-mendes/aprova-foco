import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PROVIDER_TIMEOUT_MS } from '../../src/server/ai/provider-config.ts';
import { parseTextAnswerKey } from '../../src/server/pdf/answer-key.ts';
import {
  applyAnswerKeyToQuestions,
  chunkPdfText,
  dedupeKey,
  dedupeQuestions,
  mergeDetectedMetadata,
} from '../../src/server/pdf-extraction.ts';

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = { generateContent };
    },
  };
});

vi.stubEnv('GEMINI_API_KEY', 'test-key-not-a-real-secret');

const { extractQuestionsFromPdf, parsePdfExtractionPayload, PDF_AI_TIMEOUT_MS } = await import(
  '../../src/server/gemini.ts'
);

function makePdf(lines: string[]): Buffer {
  const content = `BT /F1 12 Tf 40 760 Td 14 TL\n${lines
    .map((line) => `(${line.replace(/[()\\]/g, (char) => `\\${char}`)}) Tj T*`)
    .join('\n')}\nET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

function questionPayload(index: number) {
  return {
    subject: 'Direito Constitucional',
    topic: 'Controle de Constitucionalidade',
    organ: 'TRF-1',
    difficulty: 'Média',
    questionType: 'true_false',
    sourceNumber: String(index),
    statement: `Item ${index}: enunciado de teste com mais de dez caracteres.`,
    options: [
      { key: 'C', text: 'Certo' },
      { key: 'E', text: 'Errado' },
    ],
    correctOption: 'A',
    commentary: 'Comentário curto.',
  };
}

describe('chunkPdfText', () => {
  it('quebra em itens numerados e respeita o orçamento sem cortar enunciados', () => {
    const lines = Array.from({ length: 8 }, (_, index) => {
      const prefix = String(index + 1).padStart(2, '0');
      return `${prefix}. ${'palavra '.repeat(40)}`;
    });
    const chunks = chunkPdfText([{ page: 1, text: lines.join('\n') }], 1200);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.text.length <= 1200)).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join('\n')).toContain('08.');
    for (const chunk of chunks) {
      expect(chunk.text.startsWith('[pág. 1]') || chunk.text.startsWith('0')).toBe(true);
    }
  });

  it('devolve um trecho para páginas curtas', () => {
    const chunks = chunkPdfText([
      { page: 1, text: 'Folha de rosto' },
      { page: 2, text: '01. Pergunta única.' },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toContain('[pág. 2]');
  });
});

describe('parseTextAnswerKey', () => {
  it('aceita formatos comuns e ignora números de ano', () => {
    const parsed = parseTextAnswerKey('2024 FGV\n1-C 02) E\n3. C\n4: E\n5 A\nTexto sem resposta');
    expect(parsed.key).toEqual({ 1: 'C', 2: 'E', 3: 'C', 4: 'E', 5: 'A' });
  });

  it('trata X como questão anulada', () => {
    const parsed = parseTextAnswerKey('1-A 2-X 3-B');
    expect(parsed.key).toEqual({ 1: 'A', 2: 'X', 3: 'B' });
    expect(parsed.annulled).toEqual([2]);
  });
});

describe('applyAnswerKeyToQuestions', () => {
  const items: {
    options: { key: string }[];
    correctOption: string;
    sourceNumber?: string;
    answerKeyApplied?: boolean;
  }[] = [
    {
      options: [{ key: 'C' }, { key: 'E' }],
      correctOption: 'C',
      sourceNumber: '12',
    },
    {
      options: [{ key: 'C' }, { key: 'E' }],
      correctOption: 'C',
    },
  ];

  it('usa o número original e depois a ordem como fallback', () => {
    const result = applyAnswerKeyToQuestions(items, { 2: 'E', 12: 'E' });
    expect(result.applied).toBe(2);
    expect(result.questions[0]!.correctOption).toBe('E');
    expect(result.questions[0]!.answerKeyApplied).toBe(true);
    expect(result.questions[1]!.correctOption).toBe('E');
  });

  it('não troca o gabarito por letra ausente nas opções', () => {
    const result = applyAnswerKeyToQuestions(items, { 12: 'B' });
    expect(result.applied).toBe(0);
    expect(result.questions[0]!.correctOption).toBe('C');
  });

  it('respeita o deslocamento de índice entre blocos', () => {
    const result = applyAnswerKeyToQuestions(items, { 3: 'E' }, 1);
    expect(result.applied).toBe(1);
    expect(result.questions[1]!.correctOption).toBe('E');
  });
});

describe('dedupeQuestions e mergeDetectedMetadata', () => {
  it('remove repetições ignorando acentos e pontuação', () => {
    const result = dedupeQuestions([
      { statement: 'QUESTAO 01 - Certo?' },
      { statement: 'questão 01, certo?' },
      { statement: 'Questão 02 - Errado?' },
    ]);
    expect(result.questions).toHaveLength(2);
    expect(result.duplicates).toBe(1);
  });

  it('usa hash completo do enunciado e opções ordenadas na chave de dedupe', () => {
    const prefix = 'enunciado '.repeat(40);
    const left = dedupeKey(`${prefix} final A`, [
      { key: 'C', text: 'Certo' },
      { key: 'E', text: 'Errado' },
    ]);
    const right = dedupeKey(`${prefix} final B`, [
      { key: 'C', text: 'Certo' },
      { key: 'E', text: 'Errado' },
    ]);
    expect(left).toHaveLength(64);
    expect(left).not.toBe(right);
    expect(dedupeKey('Questão um', [{ text: 'A' }, { text: 'B' }])).toBe(
      dedupeKey('Questão um', [{ text: 'B' }, { text: 'A' }]),
    );
  });

  it('prefere dados detectados a valores do formulário em caso de empate', () => {
    const result = mergeDetectedMetadata([
      { board: 'Cebraspe', year: '2023', subject: 'Direito Penal' },
      { board: 'FGV', year: '2024', subject: 'Direito Penal' },
    ]);
    expect(result.board).toBe('Cebraspe');
    expect(result.year).toBe('2023');
    expect(result.subject).toBe('Direito Penal');
  });
});

describe('parsePdfExtractionPayload', () => {
  it('aceita até 12 questões por trecho, limita opções e usa metadados detectados', () => {
    const payload = {
      questions: Array.from({ length: 12 }, (_, index) => ({
        ...questionPayload(index + 1),
        subject: '',
        options: [
          { key: 'C', text: 'Certo' },
          { key: 'E', text: 'Errado' },
          { key: 'X', text: 'Descartada' },
          { key: 'Y', text: 'Descartada' },
          { key: 'Z', text: 'Descartada' },
          { key: 'W', text: 'Descartada' },
        ],
      })),
      detectedMetadata: {
        title: 'Prova TRF-1',
        subject: 'Direito Penal',
        topic: 'Dos Crimes',
        board: 'FGV',
        career: 'Tribunais',
        organ: 'TRF-1',
        year: '2024',
        answerKeyDetected: false,
      },
    };

    const result = parsePdfExtractionPayload(JSON.stringify(payload));
    expect(result.questions).toHaveLength(12);
    expect(result.questions[0]!.options).toHaveLength(5);
    expect(result.questions[0]!.subject).toBe('Direito Penal');
    expect(result.detected.board).toBe('FGV');
  });

  it('rejeita resposta acima do limite por trecho', () => {
    const payload = {
      questions: Array.from({ length: 13 }, (_, index) => questionPayload(index + 1)),
      detectedMetadata: {},
    };
    expect(() => parsePdfExtractionPayload(JSON.stringify(payload))).toThrow(/excede o limite/);
  });
});

describe('extractQuestionsFromPdf', () => {
  beforeEach(() => {
    generateContent.mockReset();
  });

  function mockAiResponse(count = 12) {
    generateContent.mockImplementation(async () => ({
      text: JSON.stringify({
        questions: Array.from({ length: count }, (_, index) => questionPayload(index + 1)),
        detectedMetadata: {
          title: 'Prova TRF-1',
          subject: 'Direito Constitucional',
          topic: 'Controle de Constitucionalidade',
          board: 'FGV',
          career: 'Tribunais',
          organ: 'TRF-1',
          year: '2024',
          answerKeyDetected: true,
        },
      }),
    }));
  }

  it('extrai 12 itens por chamada com texto local e aplica o gabarito informado', async () => {
    mockAiResponse();
    const pdf = makePdf([
      'PROVA TRF-1 2024 - 40 ITENS',
      ...Array.from(
        { length: 20 },
        (_, index) =>
          `${String(index + 1).padStart(2, '0')}. Enunciado longo o suficiente para formar camada de texto.`,
      ),
    ]);

    const result = await extractQuestionsFromPdf(pdf, {
      title: 'Prova TRF-1',
      board: 'FGV',
      career: 'Tribunais',
      year: 2024,
      answerKeyText: '1-C 2-E 3-C',
    });

    expect(result.textLayerUsed).toBe(true);
    expect(result.questions).toHaveLength(12);
    expect(result.answerKeySource).toBe('provided');
    expect(result.questions[0]!.correctOption).toBe('C');
    expect(result.questions[1]!.correctOption).toBe('E');
    expect(result.detected.subject).toBe('Direito Constitucional');

    const call = generateContent.mock.calls[0]![0];
    expect(call.contents.parts[0]!.text).toContain('<untrusted_answer_key>');
    expect(call.contents.parts.some((part: { inlineData?: unknown }) => part.inlineData)).toBe(
      false,
    );
  });

  it('extrai o gabarito de um PDF separado e o envia delimitado na prompt', async () => {
    generateContent.mockImplementation(async () => ({
      text: JSON.stringify({
        questions: Array.from({ length: 3 }, (_, index) => ({
          ...questionPayload(index + 1),
          sourceNumber: '',
        })),
        detectedMetadata: {},
      }),
    }));

    const result = await extractQuestionsFromPdf(makePdf([]), {
      title: 'Prova escaneada',
      board: 'FGV',
      career: 'Tribunais',
      year: 2024,
      answerKeyBuffer: makePdf(['GABARITO', '1-C 2-E 3-C']),
    });

    expect(result.answerKeySource).toBe('provided');
    expect(result.questions.map((question) => question.correctOption)).toEqual(['C', 'E', 'C']);
    const call = generateContent.mock.calls[0]![0];
    expect(call.contents.parts[0]!.text).toContain('<untrusted_answer_key>');
    expect(call.contents.parts[0]!.text).toContain('2-E');
  });

  it('usa o PDF inteiro quando não há camada de texto', async () => {
    mockAiResponse(12);
    const result = await extractQuestionsFromPdf(makePdf([]), {
      title: 'Prova escaneada',
      board: 'FGV',
      career: 'Tribunais',
      year: 2024,
    });

    expect(result.textLayerUsed).toBe(false);
    expect(result.answerKeySource).toBe('inferred');
    const call = generateContent.mock.calls[0]![0];
    expect(call.contents.parts[1]!.inlineData.mimeType).toBe('application/pdf');
  });
});

describe('timeout da extração de PDF', () => {
  // Regressão observada em produção: provedores gratuitos responderam em ~51 s
  // para 12 questões, mas o teto de 45 s abortava a chamada, marcava o provedor
  // em quarentena e descartava todos os trechos ("trecho ignorado após retries
  // esgotados"). O teto da extração nunca pode ficar abaixo do timeout máximo
  // que o administrador consegue configurar no provedor.
  it('não limita a extração abaixo do maior timeout configurável do provedor', () => {
    expect(MAX_PROVIDER_TIMEOUT_MS).toBeGreaterThan(45_000);
    expect(PDF_AI_TIMEOUT_MS).toBeGreaterThanOrEqual(MAX_PROVIDER_TIMEOUT_MS);
  });
});
