/**
 * Classificação de conteúdo: "isto é uma prova com questões objetivas".
 *
 * A allowlist de domínio não responde mais se um link serve: o produto aceita
 * qualquer URL. Quem decide passa a ser o conteúdo, e a decisão precisa
 * sobreviver a banca, fonte, corpo, cor e número de colunas — por isso ela não
 * olha nada de aparência.
 *
 * Os sinais medidos em 5 bancas e 7 negativos, em duas famílias:
 *
 *  - **Múltipla escolha** (FCC, TRF2, ESAF, IFSP, Cebraspe AGU): blocos em que
 *    as cinco alternativas aparecem em ordem. Uma letra isolada começando por
 *    "A" é comum em referência bibliográfica, então só a sequência completa
 *    conta.
 *  - **Certo/Errado** (Cebraspe ABIN): não existe A–E; o que identifica a
 *    prova é o comando de julgamento ("julgue os itens") somado à numeração
 *    sequencial.
 *
 * Em ambos os casos a numeração precisa subir — é o que separa caderno de
 * prova de lista de exercícios, sumário ou artigo.
 */

import type { PdfPageLayout } from './layout.ts';

export interface ExamSignals {
  /** Blocos com as cinco alternativas em ordem. */
  completeChoiceBlocks: number;
  /** Marcadores de questão numérica encontrados. */
  questionMarkers: number;
  /** Fração de pares consecutivos que sobem na numeração. */
  numberingRatio: number;
  /** Maior trecho de numeração monotônica. */
  longestNumberingRun: number;
  /** Comandos de questão ("julgue os itens", "assinale a opção"). */
  commandHits: number;
  /** Termos de aplicação de prova. */
  instructionHits: number;
  pages: number;
  characters: number;
}

export type ExamFormat = 'multiple_choice' | 'true_false' | 'unknown';

export interface ExamClassification {
  /** O documento parece conter questões objetivas de prova. */
  isExam: boolean;
  /** 0..1 — quão longe o documento está do limiar nos dois sentidos. */
  confidence: number;
  /** Formato predominante detectado. */
  format: ExamFormat;
  /** Quantidade estimada de questões identificáveis. */
  questionCount: number;
  signals: ExamSignals;
  /** Motivo legível para a UI quando a classificação é negativa. */
  reason: string;
}

const CHOICE_LINE = /^\(?([A-Ea-e])[).\s-]\s*\S/;
const NUMBERED_QUESTION = /^(?:quest[ãa]o\s*)?(\d{1,3})\s*[.)-]?(?:\s|$)/i;
const INSTRUCTION_TERMS =
  /\b(folha de respostas|cartão de respostas|fiscal de sala|caderno de (?:prova|questões)|gabarito|duração da prova|sala de aplicação|concurso público|processo seletivo|vestibular|prova objetiva)\b/gi;
const COMMAND_TERMS =
  /\b(julgue|julgamento dos itens|assinale a (?:única )?(?:opção|alternativa|resposta) correta|marque a (?:única )?(?:opção|alternativa)|é correto afirmar|está correto o que se afirma|considere as afirmativas|responda (?:à|a) quest[ãa]o|qual\(is\) está)/gi;

function choiceLetter(line: string): string | null {
  const match = line.match(CHOICE_LINE);
  if (!match?.[1]) return null;
  return match[1].toUpperCase();
}

/**
 * Conta blocos em que as cinco alternativas aparecem na ordem A→E dentro de
 * uma janela curta de linhas. Essa janela é o que distingue uma questão de
 * uma letra solta no meio de um parágrafo.
 */
function countCompleteChoiceBlocks(lines: string[], window = 22): number {
  const letters = lines.map(choiceLetter);
  let blocks = 0;
  let index = 0;

  while (index < letters.length) {
    if (letters[index] !== 'A') {
      index += 1;
      continue;
    }
    let cursor = index;
    let complete = true;
    for (const target of ['A', 'B', 'C', 'D', 'E']) {
      let found = -1;
      for (let probe = cursor; probe < Math.min(letters.length, cursor + window); probe += 1) {
        if (letters[probe] === target) {
          found = probe;
          break;
        }
      }
      if (found < 0) {
        complete = false;
        break;
      }
      cursor = found;
    }
    if (complete) {
      blocks += 1;
      index = cursor + 1;
    } else {
      index += 1;
    }
  }

  return blocks;
}

