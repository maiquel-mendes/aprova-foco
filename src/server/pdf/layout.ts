/**
 * Leitura geométrica de páginas de PDF.
 *
 * O PDF guarda texto como glifos posicionados, não como linhas: a ordem do
 * fluxo não tem relação com a ordem visual, e em cadernos de duas colunas a
 * leitura "de cima para baixo" intercala questões diferentes. Este módulo
 * reconstrói a linha como ela é vista (agrupando por `y` e juntando por
 * proximidade de `x`) e escolhe a ordem de leitura que produz a numeração
 * mais coerente — em vez de assumir uma diagramação fixa.
 *
 * A partição por coluna acontece **antes** do agrupamento em linhas. Fazer o
 * contrário funde os itens das duas colunas na mesma faixa vertical e produz
 * uma linha única que atravessa a página — foi assim que a leitura em duas
 * colunas se perdeu no passado.
 */

export interface PdfTextItem {
  text: string;
  /** Coordenada X do início do item, em pontos, origem no canto superior esquerdo. */
  x: number;
  /** Coordenada Y da linha de base do item. */
  y: number;
  width: number;
  height: number;
}

export interface PdfWord {
  text: string;
  x: number;
  end: number;
}

export interface PdfLine {
  text: string;
  x: number;
  y: number;
  /** Fim horizontal da linha (x + largura do último item). */
  end: number;
  /** Índice da coluna lógica a que a linha pertence (0 = primeira). */
  column: number;
  /** Palavras da linha com sua posição horizontal, para leitura em tabela. */
  words: PdfWord[];
}

export interface PdfPageLayout {
  page: number;
  width: number;
  height: number;
  /** Coluna lógica da página; `1` quando não foi detectada calha. */
  columns: number;
  /** Calha central detectada, quando houver. */
  gutter?: number;
  /** Linhas na ordem de leitura escolhida. */
  lines: PdfLine[];
  /**
   * Linhas montadas sem respeitar a calha — cada entrada reúne tudo que está
   * na mesma faixa vertical. É o que uma tabela do gabarito é: números e
   * respostas na mesma linha atravessando a página inteira.
   */
  fullRows: PdfLine[];
  /** Texto achatado na ordem de leitura, uma linha por entrada. */
  text: string;
}

/** Tolerância vertical para considerar dois glifos na mesma linha. */
const ROW_TOLERANCE_RATIO = 0.55;
/** Vão horizontal a partir do qual dois itens da mesma linha recebem espaço. */
const WORD_GAP_POINTS = 1.2;
/** Faixa da largura da página onde a calha pode existir. */
const GUTTER_SEARCH_RANGE = [0.3, 0.7] as const;
/** Fração máxima de itens que podem ocupar o eixo candidato a calha. */
const GUTTER_COVERAGE_RATIO = 0.02;
/** Vão mínimo, em pontos, para aceitar uma calha. */
const GUTTER_MIN_GAP = 10;
/** Poucos itens não sustentam inferência de diagramação. */
const MIN_ITEMS_FOR_GUTTER = 25;
/** Margem, em pontos, para um item atravessar a calha. */
const GUTTER_BLEED = 4;
/** Fração mínima de itens de cada coluna para aceitar duas colunas. */
const MIN_COLUMN_SHARE = 0.15;

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Agrupa um conjunto de itens em linhas visuais, preservando a posição de
 * cada palavra. Recebe itens de **uma única coluna**.
 */
