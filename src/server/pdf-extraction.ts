import { PDFParse } from 'pdf-parse';
import type { DetectedPdfMetadata } from '../types';
import { type ParsedAnswerKey, parseAnswerKeyFromPages } from './pdf/answer-key.ts';
import { readPdfLayouts } from './pdf/reader.ts';
import { canonicalQuestionKey } from './questions/curation.ts';

export interface PdfPageText {
  page: number;
  text: string;
}

export interface PdfTextChunk {
  label: string;
  text: string;
}

export interface AnswerKeyTarget {
  options: { key: string }[];
  correctOption: string;
  sourceNumber?: string;
  answerKeyApplied?: boolean;
  /** Resposta inferida antes de o gabarito prevalecer (divergência). */
  aiSuggestion?: string;
}

const QUESTION_START = /(?:^|\n)\s*(?:\d{1,3}\s*[.)-]|quest(?:ã|a)o\s*\d{1,3}\b)/gi;
const MAX_KEY_QUESTION = 500;

/** Extrai o texto de cada página. PDFs sem camada de texto retornam lista vazia. */
export async function extractPdfText(buffer: Buffer): Promise<PdfPageText[]> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText({ pageJoiner: '' });
    return result.pages
      .map((page) => ({ page: page.num, text: (page.text || '').trim() }))
      .filter((page) => page.text.length > 0);
  } finally {
    await parser.destroy();
  }
}

/** Corta cada página no início dos itens numerados para não quebrar enunciados no meio. */
export function splitPagesIntoSegments(pages: PdfPageText[]): PdfPageText[] {
  const segments: PdfPageText[] = [];
  for (const page of pages) {
    const text = page.text.replace(/\r\n/g, '\n');
    const starts = [...text.matchAll(QUESTION_START)].map((match) => {
      const matched = match[0];
      const index = match.index ?? 0;
      return matched.startsWith('\n') ? index + 1 : index;
    });

    if (starts.length < 2) {
      if (text.trim()) segments.push({ page: page.page, text: text.trim() });
      continue;
    }

    for (let i = 0; i < starts.length; i += 1) {
      const end = i + 1 < starts.length ? starts[i + 1] : text.length;
      const part = text.slice(starts[i], end).trim();
      if (part) segments.push({ page: page.page, text: part });
    }
  }
  return segments;
}

/** Agrupa segmentos em trechos dentro do orçamento de caracteres. */
export function chunkPdfText(pages: PdfPageText[], maxChars = 24000): PdfTextChunk[] {
  const chunks: PdfTextChunk[] = [];
  let current = '';

  const commit = () => {
    if (current.trim()) chunks.push({ label: `Trecho ${chunks.length + 1}`, text: current.trim() });
    current = '';
  };

  for (const segment of splitPagesIntoSegments(pages)) {
    const piece = `[pág. ${segment.page}] ${segment.text}`;

    if (piece.length > maxChars) {
      commit();
      for (let start = 0; start < piece.length; start += maxChars) {
        chunks.push({
          label: `Trecho ${chunks.length + 1}`,
          text: piece.slice(start, start + maxChars),
        });
      }
      continue;
    }

    if (current && current.length + piece.length + 2 > maxChars) commit();
    current = current ? `${current}\n${piece}` : piece;
  }

  commit();
  return chunks;
}

/**
 * Lê sequências como "1-C", "02) E" ou "3 C" sem exigir um formato único.
 *
 * Só é usada quando o gabarito chega como texto digitado, ou quando o arquivo
 * não tem camada geométrica legível. Gabarito em PDF de banca passa por
 * `readAnswerKeyFromPdf`, que preserva o alinhamento das colunas da tabela —
 * ler a mesma tabela como texto corrido desloca as respostas em silêncio.
 */
export function parseAnswerKey(rawText: string): Record<number, string> {
  const key: Record<number, string> = {};
  const source = (rawText || '').slice(0, 20000);
  const pattern = /(?:^|[^\d])(\d{1,3})\s*[-.:)]?\s*([A-Ea-e])\b/g;

  for (const match of source.matchAll(pattern)) {
    const number = Number(match[1]);
    const letter = match[2]?.toUpperCase();
    if (number >= 1 && number <= MAX_KEY_QUESTION && letter) key[number] = letter;
  }

  return key;
}

export interface ReadAnswerKeyResult extends ParsedAnswerKey {
  /** Maior número de questão presente no gabarito. */
  total: number;
}

/**
 * Lê o gabarito de um PDF aproveitando as coordenadas das células.
 *
 * Prefere a tabela geométrica; cai para o texto achatado do próprio arquivo
 * quando não há camada legível; e por último aceita o texto digitado, que
 * vence as demais fontes por ser declaração explícita do usuário.
 */
