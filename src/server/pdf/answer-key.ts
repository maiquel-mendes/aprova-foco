/**
 * Leitura de gabaritos oficiais por geometria.
 *
 * Os gabaritos de banca são tabelas: uma linha de rótulos (`Item`/`Questão`)
 * com os números e, logo abaixo, uma linha `Gabarito` com as letras na mesma
 * posição horizontal. Ler esse conteúdo como texto corrido perde o
 * alinhamento e desloca as respostas — foi exatamente o defeito que gravava
 * gabarito errado em silêncio.
 *
 * O pareamento é feito pela posição horizontal de cada célula, não pela ordem
 * em que aparecem no texto: assim "100" dividido em três glifos e o rodapé de
 * células vazias deixam de deslocar a tabela.
 */

import type { PdfLine, PdfPageLayout, PdfWord } from './layout.ts';

/** Letras aceitas como resposta, incluindo `X` de questão anulada. */
const ANSWER_CELL = /^([A-E]|X)$/i;
/** Rótulo que indica a linha de gabarito. */
const KEY_LABEL = /^(gabarito|resposta|respostas|gabaritos)$/i;
/** Rótulo que indica a linha de numeração. */
const NUMBER_LABEL = /^(item|itens|quest[ãa]o|quest[õo]es|n[º°o]\.?)$/i;

export interface ParsedAnswerKey {
  /** Respostas por número de questão. `X` marca questão anulada. */
  key: Record<number, string>;
  /** Números de questão anulados, em ordem crescente. */
  annulled: number[];
  /** Maior número declarado, quando a tabela permite inferir. */
  maxNumber?: number;
  /** Estratégia que produziu o resultado. */
  source: 'table' | 'text';
}

/** Tolerância horizontal, em pontos, para casar número e resposta na coluna. */
const COLUMN_TOLERANCE = 6;

/**
 * Funde glifos partidos de um mesmo número. O `pdfjs-dist` às vezes entrega
 * "1", "0", "0" como palavras separadas, com vão mínimo entre elas.
 */
function mergeDigitWords(words: PdfWord[]): PdfWord[] {
  const merged: PdfWord[] = [];
  for (const word of words) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      /^\d+$/.test(previous.text) &&
      /^\d$/.test(word.text) &&
      word.x - previous.end < 2
    ) {
      previous.text += word.text;
      previous.end = word.end;
      continue;
    }
    merged.push({ ...word });
  }
  return merged;
}

interface TableRow {
  numbers: { value: number; x: number; end: number }[];
  answers: { value: string; x: number; end: number }[];
}

/**
 * Reconhece um par de linhas `Item …` / `Gabarito …` e extrai as células com
 * posição. Devolve `undefined` quando o par não é uma tabela válida.
 */
function readPair(numberLine: PdfLine, answerLine: PdfLine): TableRow | undefined {
  const numberWords = mergeDigitWords(numberLine.words);
  const answerWords = mergeDigitWords(answerLine.words);

  if (!KEY_LABEL.test(answerWords[0]?.text ?? '')) return undefined;
  if (!NUMBER_LABEL.test(numberWords[0]?.text ?? '')) return undefined;

  // Só a primeira célula é rótulo; remover o resto descartaria dados legítimos.
  const numberCells = numberWords.slice(1).filter((word) => /^\d{1,3}$/.test(word.text));
  const answerCells = answerWords.slice(1).filter((word) => ANSWER_CELL.test(word.text));

  if (numberCells.length < 3 || answerCells.length < 3) return undefined;

  // `width` ausente no `pdfjs-dist` vira `0` em `reader.ts`, o que colapsa
  // todos os centros no mesmo ponto e faria cada número casar com a primeira
  // resposta. Sem largura não há geometria: recusar é melhor que gravar "A"
  // na tabela inteira.
  if (numberCells.some((cell) => cell.end <= cell.x)) return undefined;
  if (answerCells.some((cell) => cell.end <= cell.x)) return undefined;
  const distinctCenters = new Set(
    numberCells.map((cell) => Math.round(((cell.x + cell.end) / 2) * 10)),
  );
  if (distinctCenters.size !== numberCells.length) return undefined;

  // Pareamento por posição horizontal, não por índice: a linha de respostas
  // não traz célula para as colunas vazias de fim de tabela (que vêm como "0"
  // na linha de números), então casar por ordem deslocaria tudo.
  const paired: { value: number; x: number; end: number; answer: string }[] = [];
  for (const number of numberCells) {
    if (number.text === '0') continue;
    const center = (number.x + number.end) / 2;
    let best: { word: PdfWord; distance: number } | undefined;
    for (const answer of answerCells) {
      const distance = Math.abs((answer.x + answer.end) / 2 - center);
      if (!best || distance < best.distance) best = { word: answer, distance };
    }
    if (!best || best.distance > COLUMN_TOLERANCE * 2) {
      // Célula sem par é sinal de tabela mal alinhada: melhor recusar o par
      // inteiro do que aplicar respostas deslocadas.
      if (Number(number.text) >= 1) return undefined;
      continue;
    }
    paired.push({
      value: Number(number.text),
      x: number.x,
      end: number.end,
      answer: best.word.text.toUpperCase(),
    });
  }

  if (paired.length < 3) return undefined;

  const values = paired.map((cell) => cell.value);
  if (!values.every((value) => Number.isInteger(value) && value >= 1 && value <= 999)) {
    return undefined;
  }
  for (let index = 1; index < values.length; index += 1) {
    if ((values[index] as number) <= (values[index - 1] as number)) return undefined;
  }

  return {
    numbers: paired.map((cell) => ({ value: cell.value, x: cell.x, end: cell.end })),
    answers: paired.map((cell) => ({ value: cell.answer, x: cell.x, end: cell.end })),
  };
}