export function groupIntoLines(items: PdfTextItem[]): PdfLine[] {
  const rows: { y: number; height: number; items: PdfTextItem[] }[] = [];

  for (const item of items) {
    if (!item.text.trim()) continue;
    const tolerance = Math.max(1, (item.height || 10) * ROW_TOLERANCE_RATIO);
    const row = rows.find((candidate) => Math.abs(candidate.y - item.y) < tolerance);
    if (row) {
      row.items.push(item);
    } else {
      rows.push({ y: item.y, height: item.height || 10, items: [item] });
    }
  }

  return rows
    .sort((left, right) => right.y - left.y)
    .map((row) => {
      const sorted = [...row.items].sort((left, right) => left.x - right.x);
      let text = '';
      let previousEnd: number | null = null;
      const words: PdfWord[] = [];

      for (const item of sorted) {
        // Um item pode conter vários fragmentos separados por espaço; cada um
        // precisa da própria posição, senão a leitura em coluna se perde.
        const parts = item.text.split(/(\s+)/).filter((part) => part.length > 0);
        const perChar = item.width / Math.max(1, item.text.length);
        let cursor = item.x;

        for (const part of parts) {
          const width = perChar * part.length;
          if (/^\s+$/.test(part)) {
            cursor += width;
            continue;
          }
          if (
            previousEnd !== null &&
            cursor - previousEnd > WORD_GAP_POINTS &&
            !text.endsWith(' ')
          ) {
            text += ' ';
          }
          text += part;
          words.push({ text: part, x: cursor, end: cursor + width });
          cursor += width;
          previousEnd = cursor;
        }
      }

      const first = sorted[0];
      const end = Math.max(...sorted.map((item) => item.x + item.width));
      return {
        text: normalizeSpace(text),
        x: first ? first.x : 0,
        y: row.y,
        end,
        column: 0,
        words,
      };
    })
    .filter((line) => line.text.length > 0);
}

/**
 * Procura um eixo vertical sem texto na faixa central da página.
 * Retorna `undefined` quando a página é de coluna única.
 */
export function detectGutter(items: PdfTextItem[], pageWidth: number): number | undefined {
  // Itens de largura total (títulos, cabeçalhos, linhas de instrução) cruzam
  // qualquer calha; ignorá-los evita que o eixo seja mascarado.
  const narrow = items.filter(
    (item) => item.text.trim() && item.width > 0 && item.width < pageWidth * 0.62,
  );
  if (narrow.length < MIN_ITEMS_FOR_GUTTER) return undefined;

  const bins = new Map<number, number>();
  for (const item of narrow) {
    const start = Math.max(0, Math.floor(item.x));
    const stop = Math.ceil(item.x + item.width);
    for (let x = start; x < stop; x += 1) {
      bins.set(x, (bins.get(x) ?? 0) + 1);
    }
  }

  const threshold = Math.max(1, Math.round(narrow.length * GUTTER_COVERAGE_RATIO));
  const [rangeStart, rangeEnd] = GUTTER_SEARCH_RANGE;
  const from = Math.floor(pageWidth * rangeStart);
  const to = Math.ceil(pageWidth * rangeEnd);

  let best: { center: number; gap: number } | undefined;
  let runStart: number | null = null;

  const consider = (start: number, end: number) => {
    const gap = end - start;
    if (gap < GUTTER_MIN_GAP) return;
    const center = start + gap / 2;
    if (!best || Math.abs(center - pageWidth / 2) < Math.abs(best.center - pageWidth / 2)) {
      best = { center, gap };
    }
  };

  for (let x = from; x <= to; x += 1) {
    if ((bins.get(x) ?? 0) <= threshold) {
      if (runStart === null) runStart = x;
    } else if (runStart !== null) {
      consider(runStart, x);
      runStart = null;
    }
  }
  if (runStart !== null) consider(runStart, to + 1);

  return best?.center;
}

/**
 * Separa os itens pela calha. Quem atravessa a calha (cabeçalho, título de
 * grupo, rodapé de página inteira) não pertence a nenhuma coluna.
 */
function partitionByGutter(
  items: PdfTextItem[],
  gutter: number,
): { left: PdfTextItem[]; right: PdfTextItem[]; spanning: PdfTextItem[] } {
  const left: PdfTextItem[] = [];
  const right: PdfTextItem[] = [];
  const spanning: PdfTextItem[] = [];

  for (const item of items) {
    const start = item.x;
    const end = item.x + item.width;
    if (start < gutter - GUTTER_BLEED && end > gutter + GUTTER_BLEED) {
      spanning.push(item);
    } else if (end <= gutter) {
      left.push(item);
    } else {
      right.push(item);
    }
  }

  return { left, right, spanning };
}