export async function readAnswerKeyFromPdf(
  buffer: Buffer,
  fallbackText = '',
): Promise<ReadAnswerKeyResult> {
  let parsed: ParsedAnswerKey | undefined;
  try {
    const layouts = await readPdfLayouts(buffer);
    if (layouts.length > 0) parsed = parseAnswerKeyFromPages(layouts);
  } catch (error) {
    console.error('pdf: gabarito não pôde ser lido por geometria:', error);
  }

  if (!parsed || Object.keys(parsed.key).length === 0) {
    const pages = await extractPdfText(buffer).catch(() => [] as PdfPageText[]);
    parsed = parseAnswerKeyFromPages([
      {
        page: 1,
        width: 0,
        height: 0,
        columns: 1,
        lines: [],
        fullRows: pages
          .flatMap((page) => page.text.split('\n'))
          .map((text) => ({
            text,
            x: 0,
            y: 0,
            end: 0,
            column: 0,
            words: text
              .split(/\s+/)
              .filter(Boolean)
              .map((word) => ({ text: word, x: 0, end: 0 })),
          })),
        text: pages.map((page) => page.text).join('\n'),
      },
    ]);
  }

  const fromUser = parseAnswerKey(fallbackText);
  const key = { ...parsed.key, ...fromUser };
  const annulled = new Set<number>(parsed.annulled);
  for (const [number, letter] of Object.entries(fromUser)) {
    if (letter === 'X') annulled.add(Number(number));
  }

  const numbers = Object.keys(key).map(Number);
  return {
    key,
    annulled: [...annulled].sort((left, right) => left - right),
    source: parsed.source,
    total: numbers.length > 0 ? Math.max(...numbers) : 0,
  };
}

/**
 * Chave completa de dedupe: hash canônico do enunciado inteiro + opções
 * ordenadas. Antes usávamos os primeiros 300 caracteres, que colidiam
 * questões diferentes do mesmo trecho.
 */
export function dedupeKey(
  statement: string,
  options?: { text?: unknown; key?: unknown }[],
): string {
  return canonicalQuestionKey(statement, options ?? []);
}

export function dedupeQuestions<
  T extends { statement: string; options?: { text?: unknown; key?: unknown }[] },
>(items: T[]): { questions: T[]; duplicates: number } {
  const seen = new Set<string>();
  const questions: T[] = [];
  let duplicates = 0;

  for (const item of items) {
    const key = dedupeKey(item.statement, item.options);
    if (!item.statement.trim() || seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    questions.push(item);
  }

  return { questions, duplicates };
}

/**
 * Aplica o gabarito por número original do item (ou pela ordem global, se
 * ausente).
 *
 * Questão anulada (`X`) não recebe resposta: aplicar uma letra nela gravaria
 * gabarito para uma questão que não vale ponto e esconderia a anulação do
 * revisor. Ela é contada em separado para a prévia poder avisar.
 */
export function applyAnswerKeyToQuestions<T extends AnswerKeyTarget>(
  items: T[],
  key: Record<number, string>,
  indexOffset = 0,
  annulled: readonly number[] = [],
): { questions: T[]; applied: number; annulled: number } {
  const annulledSet = new Set(annulled);
  let applied = 0;
  let annulledCount = 0;

  const questions = items.map((item, index) => {
    const rawNumber = item.sourceNumber?.trim() ?? '';
    const number = /^\d{1,3}$/.test(rawNumber) ? Number(rawNumber) : index + 1 + indexOffset;
    const letter = key[number];

    if (annulledSet.has(number) || letter === 'X') {
      annulledCount += 1;
      return item;
    }
    if (!letter || !item.options.some((option) => option.key === letter)) return item;

    applied += 1;
    const aiSuggestion =
      item.correctOption.trim().toUpperCase() === letter ? item.aiSuggestion : item.correctOption;
    return { ...item, correctOption: letter, answerKeyApplied: true, aiSuggestion };
  });

  return { questions, applied, annulled: annulledCount };
}

/** Prefere os valores detectados no documento; valores do formulário entram como fallback. */
export function mergeDetectedMetadata(
  sources: Partial<DetectedPdfMetadata>[],
): DetectedPdfMetadata {
  const fields = ['title', 'subject', 'topic', 'board', 'career', 'organ', 'year'] as const;
  const result: DetectedPdfMetadata = {
    title: '',
    subject: '',
    topic: '',
    board: '',
    career: '',
    organ: '',
    year: '',
    answerKeyDetected: sources.some((source) => source.answerKeyDetected === true),
  };

  for (const field of fields) {
    const counts = new Map<string, { count: number; order: number }>();
    sources.forEach((source, order) => {
      const value = (source[field] || '').trim().slice(0, 120);
      if (!value) return;
      const current = counts.get(value) ?? { count: 0, order };
      counts.set(value, { count: current.count + 1, order: Math.min(current.order, order) });
    });

    const winner = [...counts.entries()].sort(
      ([valueA, a], [valueB, b]) =>
        b.count - a.count || a.order - b.order || valueA.localeCompare(valueB),
    )[0];
    if (winner) result[field] = winner[0];
  }

  return result;
}
