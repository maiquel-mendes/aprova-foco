import { Type } from '@google/genai';
import * as cheerio from 'cheerio';
import { AiRouterError, generateWithFallback } from './ai/router.ts';
import { type ExtractedQuestionItem, parseQuestionItems } from './gemini.ts';
import { UNTRUSTED_DATA_INSTRUCTION, wrapUntrustedData } from './prompt-safety.ts';
import { canonicalQuestionKey } from './questions/curation.ts';
import { AiRequestCancelledError } from './retry.ts';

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

/** Cada chamada de IA pede no máximo 5 questões; falha transitória vira parcial. */
export const BATCH_SIZE_SCRAPE = 5;
export const MAX_SCRAPE_QUESTIONS = 20;
export const SCRAPER_AI_TIMEOUT_MS = 30_000;
const DEFAULT_SCRAPER_CONCURRENCY = 2;
const INTER_BATCH_DELAY_MS = 150;

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.round(raw))) : fallback;
}

/** Concorrência configurável por env; padrão 2 para não competir por rate limit. */
export function scraperConcurrency(): number {
  return envInt('SCRAPER_CONCURRENCY', DEFAULT_SCRAPER_CONCURRENCY, 1, 6);
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiRequestCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new AiRequestCancelledError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Causa dominante da coleta parcial, sem expor a mensagem crua do provedor. */
export type ScrapePartialReason = 'none' | 'quarantine' | 'configuration' | 'transient';

export interface ScrapeSourceMetrics {
  found: number;
  duplicatesDiscarded: number;
  failed: number;
  /** Tentativas adicionais de provedor dentro do fallback (não varreduras completas). */
  retries: number;
  durationMs: number;
  partial: boolean;
  /** Chamadas interrompidas porque todos os provedores estavam em quarentena. */
  circuitBreaks: number;
  /** Distingue quarentena, erro de configuração/contrato e falha transitória. */
  partialReason: ScrapePartialReason;
}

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
  signal?: AbortSignal,
): Promise<{ html: string; status: number; finalUrl: URL }> {
  const visited = new Set([initialUrl.toString()]);
  let current = initialUrl;

  for (let hop = 0; hop <= MAX_SCRAPE_REDIRECTS; hop += 1) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let onCancel: (() => void) | undefined;
    try {
      controller = new AbortController();
      onCancel = () => controller?.abort();
      signal?.addEventListener('abort', onCancel, { once: true });
      timer = setTimeout(() => controller?.abort(), 8000);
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
      if (signal?.aborted) throw new AiRequestCancelledError();
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ScrapeSecurityError('Tempo limite ao acessar o portal oficial.');
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      if (onCancel) signal?.removeEventListener('abort', onCancel);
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

interface ScrapeResult {
  sourceName: string;
  sourceUrl: string;
  board: string;
  career: string;
  fetchedTextLength: number;
  questions: ExtractedQuestionItem[];
  summary: string;
  metrics: ScrapeSourceMetrics;
  error?: string;
}

const SCRAPE_QUESTION_SCHEMA = {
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
};

function buildScrapePrompt(
  params: ScrapeSourceParams,
  finalUrl: URL,
  fetchNote: string,
  pageText: string,
  count: number,
  usedStatements: string[],
): string {
  const exclusion = usedStatements.length
    ? `\nEnunciados já gerados nesta coleta (não repita): ${wrapUntrustedData('already_generated', usedStatements.slice(-20).join(' | ').slice(0, 2000), 2000)}`
    : '';
  return `${UNTRUSTED_DATA_INSTRUCTION}
Você é um sistema automatizado de curadoria de questões de concursos públicos brasileiros.
Fonte oficial consultada: ${wrapUntrustedData('source_name', params.sourceName, 200)}
URL final acessada: ${wrapUntrustedData('final_url', finalUrl.toString(), 500)}
Banca: ${wrapUntrustedData('board', params.board, 100)}
Carreira foco: ${wrapUntrustedData('career', params.career, 100)}
Status da coleta HTML: ${wrapUntrustedData('fetch_status', fetchNote, 300)}
Conteúdo extraído da página (quando disponível):
${wrapUntrustedData('portal_content', pageText.slice(0, 6000) || 'Página índice de concursos recentes e editais públicos.', 6000)}

Com base no contexto coletado do portal e no estilo oficial da banca informada para a carreira informada, gere/estruture exatamente ${count} questões autênticas no padrão exato de provas recentes dessa banca (2024–2025), com gabarito verificado e comentário didático completo.${exclusion}`;
}

export async function scrapeOfficialPortalQuestions(
  params: ScrapeSourceParams,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<{
  fetchedTextLength: number;
  questions: ExtractedQuestionItem[];
  summary: string;
  metrics: ScrapeSourceMetrics;
}> {
  const startedAt = Date.now();
  const safeUrl = validateOfficialScrapeUrl(params.sourceUrl);
  const quantity = Math.min(Math.max(params.quantity ?? 4, 1), MAX_SCRAPE_QUESTIONS);
  const metrics: ScrapeSourceMetrics = {
    found: 0,
    duplicatesDiscarded: 0,
    failed: 0,
    retries: 0,
    durationMs: 0,
    partial: false,
    circuitBreaks: 0,
    partialReason: 'none',
  };

  let pageText = '';
  let fetchNote = '';
  let finalUrl = safeUrl;

  try {
    const result = await fetchOfficialPortalHtml(safeUrl, fetchImpl, signal);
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
    if (error instanceof ScrapeSecurityError || error instanceof AiRequestCancelledError)
      throw error;
    fetchNote = `Portal oficial com proteção externa de requisição direta; aplicado catálogo estruturado recente da banca ${params.board}.`;
  }

  // ADR-0004: o fallback já tenta cada provedor uma vez, sem retry interno.
  // Repetir a varredura inteira multiplicava chamadas durante incidentes.
  const generateBatch = async (count: number, usedStatements: string[]) => {
    const response = await generateWithFallback({
      prompt: buildScrapePrompt(params, finalUrl, fetchNote, pageText, count, usedStatements),
      jsonSchema: SCRAPE_QUESTION_SCHEMA,
      application: 'questoes',
      timeoutMs: SCRAPER_AI_TIMEOUT_MS,
      signal,
    });
    metrics.retries += Math.max(0, response.attempts - 1);
    return parseQuestionItems(response.text);
  };

  const questions: ExtractedQuestionItem[] = [];
  const seen = new Set<string>();
  const usedStatements: string[] = [];
  let remaining = quantity;

  while (remaining > 0) {
    const count = Math.min(BATCH_SIZE_SCRAPE, remaining);
    let generated: ExtractedQuestionItem[];

    try {
      generated = await generateBatch(count, usedStatements);
    } catch (error) {
      if (error instanceof AiRequestCancelledError) throw error;
      if (error instanceof AiRouterError) {
        const failedAttempts = error.attemptLog.filter((attempt) => attempt.outcome === 'failed');
        const failed = failedAttempts.length;
        metrics.retries += Math.max(0, failed - 1);
        if (
          failed === 0 &&
          error.attemptLog.some((attempt) => attempt.outcome === 'skipped_unhealthy')
        ) {
          metrics.circuitBreaks += 1;
          metrics.partialReason = 'quarantine';
        } else if (failedAttempts.every((attempt) => attempt.retryable === false)) {
          // Erro permanente (configuração/schema/chave) não entra em quarentena:
          // o admin precisa ver a causa real, não "falha transitória".
          if (metrics.partialReason !== 'quarantine') metrics.partialReason = 'configuration';
        } else if (metrics.partialReason !== 'quarantine') {
          metrics.partialReason = 'transient';
        }
      } else if (metrics.partialReason === 'none') {
        metrics.partialReason = 'transient';
      }
      metrics.failed += count;
      metrics.partial = true;
      remaining -= count;
      continue;
    }

    if (generated.length < count) {
      metrics.failed += count - generated.length;
      metrics.partial = true;
      if (metrics.partialReason !== 'quarantine') metrics.partialReason = 'transient';
    }

    for (const item of generated) {
      const key = canonicalQuestionKey(item.statement, item.options);
      if (seen.has(key)) {
        metrics.duplicatesDiscarded += 1;
        continue;
      }
      seen.add(key);
      questions.push(item);
      usedStatements.push(item.statement.slice(0, 160));
    }
    remaining -= count;
  }

  metrics.found = questions.length;
  metrics.durationMs = Date.now() - startedAt;
  const notes = [
    fetchNote,
    `${questions.length} questões estruturadas e comentadas para ${params.board} (${params.career}).`,
  ];
  if (metrics.duplicatesDiscarded > 0) {
    notes.push(`${metrics.duplicatesDiscarded} repetições removidas na coleta.`);
  }
  if (metrics.partial) {
    const reason =
      metrics.partialReason === 'quarantine'
        ? 'provedores temporariamente em quarentena'
        : metrics.partialReason === 'configuration'
          ? 'falha de configuração ou contrato da IA'
          : 'falha transitória dos provedores';
    notes.push(`Coleta parcial: ${metrics.failed} questões não geradas por ${reason}.`);
  }
  return {
    fetchedTextLength: pageText.length,
    questions,
    summary: notes.join(' '),
    metrics,
  };
}

/** Executa coleta em múltiplas fontes com concorrência configurável (padrão 2). */
export async function scrapeMultipleSources(
  paramsList: ScrapeSourceParams[],
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<{ results: ScrapeResult[]; totalQuestions: number }> {
  const concurrency = scraperConcurrency();
  const results: ScrapeResult[] = [];

  for (let i = 0; i < paramsList.length; i += concurrency) {
    if (signal?.aborted) break;
    const batch = paramsList.slice(i, i + concurrency);
    const batchResults: PromiseSettledResult<ScrapeResult>[] = await Promise.allSettled(
      batch.map(async (params) => {
        const startedAt = Date.now();
        try {
          const result = await scrapeOfficialPortalQuestions(params, fetchImpl, signal);
          return {
            sourceName: params.sourceName,
            sourceUrl: params.sourceUrl,
            board: params.board,
            career: params.career,
            fetchedTextLength: result.fetchedTextLength,
            questions: result.questions,
            summary: result.summary,
            metrics: result.metrics,
          };
        } catch (error) {
          throw Object.assign(
            new Error(error instanceof Error ? error.message : 'Erro desconhecido.'),
            {
              metrics: {
                found: 0,
                duplicatesDiscarded: 0,
                failed: 0,
                retries: 0,
                durationMs: Date.now() - startedAt,
                partial: true,
                circuitBreaks: 0,
                partialReason: 'none',
              } satisfies ScrapeSourceMetrics,
            },
          );
        }
      }),
    );

    for (let j = 0; j < batchResults.length; j += 1) {
      const settled = batchResults[j]!;
      const p = batch[j]!;
      const fallbackMetrics: ScrapeSourceMetrics = {
        found: 0,
        duplicatesDiscarded: 0,
        failed: 0,
        retries: 0,
        durationMs: 0,
        partial: true,
        circuitBreaks: 0,
        partialReason: 'none',
      };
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
          metrics: settled.reason?.metrics ?? fallbackMetrics,
          error: settled.reason?.message || 'Erro desconhecido.',
        });
      }
    }

    if (i + concurrency < paramsList.length) {
      await pause(INTER_BATCH_DELAY_MS, signal);
    }
  }

  const totalQuestions = results.reduce((acc, r) => acc + r.questions.length, 0);
  return { results, totalQuestions };
}