/**
 * Mede a coerência da numeração em uma ordem de leitura: conta quantos pares
 * consecutivos de números sobem de 1 em 1 (tolerando 3, o que cobre itens
 * anulados). É o critério que escolhe a ordem, em vez de uma suposição fixa.
 */
export function scoreNumberingOrder(lines: PdfLine[]): number {
  const numbers: number[] = [];
  for (const line of lines) {
    const match = line.text.match(/^(?:quest[ãa]o\s*)?(\d{1,3})\s*[.)-]?(?:\s|$)/i);
    if (!match?.[1]) continue;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value < 1 || value > 999) continue;
    numbers.push(value);
  }
  if (numbers.length < 2) return 0;
  let ascents = 0;
  for (let index = 1; index < numbers.length; index += 1) {
    const previous = numbers[index - 1] as number;
    const current = numbers[index] as number;
    if (current > previous && current <= previous + 3) ascents += 1;
  }
  return ascents / (numbers.length - 1);
}

/**
 * Ordena as linhas das duas colunas em faixas horizontais delimitadas pelas
 * linhas que atravessam a calha: cada faixa emite a linha de travessia, depois
 * a coluna esquerda e depois a direita.
 */
function orderColumnLines(left: PdfLine[], right: PdfLine[], spanning: PdfLine[]): PdfLine[] {
  const byY = (a: PdfLine, b: PdfLine) => b.y - a.y;
  const cuts = spanning.map((line) => line.y).sort((a, b) => b - a);
  const bandOf = (y: number) => cuts.filter((cut) => y < cut - 1).length;

  const bands = new Map<number, { left: PdfLine[]; right: PdfLine[]; spanning: PdfLine[] }>();
  const band = (key: number) => {
    const current = bands.get(key) ?? { left: [], right: [], spanning: [] };
    bands.set(key, current);
    return current;
  };

  for (const line of left) band(bandOf(line.y)).left.push(line);
  for (const line of right) band(bandOf(line.y)).right.push(line);
  for (const line of spanning) band(bandOf(line.y)).spanning.push(line);

  const ordered: PdfLine[] = [];
  for (const key of [...bands.keys()].sort((a, b) => a - b)) {
    const entry = bands.get(key);
    if (!entry) continue;
    ordered.push(...entry.spanning.sort(byY));
    ordered.push(...entry.left.sort(byY));
    ordered.push(...entry.right.sort(byY));
  }
  return ordered;
}

/** Aplica a ordem de leitura escolhida e materializa o texto da página. */
export function buildPageLayout(
  items: PdfTextItem[],
  page: number,
  width: number,
  height: number,
): PdfPageLayout {
  const gutter = detectGutter(items, width);
  const fullRows = groupIntoLines(items);
  const singleColumn = (): PdfPageLayout => ({
    page,
    width,
    height,
    columns: 1,
    lines: fullRows,
    fullRows,
    text: fullRows.map((line) => line.text).join('\n'),
  });

  if (gutter === undefined) return singleColumn();

  const { left, right, spanning } = partitionByGutter(items, gutter);
  const columnar = left.length + right.length;
  // Uma das colunas pode conter só rodapé ou número de página: nesse caso não
  // é diagramação dupla e a partição só fragmentaria o texto.
  if (
    columnar === 0 ||
    left.length < columnar * MIN_COLUMN_SHARE ||
    right.length < columnar * MIN_COLUMN_SHARE
  ) {
    return singleColumn();
  }

  const byColumn = orderColumnLines(
    groupIntoLines(left).map((line) => ({ ...line, column: 0 })),
    groupIntoLines(right).map((line) => ({ ...line, column: 1 })),
    groupIntoLines(spanning),
  );

  // Compara a ordem por coluna com a ordem puramente vertical e fica com a
  // que numera melhor. Páginas sem questões empatam e mantêm a ordem vertical.
  const chosen =
    scoreNumberingOrder(byColumn) >= scoreNumberingOrder(fullRows) ? byColumn : fullRows;

  return {
    page,
    width,
    height,
    columns: 2,
    gutter,
    lines: chosen,
    fullRows,
    text: chosen.map((line) => line.text).join('\n'),
  };
}
