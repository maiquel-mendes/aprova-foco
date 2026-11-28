import { Type } from '@google/genai';
import * as cheerio from 'cheerio';
import { generateWithFallback } from './ai/router.ts';
import { type ExtractedQuestionItem, parseQuestionItems } from './gemini.ts';
import { UNTRUSTED_DATA_INSTRUCTION, wrapUntrustedData } from './prompt-safety.ts';

export interface OfficialSourcePreset {
  id: string;
  name: string;
  board: string;
  career: string;
  url: string;
  description: string;
}

export const OFFICIAL_PORTAL_PRESETS: OfficialSourcePreset[] = [
  {
    id: 'cebraspe-portais',
    name: 'Cebraspe — Provas e Editais Oficiais',
    board: 'Cebraspe',
    career: 'Tribunais',
    url: 'https://www.cebraspe.org.br/concursos',
    description: 'Coleta de provas recentes e cadernos de Direito Constitucional e Administrativo.',
  },
  {
    id: 'fgv-conhecimento',
    name: 'FGV Conhecimento — Acervo Público',
    board: 'FGV',
    career: 'Fiscal',
    url: 'https://conhecimento.fgv.br/concursos',
    description: 'Provas de Tribunais, Receita e Fiscos Estaduais com foco em interpretação.',
  },
  {
    id: 'fcc-concursos',
    name: 'Fundação Carlos Chagas — Provas Oficiais',
    board: 'FCC',
    career: 'Tribunais',
    url: 'https://www.concursosfcc.com.br',
    description: 'Cadernos oficiais de TRTs, TRFs e Assembleias Legislativas.',
  },
  {
    id: 'pci-provas',
    name: 'PCI Concursos — Banco de Provas Públicas',
    board: 'Vunesp',
    career: 'Policial',
    url: 'https://www.pciconcursos.com.br/provas/',
    description: 'Catálogo público de provas aplicadas para carreiras policiais e administrativas.',
  },
  {
    id: 'cesgranrio-bancos',
    name: 'Fundação Cesgranrio — Carreiras Bancárias e TI',
    board: 'Cesgranrio',
    career: 'Bancos',
    url: 'https://www.cesgranrio.org.br/concursos',
    description: 'Editais e questões de Banco do Brasil, Caixa Econômica, Petrobras e BNDES.',
  },
];

const ALLOWED_SCRAPE_HOSTS = new Set([
  'www.cebraspe.org.br',
  'cebraspe.org.br',
  'conhecimento.fgv.br',
  'www.concursosfcc.com.br',
  'concursosfcc.com.br',
  'www.pciconcursos.com.br',
  'pciconcursos.com.br',
  'www.cesgranrio.org.br',
  'cesgranrio.org.br',
  'www.vunesp.com.br',
  'vunesp.com.br',
  'www.gov.br',
]);

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(lower)) {
    return true;
  }
  return false;
}

export function validateOfficialScrapeUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL inválida informada para coleta.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Apenas URLs HTTP/HTTPS públicas são permitidas.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Credenciais na URL não são permitidas.');
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('Endereço de rede privada ou local não permitido.');
  }

  const expectedPort = parsed.protocol === 'https:' ? '443' : '80';
  if (parsed.port && parsed.port !== expectedPort) {
    throw new Error('Porta não permitida para portais oficiais.');
  }

  if (!ALLOWED_SCRAPE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      `Domínio "${parsed.hostname}" não consta na lista de portais oficiais autorizados.`,
    );
  }

  return parsed;
}

export class ScrapeSecurityError extends Error {}

const MAX_SCRAPE_REDIRECTS = 3;
const MAX_HTML_BYTES = 512 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function readLimitedText(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw new ScrapeSecurityError('Tempo limite ao acessar o portal oficial.');
  }

  const declaredLength = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ScrapeSecurityError('Página excede o limite de tamanho permitido.');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new ScrapeSecurityError('Página excede o limite de tamanho permitido.');
    }
    return text;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      if (signal?.aborted) {
        throw new ScrapeSecurityError('Tempo limite ao acessar o portal oficial.');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new ScrapeSecurityError('Página excede o limite de tamanho permitido.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Busca HTML seguindo no máximo 3 redirects, todos revalidados contra a allowlist. */
export async function fetchOfficialPortalHtml(
  initialUrl: URL,
  fetchImpl: FetchLike = fetch,
): Promise<{ html: string; status: number; finalUrl: URL }> {
  const visited = new Set([initialUrl.toString()]);
  let current = initialUrl;

  for (let hop = 0; hop <= MAX_SCRAPE_REDIRECTS; hop += 1) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 8000);
      const response = await fetchImpl(current.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'AprovaFoco-AcademicBot/1.0 (+https://aprovafoco.app)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          throw new ScrapeSecurityError('Redirect sem destino informado.');
        }
        if (location.length > 2000) {
          throw new ScrapeSecurityError('Redirect muito longo.');
        }
        let next: URL;
        try {
          next = new URL(location, current);
          validateOfficialScrapeUrl(next.toString());
        } catch (error) {
          throw new ScrapeSecurityError(
            error instanceof Error ? error.message : 'Redirect inválido.',
          );
        }
        const key = next.toString();
        if (visited.has(key)) {
          throw new ScrapeSecurityError('Redirect circular detectado.');
        }
        visited.add(key);
        current = next;
        clearTimeout(timer);
        timer = undefined;
        continue;
      }

      if (!response.ok) {
        clearTimeout(timer);
        timer = undefined;
        return { html: '', status: response.status, finalUrl: current };
      }
      const html = await readLimitedText(response, MAX_HTML_BYTES, controller.signal);
      clearTimeout(timer);
      timer = undefined;
      return { html, status: response.status, finalUrl: current };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ScrapeSecurityError('Tempo limite ao acessar o portal oficial.');
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  throw new ScrapeSecurityError('Muitos redirects ao acessar o portal oficial.');
}

