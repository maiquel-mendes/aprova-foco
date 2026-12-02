/**
 * Ponte entre `pdfjs-dist` e os módulos de layout/segmentação.
 *
 * `pdf-parse` entrega texto achatado e sem coordenadas: não há como saber onde
 * começa uma coluna ou onde termina uma alternativa. Aqui lemos os itens
 * posicionados diretamente, que é a única informação que sobrevive à
 * diagramação de cada banca.
 */

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPageLayout, type PdfPageLayout, type PdfTextItem } from './layout.ts';

interface RawTextItem {
  str?: string;
  width?: number;
  height?: number;
  transform?: number[];
}

/** Converte os itens do `pdfjs-dist` no formato usado pelo layout. */
function toTextItems(items: RawTextItem[]): PdfTextItem[] {
  const result: PdfTextItem[] = [];
  for (const item of items) {
    const text = item.str ?? '';
    if (!text.trim()) continue;
    const transform = item.transform;
    if (!transform || transform.length < 6) continue;
    const x = transform[4];
    const y = transform[5];
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    result.push({
      text,
      x,
      y,
      width: typeof item.width === 'number' ? item.width : 0,
      height: typeof item.height === 'number' ? item.height : 10,
    });
  }
  return result;
}

/**
 * Lê todas as páginas de um PDF com coordenadas e ordem de leitura.
 * Devolve lista vazia quando o PDF não tem camada de texto utilizável.
 */
export async function readPdfLayouts(buffer: Buffer): Promise<PdfPageLayout[]> {
  const loadingTask = getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
  try {
    const document = await loadingTask.promise;
    const pages: PdfPageLayout[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = toTextItems(content.items as RawTextItem[]);
      pages.push(buildPageLayout(items, pageNumber, viewport.width, viewport.height));
      page.cleanup();
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

/** Texto agregado na ordem de leitura; usado quando só o conteúdo importa. */
export function layoutsToText(pages: PdfPageLayout[]): string {
  return pages.map((page) => page.text).join('\n\n');
}

/** Indica se o PDF tem camada de texto suficiente para dispensar OCR. */
export function hasUsableTextLayer(pages: PdfPageLayout[], minimum = 400): boolean {
  const total = pages.reduce((sum, page) => sum + page.text.length, 0);
  return total >= minimum;
}