function parseTable(lines: PdfLine[]): ParsedAnswerKey | undefined {
  const key: Record<number, string> = {};
  const annulled = new Set<number>();
  const declared = new Set<number>();
  let maxNumber: number | undefined;
  let pairs = 0;
  let misaligned = false;

  // A faixa declarada é lida de **todas** as linhas de número, inclusive as
  // que depois falham no pareamento. A checagem antiga media a cobertura só
  // sobre as chaves já gravadas: uma faixa desalinhada desaparecia em silêncio
  // e o restante era aplicado como se o gabarito estivesse completo.
  for (const line of lines) {
    const words = mergeDigitWords(line.words);
    if (!NUMBER_LABEL.test(words[0]?.text ?? '')) continue;
    for (const word of words.slice(1)) {
      if (!/^\d{1,3}$/.test(word.text)) continue;
      const value = Number(word.text);
      if (Number.isInteger(value) && value >= 1 && value <= 999) declared.add(value);
    }
  }

  for (let index = 0; index < lines.length - 1; index += 1) {
    const current = lines[index];
    const next = lines[index + 1];
    if (!current || !next) continue;
    const row = readPair(current, next);
    if (!row) continue;

    // Se as colunas não batem, o par é suspeito: não aplica nada dele.
    const centers = row.numbers.map((cell) => (cell.x + cell.end) / 2);
    const answerCenters = row.answers.map((cell) => (cell.x + cell.end) / 2);
    const drift = centers.reduce(
      (worst, center, offset) =>
        Math.max(worst, Math.abs(center - (answerCenters[offset] ?? center))),
      0,
    );
    if (drift > COLUMN_TOLERANCE * 2) {
      misaligned = true;
      continue;
    }

    row.numbers.forEach((cell, offset) => {
      const answer = row.answers[offset]?.value;
      if (!answer) return;
      key[cell.value] = answer;
      if (answer === 'X') annulled.add(cell.value);
    });
    pairs += 1;
    maxNumber = Math.max(maxNumber ?? 0, ...row.numbers.map((cell) => cell.value));
  }

  if (pairs === 0 || misaligned) return undefined;

  // Uma tabela truncada é pior que nenhuma: aplicaria resposta parcial em
  // silêncio. A faixa vai do menor ao maior número **declarado**, e cada item
  // dessa faixa precisa estar na chave. Qualquer buraco invalida o resultado
  // inteiro, em vez de devolver `source: 'table'` para um gabarito incompleto.
  const declaredNumbers = [...declared].sort((left, right) => left - right);
  const declaredFirst = declaredNumbers[0];
  const declaredLast = declaredNumbers[declaredNumbers.length - 1];
  if (declaredFirst === undefined || declaredLast === undefined) return undefined;
  for (let number = declaredFirst; number <= declaredLast; number += 1) {
    if (!key[number]) return undefined;
  }
  const numbers = Object.keys(key).map(Number);
  if (numbers.length !== declaredLast - declaredFirst + 1) return undefined;

  return {
    key,
    annulled: [...annulled].sort((left, right) => left - right),
    ...(maxNumber !== undefined ? { maxNumber } : {}),
    source: 'table',
  };
}

/**
 * Leitura de reserva para gabaritos em linha corrida ("1-C 2-E", "01) A").
 * Serve ao formato textual e ao gabarito digitado ou colado pelo usuário.
 */
export function parseTextAnswerKey(rawText: string): ParsedAnswerKey {
  const key: Record<number, string> = {};
  const annulled = new Set<number>();
  const source = (rawText || '').slice(0, 20000);
  const pattern = /(?:^|[^\d])(\d{1,3})\s*[-.:)\]]?\s*([A-Ea-exX])(?![a-zA-Zçãéíóúâêô])/g;

  for (const match of source.matchAll(pattern)) {
    const rawNumber = match[1];
    const rawLetter = match[2];
    if (!rawNumber || !rawLetter) continue;
    const number = Number(rawNumber);
    const letter = rawLetter.toUpperCase();
    if (!Number.isInteger(number) || number < 1 || number > 500) continue;
    key[number] = letter;
    if (letter === 'X') annulled.add(number);
  }

  return {
    key,
    annulled: [...annulled].sort((left, right) => left - right),
    source: 'text',
  };
}

/**
 * Lê o gabarito de páginas já convertidas em linhas. Tenta a tabela geométrica
 * primeiro (gabaritos de banca) e cai para o formato textual.
 *
 * A tabela é lida em `fullRows`, não em `lines`: as células de um gabarito são
 * itens estreitos e ficam em colunas diferentes, então a leitura que respeita
 * a calha parte a linha da tabela em pedaços. `fullRows` mantém a faixa
 * vertical inteira, que é exatamente a linha da tabela.
 */
export function parseAnswerKeyFromPages(pages: PdfPageLayout[]): ParsedAnswerKey {
  const table = parseTable(pages.flatMap((page) => page.fullRows));
  if (table) return table;
  return parseTextAnswerKey(
    pages.flatMap((page) => page.fullRows.map((line) => line.text)).join('\n'),
  );
}