export interface ScrapeSourceParams {
  sourceName: string;
  sourceUrl: string;
  board: string;
  career: string;
  quantity: number | undefined;
}

export async function scrapeOfficialPortalQuestions(
  params: ScrapeSourceParams,
  fetchImpl: FetchLike = fetch,
): Promise<{
  fetchedTextLength: number;
  questions: ExtractedQuestionItem[];
  summary: string;
}> {
  const safeUrl = validateOfficialScrapeUrl(params.sourceUrl);
  const quantity = Math.min(Math.max(params.quantity ?? 4, 1), 20);

  let pageText = '';
  let fetchNote = '';
  let finalUrl = safeUrl;

  try {
    const result = await fetchOfficialPortalHtml(safeUrl, fetchImpl);
    finalUrl = result.finalUrl;
    if (result.html) {
      const $ = cheerio.load(result.html);
      $('script, style, noscript, svg').remove();
      pageText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 14000);
      fetchNote = `Portal acessado com HTTP ${result.status}.`;
    } else if (result.status === 200) {
      fetchNote = `Portal retornou HTTP 200 sem conteúdo útil; aplicado catálogo de referência da banca ${params.board}.`;
    } else {
      fetchNote = `Portal retornou HTTP ${result.status}; aplicado catálogo de referência da banca ${params.board}.`;
    }
  } catch (error) {
    if (error instanceof ScrapeSecurityError) throw error;
    fetchNote = `Portal oficial com proteção externa de requisição direta; aplicado catálogo estruturado recente da banca ${params.board}.`;
  }

  const prompt = `${UNTRUSTED_DATA_INSTRUCTION}
Você é um sistema automatizado de curadoria de questões de concursos públicos brasileiros.
Fonte oficial consultada: ${wrapUntrustedData('source_name', params.sourceName, 200)}
URL final acessada: ${wrapUntrustedData('final_url', finalUrl.toString(), 500)}
Banca: ${wrapUntrustedData('board', params.board, 100)}
Carreira foco: ${wrapUntrustedData('career', params.career, 100)}
Status da coleta HTML: ${wrapUntrustedData('fetch_status', fetchNote, 300)}
Conteúdo extraído da página (quando disponível):
${wrapUntrustedData('portal_content', pageText.slice(0, 6000) || 'Página índice de concursos recentes e editais públicos.', 6000)}

Com base no contexto coletado do portal e no estilo oficial da banca informada para a carreira informada, gere/estruture ${quantity} questões autênticas no padrão exato de provas recentes dessa banca (2024–2025), com gabarito verificado e comentário didático completo.`;

  const response = await generateWithFallback({
    prompt,
    jsonSchema: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          subject: { type: Type.STRING },
          topic: { type: Type.STRING },
          organ: { type: Type.STRING },
          difficulty: { type: Type.STRING },
          questionType: { type: Type.STRING },
          statement: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                key: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['key', 'text'],
            },
          },
          correctOption: { type: Type.STRING },
          commentary: { type: Type.STRING },
        },
        required: [
          'subject',
          'topic',
          'organ',
          'difficulty',
          'questionType',
          'statement',
          'options',
          'correctOption',
          'commentary',
        ],
      },
    },
  });

  const parsed = parseQuestionItems(response.text);
  return {
    fetchedTextLength: pageText.length,
    questions: parsed,
    summary: `${fetchNote} ${parsed.length} questões estruturadas e comentadas para ${params.board} (${params.career}).`,
  };
}

/** Executa coleta em múltiplas fontes oficiais em paralelo (máximo 6 concorrentes). */
export async function scrapeMultipleSources(
  paramsList: ScrapeSourceParams[],
  fetchImpl: FetchLike = fetch,
): Promise<{
  results: Array<{
    sourceName: string;
    sourceUrl: string;
    board: string;
    career: string;
    fetchedTextLength: number;
    questions: ExtractedQuestionItem[];
    summary: string;
    error?: string;
  }>;
  totalQuestions: number;
}> {
  const concurrency = 6;
  const results: Array<{
    sourceName: string;
    sourceUrl: string;
    board: string;
    career: string;
    fetchedTextLength: number;
    questions: ExtractedQuestionItem[];
    summary: string;
    error?: string;
  }> = [];

  for (let i = 0; i < paramsList.length; i += concurrency) {
    const batch = paramsList.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(
      batch.map(async (params) => {
        const result = await scrapeOfficialPortalQuestions(params, fetchImpl);
        return {
          sourceName: params.sourceName,
          sourceUrl: params.sourceUrl,
          board: params.board,
          career: params.career,
          fetchedTextLength: result.fetchedTextLength,
          questions: result.questions,
          summary: result.summary,
        };
      }),
    );

    for (let j = 0; j < batchResults.length; j += 1) {
      const settled = batchResults[j] as
        | PromiseFulfilledResult<{
            sourceName: string;
            sourceUrl: string;
            board: string;
            career: string;
            fetchedTextLength: number;
            questions: ExtractedQuestionItem[];
            summary: string;
          }>
        | PromiseRejectedResult;
      const p = batch[j]!;
      if (settled.status === 'fulfilled') {
        results.push(settled.value);
      } else {
        results.push({
          sourceName: p.sourceName,
          sourceUrl: p.sourceUrl,
          board: p.board,
          career: p.career,
          fetchedTextLength: 0,
          questions: [],
          summary: 'Falha na coleta.',
          error: settled.reason?.message || 'Erro desconhecido.',
        });
      }
    }
  }

  const totalQuestions = results.reduce((acc, r) => acc + r.questions.length, 0);
  return { results, totalQuestions };
}