function measureNumbering(lines: string[]): {
  count: number;
  ratio: number;
  longestRun: number;
} {
  const numbers: number[] = [];
  for (const line of lines) {
    // Linhas longas são prosa; marcador de questão abre a linha.
    if (line.length > 140) continue;
    const match = line.match(NUMBERED_QUESTION);
    if (!match?.[1]) continue;
    const value = Number(match[1]);
    if (!Number.isInteger(value) || value < 1 || value > 999) continue;
    // "2019", "2020" e afins são anos, não números de questão.
    if (/^(19|20)\d\d$/.test(match[1])) continue;
    numbers.push(value);
  }

  if (numbers.length < 2) return { count: numbers.length, ratio: 0, longestRun: numbers.length };

  let ascents = 0;
  let longestRun = 1;
  let currentRun = 1;
  for (let index = 1; index < numbers.length; index += 1) {
    const previous = numbers[index - 1] as number;
    const current = numbers[index] as number;
    if (current > previous && current <= previous + 3) {
      ascents += 1;
      currentRun += 1;
      longestRun = Math.max(longestRun, currentRun);
    } else {
      currentRun = 1;
    }
  }
  return {
    count: numbers.length,
    ratio: ascents / (numbers.length - 1),
    longestRun,
  };
}

export function measureExamSignals(pages: PdfPageLayout[]): ExamSignals {
  const lines = pages.flatMap((page) => page.lines.map((line) => line.text));
  const text = pages.map((page) => page.text).join('\n');
  const numbering = measureNumbering(lines);

  return {
    completeChoiceBlocks: countCompleteChoiceBlocks(lines),
    questionMarkers: numbering.count,
    numberingRatio: Number(numbering.ratio.toFixed(3)),
    longestNumberingRun: numbering.longestRun,
    commandHits: (text.match(COMMAND_TERMS) ?? []).length,
    instructionHits: (text.match(INSTRUCTION_TERMS) ?? []).length,
    pages: pages.length,
    characters: text.length,
  };
}

/**
 * Limiares calibrados nos arquivos medidos, com folga dos dois lados:
 *
 *  - múltipla escolha: provas com 5–100 blocos completos; negativos com 0–1;
 *  - Certo/Errado: provas com 24 e 67 comandos de julgamento e sequência de
 *    90 e 100 itens; os sete negativos têm **zero** comandos e no máximo 12
 *    itens em sequência.
 *
 * A sequência longa é o que impede um artigo que repete "julgue" em uma
 * passagem citada de passar por prova: sem 40 itens em ordem, não é caderno.
 */
export function classifyExam(pages: PdfPageLayout[]): ExamClassification {
  const signals = measureExamSignals(pages);
  const perPage = signals.pages > 0 ? signals.completeChoiceBlocks / signals.pages : 0;

  const enoughChoices = signals.completeChoiceBlocks >= 5 && (perPage >= 1.2 || signals.pages <= 3);
  const enoughTrueFalse =
    signals.commandHits >= 8 && signals.longestNumberingRun >= 40 && signals.numberingRatio >= 0.9;

  const isExam = enoughChoices || enoughTrueFalse;
  const format: ExamFormat = enoughChoices
    ? 'multiple_choice'
    : enoughTrueFalse
      ? 'true_false'
      : 'unknown';

  const choiceScore = Math.min(1, signals.completeChoiceBlocks / 10);
  const commandScore = Math.min(1, signals.commandHits / 15);
  const numberingScore = Math.min(1, signals.numberingRatio);
  const raw = choiceScore * 0.45 + commandScore * 0.3 + numberingScore * 0.25;
  const confidence = Number((isExam ? 0.5 + raw * 0.5 : raw * 0.5).toFixed(3));

  let reason: string;
  if (isExam) {
    const detail =
      format === 'true_false'
        ? `${signals.commandHits} comandos de julgamento e sequência de ${signals.longestNumberingRun} itens`
        : `${signals.completeChoiceBlocks} bloco(s) de alternativas A–E`;
    reason = `Reconheci uma prova: ${detail} em ${signals.pages} página(s).`;
  } else if (signals.characters < 200) {
    reason =
      'O arquivo não tem texto selecionável suficiente — provavelmente é uma página escaneada sem OCR.';
  } else if (signals.completeChoiceBlocks < 5 && signals.commandHits < 8) {
    reason = `Encontrei ${signals.completeChoiceBlocks} bloco(s) de alternativas A–E e nenhum comando de questão — parece material de leitura, não prova.`;
  } else {
    reason =
      'O documento tem estrutura de questões, mas a numeração não segue sequência de prova — parece lista de exercícios.';
  }

  return {
    isExam,
    confidence,
    format,
    questionCount: format === 'true_false' ? signals.questionMarkers : signals.completeChoiceBlocks,
    signals,
    reason,
  };
}
