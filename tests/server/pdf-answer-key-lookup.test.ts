import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isUsableAnswerKey, lookupAnswerKey } from '../../src/server/pdf/answer-key-lookup.ts';

const generateMock = vi.hoisted(() => vi.fn());
const downloadMock = vi.hoisted(() => vi.fn());
const readKeyMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/server/ai/router.ts', () => ({
  generateWithFallback: generateMock,
}));

vi.mock('../../src/server/pdf/url-download.ts', () => ({
  downloadPdfFromUrl: downloadMock,
  PdfUrlError: class PdfUrlError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'PdfUrlError';
    }
  },
}));

vi.mock('../../src/server/pdf-extraction.ts', () => ({
  readAnswerKeyFromPdf: readKeyMock,
}));

const metadata = {
  title: 'Prova TRF-1',
  board: 'FGV',
  career: 'Tribunais',
  year: 2024,
};

function keyPayload(urls: string[]) {
  return {
    text: JSON.stringify({
      candidates: urls.map((url) => ({ url, confidence: 0.8, reason: 'teste' })),
    }),
  };
}

const downloaded = {
  buffer: Buffer.from('%PDF-1.4\n%%EOF'),
  finalUrl: 'https://banca.example.com/gabarito.pdf',
  contentType: 'application/pdf',
};

beforeEach(() => {
  generateMock.mockReset();
  downloadMock.mockReset();
  readKeyMock.mockReset();
});

describe('isUsableAnswerKey', () => {
  it('aceita chave contígua que cobre a numeração esperada', () => {
    const key = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E' };
    expect(isUsableAnswerKey(key, [1, 2, 3, 4, 5, 6])).toBe(true);
  });

  it('recusa chave com buraco na numeração', () => {
    const key = { 1: 'A', 2: 'B', 3: 'C', 5: 'E', 6: 'A' };
    expect(isUsableAnswerKey(key, [1, 2, 3, 5, 6])).toBe(false);
  });

  it('recusa chave curta demais', () => {
    expect(isUsableAnswerKey({ 1: 'A', 2: 'B' })).toBe(false);
  });

  it('recusa chave que cobre pouco da numeração esperada', () => {
    const key = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E' };
    const expected = Array.from({ length: 20 }, (_, index) => index + 1);
    expect(isUsableAnswerKey(key, expected)).toBe(false);
  });
});

describe('lookupAnswerKey', () => {
  it('devolve a primeira chave válida baixada', async () => {
    generateMock.mockResolvedValue(keyPayload(['https://banca.example.com/gabarito.pdf']));
    downloadMock.mockResolvedValue(downloaded);
    readKeyMock.mockResolvedValue({
      key: { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E' },
      annulled: [3],
      source: 'table',
      total: 5,
    });

    const result = await lookupAnswerKey({
      metadata,
      examTextSample: '1. Questão\n2. Questão',
      expectedNumbers: [1, 2, 3, 4, 5],
    });

    expect(result).not.toBeNull();
    expect(result?.key).toEqual({ 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E' });
    expect(result?.annulled).toEqual([3]);
    expect(result?.sourceUrl).toBe('https://banca.example.com/gabarito.pdf');
    expect(downloadMock).toHaveBeenCalledWith(
      'https://banca.example.com/gabarito.pdf',
      undefined,
      expect.objectContaining({ maxBytes: 15 * 1024 * 1024 }),
    );
  });

  it('descarta candidato com chave incompleta e tenta o próximo', async () => {
    generateMock.mockResolvedValue(
      keyPayload([
        'https://banca.example.com/parcial.pdf',
        'https://banca.example.com/completo.pdf',
      ]),
    );
    downloadMock
      .mockResolvedValueOnce({ ...downloaded, finalUrl: 'https://banca.example.com/parcial.pdf' })
      .mockResolvedValueOnce({ ...downloaded, finalUrl: 'https://banca.example.com/completo.pdf' });
    readKeyMock
      .mockResolvedValueOnce({
        key: { 1: 'A', 2: 'B', 3: 'C' },
        annulled: [],
        source: 'text',
        total: 3,
      })
      .mockResolvedValueOnce({
        key: { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E' },
        annulled: [],
        source: 'table',
        total: 5,
      });

    const result = await lookupAnswerKey({
      metadata,
      examTextSample: '1. Questão',
      expectedNumbers: [1, 2, 3, 4, 5],
    });

    expect(result?.sourceUrl).toBe('https://banca.example.com/completo.pdf');
  });

  it('devolve null quando não há candidatos', async () => {
    generateMock.mockResolvedValue(keyPayload([]));
    const result = await lookupAnswerKey({ metadata, examTextSample: '1. Questão' });
    expect(result).toBeNull();
    expect(downloadMock).not.toHaveBeenCalled();
  });

  it('devolve null quando a IA falha, sem interromper a extração', async () => {
    generateMock.mockRejectedValue(new Error('todos os provedores falharam'));
    const result = await lookupAnswerKey({ metadata, examTextSample: '1. Questão' });
    expect(result).toBeNull();
  });
});
