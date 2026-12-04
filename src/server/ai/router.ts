import { GoogleGenAI } from '@google/genai';
import type {
  AiGenerationRequest,
  AiProviderItem,
  AiProviderKind,
  AiProviderModelsResult,
  AiProviderTestResult,
} from '../../types.ts';
import { getPostgresServerRepositories } from '../repositories/PostgresRepository.ts';
import { pgRecordAiProviderTest } from '../repositories/postgres.ts';
import { AiRequestCancelledError, isRetryableAiError } from '../retry.ts';
import {
  getCachedAiProviders,
  getProviderPreset,
  isAllowedBaseUrl,
  MAX_FALLBACK_ATTEMPTS,
  MAX_PROVIDER_TIMEOUT_MS,
  PROVIDER_HALF_OPEN_AFTER_MS,
  PROVIDER_PRESETS_WITHOUT_KEY,
  PROVIDER_UNHEALTHY_FOR_MS,
  redactSecrets,
  toJsonSchema,
} from './provider-config.ts';
import { type ProviderWithKey, resolveProviderApiKey } from './provider-key.ts';

export type AiContentPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export interface AiGenerationAttempt {
  provider: string;
  model: string;
  outcome: 'ok' | 'failed' | 'skipped_unhealthy';
  error?: string;
  latencyMs?: number;
  /** Classificação do erro no momento da falha: orienta o chamador sem expor detalhes. */
  retryable?: boolean;
}

/** Erro do roteador com o log de tentativas, sem expor chave ou ciphertext. */
export class AiRouterError extends Error {
  readonly attemptLog: AiGenerationAttempt[];

  constructor(message: string, attemptLog: AiGenerationAttempt[]) {
    super(message);
    this.name = 'AiRouterError';
    this.attemptLog = attemptLog;
  }
}

export interface AiGenerationResult {
  text: string;
  provider: string;
  model: string;
  latencyMs: number;
  attempts: number;
  attemptLog: AiGenerationAttempt[];
}

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const DEFAULT_TIMEOUT_MS = 60000;

function errorMessage(
  error: unknown,
  fallback = 'Falha desconhecida na IA.',
  secrets: string[] = [],
): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return redactSecrets(message, secrets) || fallback;
}

/** Detalhe curto e redacionado do corpo de erro do provedor, para diagnóstico administrativo. */
async function readUpstreamError(response: Response, secrets: string[]): Promise<string> {
  try {
    const detail = Array.from((await response.text()).slice(0, 400))
      .map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? ' ' : char))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    return detail ? redactSecrets(detail, secrets) : '';
  } catch {
    return '';
  }
}

function envProvider(): AiProviderItem {
  const now = new Date().toISOString();
  return {
    id: 'env-default',
    slug: 'gemini-env',
    displayName: 'Gemini (variável de ambiente)',
    kind: 'gemini',
    model: DEFAULT_MODEL,
    baseUrl: null,
    preset: null,
    secretRef: 'GEMINI_API_KEY',
    applications: [],
    keyHint: null,
    tier: 'free',
    priority: 0,
    enabled: true,
    isRouter: false,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    maxOutputTokens: 16384,
    configured: Boolean(process.env.GEMINI_API_KEY),
    lastTestStatus: 'untested',
    lastTestedAt: null,
    lastTestError: null,
    createdAt: now,
    updatedAt: now,
  };
}

async function loadAiProviders(): Promise<AiProviderItem[]> {
  if (!process.env.DATABASE_URL) return [envProvider()];
  try {
    const providers = await getPostgresServerRepositories().aiProviders.list();
    // Um provedor cadastrado sem chave não pode inutilizar uma GEMINI_API_KEY válida.
    if (providers.every((provider) => !provider.enabled || !provider.configured)) {
      return [...providers, envProvider()];
    }
    return providers;
  } catch (error) {
    console.error(
      'ai/providers: falha ao carregar configuração; usando provedor de ambiente:',
      errorMessage(error),
    );
    return [envProvider()];
  }
}

export async function resolveAiProviders(): Promise<AiProviderItem[]> {
  return getCachedAiProviders(loadAiProviders);
}

/** Gratuitos primeiro, depois prioridade administrativa e desempate estável por slug. */
export function orderAiProviders(providers: AiProviderItem[]): AiProviderItem[] {
  return providers
    .filter((provider) => provider.enabled && provider.configured)
    .slice()
    .sort((left, right) => {
      if (left.tier !== right.tier) return left.tier === 'free' ? -1 : 1;
      if (left.priority !== right.priority) return left.priority - right.priority;
      return left.slug.localeCompare(right.slug);
    });
}

/** Explica por que cada provedor cadastrado ficou fora da tentativa, sem expor chaves. */
function describeSkippedProviders(
  providers: AiProviderItem[],
  application: string | null,
  needsInlinePdf: boolean,
): string[] {
  const notes: string[] = [];
  for (const provider of providers) {
    if (!provider.enabled) {
      notes.push(`${provider.slug}=desabilitado`);
      continue;
    }
    if (!provider.configured) {
      notes.push(`${provider.slug}=sem_chave`);
      continue;
    }
    if (needsInlinePdf && provider.kind !== 'gemini') {
      notes.push(`${provider.slug}=nao_aceita_pdf_inline`);
      continue;
    }
    if (
      application &&
      provider.applications?.length &&
      !provider.applications.includes(application)
    ) {
      notes.push(
        `${provider.slug}=aplicacoes[${provider.applications.join('|')}]_sem_${application}`,
      );
    }
  }
  return notes;
}

function describeAttempts(attemptLog: AiGenerationAttempt[]): string {
  if (attemptLog.length === 0) return 'nenhuma';
  return attemptLog
    .map((attempt) => {
      const latency = attempt.latencyMs !== undefined ? `,${attempt.latencyMs}ms` : '';
      const error = attempt.error ? `=${attempt.error}` : '';
      return `${attempt.provider}:${attempt.outcome}${latency}${error}`;
    })
    .join('; ');
}

/** Log de falha total com seleção, timeouts e tentativas; nunca inclui chave. */
function logRouterFailure(
  context: string,
  request: AiGenerationRequest,
  attemptLog: AiGenerationAttempt[],
  skipped: string[],
): void {
  console.error(
    `ai/router: ${context} (application=${request.application ?? 'qualquer'}, timeoutChamada=${request.timeoutMs ?? 'padrao'}ms, tentativas=[${describeAttempts(attemptLog)}], fora_da_tentativa=[${skipped.join('; ') || 'nenhum'}]).`,
  );
}

async function callGemini(
  provider: AiProviderItem,
  apiKey: string,
  request: AiGenerationRequest,
  signal: AbortSignal,
): Promise<string> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const config: Record<string, unknown> = { abortSignal: signal };
  if (request.systemInstruction) config.systemInstruction = request.systemInstruction;
  if (request.jsonSchema) {
    config.responseMimeType = 'application/json';
    config.responseSchema = request.jsonSchema;
  }
  if (request.maxOutputTokens) config.maxOutputTokens = request.maxOutputTokens;

  const response = await ai.models.generateContent({
    model: provider.model || DEFAULT_MODEL,
    contents: request.parts?.length ? { parts: request.parts } : request.prompt,
    config,
  });
  return response.text || '';
}

async function callOpenAiCompatible(
  provider: AiProviderItem,
  apiKey: string,
  request: AiGenerationRequest,
  signal: AbortSignal,
): Promise<string> {
  let userText = request.prompt;
  if (request.parts?.length) {
    const text = request.parts
      .filter((part): part is { text: string } => 'text' in part)
      .map((part) => part.text)
      .join('\n');
    const hasInlineData = request.parts.some((part) => 'inlineData' in part);
    if (hasInlineData) {
      throw new Error(
        'Provedor compatível não aceita PDF sem camada de texto; use um provedor Gemini.',
      );
    }
    userText = text;
  }
  if (!userText.trim()) throw new Error('Prompt vazio para o provedor compatível.');

  // Chat Completions com response_format=json_object exige objeto na raiz;
  // schemas com raiz array são embrulhados e desembrulhados na resposta.
  const normalizedSchema = request.jsonSchema ? toJsonSchema(request.jsonSchema) : null;
  const isArrayRoot =
    Boolean(normalizedSchema) &&
    typeof normalizedSchema === 'object' &&
    (normalizedSchema as Record<string, unknown>).type === 'array';
  const effectiveSchema = isArrayRoot
    ? { type: 'object', properties: { items: normalizedSchema }, required: ['items'] }
    : normalizedSchema;

  const systemPrompt = [
    request.systemInstruction,
    effectiveSchema
      ? `Responda somente com JSON válido, conforme este schema: ${JSON.stringify(effectiveSchema)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const body: Record<string, unknown> = {
    model: provider.model || DEFAULT_MODEL,
    messages: [
      ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
      { role: 'user', content: userText },
    ],
    temperature: 0,
  };
  if (request.jsonSchema) body.response_format = { type: 'json_object' };
  if (request.maxOutputTokens) body.max_tokens = request.maxOutputTokens;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  // Provedores/router sem chave (ex.: Ollama local, Omniroute sem auth) não
  // enviam Authorization; apenas provedores com chave configurada usam Bearer.
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const response = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
    // Nunca segue redirects: uma origem allowlistada não pode redirecionar o
    // POST (e seu payload) para um serviço interno.
    redirect: 'error',
  });
  if (!response.ok) {
    const detail = await readUpstreamError(response, [apiKey]);
    throw new Error(`Provedor respondeu HTTP ${response.status}.${detail ? ` ${detail}` : ''}`);
  }

  const payload = (await response.json()) as {
    choices?: { message?: { content?: unknown } }[];
  };
  const content = payload.choices?.[0]?.message?.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
        : '';
  if (!text.trim()) throw new Error('Provedor retornou resposta vazia.');
  if (isArrayRoot) {
    try {
      const parsed = JSON.parse(text) as { items?: unknown };
      if (!Array.isArray(parsed) && Array.isArray(parsed.items)) {
        return JSON.stringify(parsed.items);
      }
    } catch {
      // Mantém o texto original para o parser existente reportar o erro.
    }
  }
  return text;
}

interface UnhealthyProvider {
  failedAt: number;
  until: number;
}

/** Provedores que falharam nas tentativas recentes, com janela de half-open. */
const unhealthyProviders = new Map<string, UnhealthyProvider>();

/** Marca um provedor como indisponível temporariamente (health-aware). */
function markProviderUnhealthy(slug: string): void {
  const now = Date.now();
  unhealthyProviders.set(slug, {
    failedAt: now,
    until: now + PROVIDER_UNHEALTHY_FOR_MS,
  });
}

/** Remove quarentena após sucesso: o provedor voltou a responder. */
function markProviderHealthy(slug: string): void {
  unhealthyProviders.delete(slug);
}

/** Remove a quarentena de provedores cujo tempo já expirou. */
function clearExpiredUnhealthy(): void {
  const now = Date.now();
  for (const [slug, state] of unhealthyProviders) {
    if (state.until <= now) unhealthyProviders.delete(slug);
  }
}

function isProviderUnhealthy(slug: string): boolean {
  const state = unhealthyProviders.get(slug);
  return Boolean(state && state.until > Date.now());
}

function isProviderHalfOpen(slug: string): boolean {
  const state = unhealthyProviders.get(slug);
  return Boolean(
    state && state.until > Date.now() && Date.now() - state.failedAt >= PROVIDER_HALF_OPEN_AFTER_MS,
  );
}

/** Limpa a quarentena em memória; uso restrito a testes e reinício controlado. */
export function resetProviderHealthForTests(): void {
  unhealthyProviders.clear();
}

async function callProvider(
  provider: AiProviderItem,
  request: AiGenerationRequest,
): Promise<string> {
  const apiKey = resolveProviderApiKey(provider);
  // Provedores/router sem chave (ex.: Ollama local, Omniroute sem auth) não
  // exigem apiKey; apenas provedores que a exigem lançam erro quando ausente.
  if (!apiKey && !PROVIDER_PRESETS_WITHOUT_KEY.has(provider.preset ?? '')) {
    throw new Error('Chave não configurada para este provedor.');
  }

  const controller = new AbortController();
  const onCancel = () => controller.abort();
  request.signal?.addEventListener('abort', onCancel, { once: true });
  // O timeout declarado pela chamada vence o timeout padrão do provedor para
  // operações internas em lote (extração de PDF): o admin configura o padrão do
  // provedor, não um veto a um teto explícito maior. O teto global continua
  // valendo. Sem declaração, o timeout do provedor é o limite.
  const callTimeout =
    request.timeoutMs !== undefined
      ? Math.min(request.timeoutMs, MAX_PROVIDER_TIMEOUT_MS)
      : provider.timeoutMs || DEFAULT_TIMEOUT_MS;
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, callTimeout);
  try {
    if (provider.kind === 'gemini') {
      return await callGemini(provider, apiKey as string, request, controller.signal);
    }
    // Revalida na chamada: uma linha alterada diretamente no banco não pode virar SSRF.
    if (
      provider.kind === 'openai_compatible' &&
      provider.baseUrl &&
      isAllowedBaseUrl(provider.baseUrl)
    ) {
      return await callOpenAiCompatible(provider, apiKey ?? '', request, controller.signal);
    }
    throw new Error('Configuração de provedor inválida.');
  } catch (error) {
    if (request.signal?.aborted || error instanceof AiRequestCancelledError) {
      throw new AiRequestCancelledError();
    }
    // Timeout do próprio roteador é diferente de erro do provedor: registre os
    // limites que produziram o aborto para diagnosticar lentidão sem ambiguidade.
    if (timedOut) {
      markProviderUnhealthy(provider.slug);
      throw new Error(
        `Timeout local de ${callTimeout} ms (provedor=${provider.timeoutMs || DEFAULT_TIMEOUT_MS} ms, chamada=${request.timeoutMs ?? 'padrão'} ms, tipo=${provider.kind}).`,
      );
    }
    // Apenas falhas transitórias entram em quarentena: erro de configuração ou
    // de schema não melhora com tempo e não deve bloquear o provedor por minutos.
    if (isRetryableAiError(error)) {
      markProviderUnhealthy(provider.slug);
    }
    throw new Error(errorMessage(error, 'Falha na chamada do provedor.', apiKey ? [apiKey] : []));
  } finally {
    clearTimeout(timeout);
    request.signal?.removeEventListener('abort', onCancel);
  }
}

/**
 * Tenta cada provedor elegível uma vez; falha transitória avança para o próximo.
 * Circuit breaker: provedores em quarentena são pulados, um provedor que volta a
 * responder sai da quarentena e, se todos estiverem doentes, a chamada falha
 * rápido em vez de repetir a varredura completa. O log de tentativas permite ao
 * chamador auditar o consumo sem expor chaves. Filtro por aplicação: quando
 * informado, considera somente provedores que atendem aquela aplicação (ou que
 * não restringem aplicações).
 */
export async function generateWithFallback(
  request: AiGenerationRequest,
): Promise<AiGenerationResult> {
  if (request.signal?.aborted) throw new AiRequestCancelledError();
  clearExpiredUnhealthy();
  const needsInlinePdf = Boolean(request.parts?.some((part) => 'inlineData' in part));
  const application = request.application ? String(request.application).toLowerCase() : null;
  const allProviders = await resolveAiProviders();
  const skipped = describeSkippedProviders(allProviders, application, needsInlinePdf);
  let eligible = orderAiProviders(allProviders).filter(
    (provider) => !needsInlinePdf || provider.kind === 'gemini',
  );
  // Filtro por aplicação: respeita provedores que declaram aplicações específicas.
  if (application) {
    eligible = eligible.filter(
      (provider) =>
        !provider.applications ||
        provider.applications.length === 0 ||
        provider.applications.includes(application),
    );
  }
  const attemptLog: AiGenerationAttempt[] = [];
  const healthy: AiProviderItem[] = [];
  const halfOpen: AiProviderItem[] = [];
  for (const provider of eligible) {
    if (isProviderUnhealthy(provider.slug)) {
      attemptLog.push({
        provider: provider.slug,
        model: provider.model,
        outcome: 'skipped_unhealthy',
      });
      if (isProviderHalfOpen(provider.slug)) halfOpen.push(provider);
      continue;
    }
    healthy.push(provider);
  }

  // Com todos em quarentena, tenta ao menos uma sonda de recuperação:
  // primeiro um provedor half-open (quarentena expirando), senão o primeiro
  // provedor elegível mesmo em quarentena — nunca mais de uma chamada
  // por requisição nesse estado.
  const providers =
    healthy.length > 0
      ? healthy.slice(0, MAX_FALLBACK_ATTEMPTS)
      : halfOpen.length > 0
        ? halfOpen.slice(0, 1)
        : eligible.slice(0, 1);
  if (providers.length === 0) {
    if (eligible.length === 0) {
      logRouterFailure('nenhum provedor elegível', request, attemptLog, skipped);
      throw new Error(
        needsInlinePdf
          ? 'Nenhum provedor habilitado aceita PDF sem camada de texto; configure um provedor Gemini.'
          : 'Nenhum provedor de IA habilitado com chave configurada.',
      );
    }
    // Cancelamento tem prioridade sobre o fast-fail: o chamador precisa distinguir
    // "usuário desistiu" de "provedores indisponíveis" para não marcar falha falsa.
    if (request.signal?.aborted) throw new AiRequestCancelledError();
    logRouterFailure('todos os provedores em quarentena', request, attemptLog, skipped);
    throw new AiRouterError(
      'Todos os provedores elegíveis estão temporariamente em quarentena após falhas recentes. Aguarde alguns minutos ou revise a configuração dos provedores.',
      attemptLog,
    );
  }

  let lastError = 'Nenhum provedor respondeu.';
  for (let index = 0; index < providers.length; index += 1) {
    if (request.signal?.aborted) throw new AiRequestCancelledError();
    const provider = providers[index];
    if (!provider) continue;
    const startedAt = Date.now();
    try {
      const text = await callProvider(provider, request);
      markProviderHealthy(provider.slug);
      attemptLog.push({
        provider: provider.slug,
        model: provider.model,
        outcome: 'ok',
        latencyMs: Date.now() - startedAt,
      });
      return {
        text,
        provider: provider.slug,
        model: provider.model,
        latencyMs: Date.now() - startedAt,
        attempts: index + 1,
        attemptLog,
      };
    } catch (error) {
      if (error instanceof AiRequestCancelledError) throw error;
      lastError = errorMessage(error);
      const latencyMs = Date.now() - startedAt;
      attemptLog.push({
        provider: provider.slug,
        model: provider.model,
        outcome: 'failed',
        error: lastError,
        latencyMs,
        retryable: isRetryableAiError(error),
      });
      console.error(
        `ai/router: provedor ${provider.slug} (${provider.model}) falhou após ${latencyMs}ms: ${lastError}`,
      );
    }
  }
  logRouterFailure('todos os provedores falharam', request, attemptLog, skipped);
  throw new AiRouterError(
    `Todos os provedores de IA falharam. Último erro: ${lastError}`,
    attemptLog,
  );
}

/**
 * Teste administrativo: uma chamada mínima e compatível com qualquer provedor.
 * Sem JSON schema, `response_format` ou limite artificial de tokens — modelos
 * com "thinking" e roteadores compatíveis com OpenAI rejeitavam a sonda antiga.
 */
export async function testAiProvider(id: string): Promise<AiProviderTestResult> {
  const provider = await getPostgresServerRepositories().aiProviders.findById(id);
  if (!provider) throw new Error('Provedor não encontrado.');
  const providerSlug = provider.slug;
  const providerModel = provider.model;

  const startedAt = Date.now();
  try {
    const result = await callProvider(provider, { prompt: 'Responda somente com OK.' });
    if (!result.trim()) {
      throw new Error(
        'O provedor respondeu sem texto no teste de conexão. Verifique o modelo configurado.',
      );
    }
    const latencyMs = Date.now() - startedAt;
    await pgRecordAiProviderTest(id, 'ok', latencyMs, null);
    return { ok: true, provider: providerSlug, model: providerModel, latencyMs };
  } catch (error) {
    const message = errorMessage(error);
    const latencyMs = Date.now() - startedAt;
    await pgRecordAiProviderTest(id, 'error', latencyMs, message);
    return {
      ok: false,
      provider: providerSlug,
      model: providerModel,
      latencyMs,
      error: message,
    };
  }
}

const MODEL_NAME_PATTERN = /^[A-Za-z0-9._:/-]{2,120}$/;
const DISCOVERY_TIMEOUT_MS = 8_000;
const DISCOVERY_MAX_CHARS = 2_000_000;

function parseDiscoveredModels(payload: unknown): string[] {
  const body = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const candidates = Array.isArray(body.models)
    ? body.models
    : Array.isArray(body.data)
      ? body.data
      : Array.isArray(payload)
        ? payload
        : [];
  const ids = candidates
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      if (!entry || typeof entry !== 'object') return '';
      const item = entry as Record<string, unknown>;
      return typeof item.id === 'string' ? item.id : typeof item.name === 'string' ? item.name : '';
    })
    .map((id) => id.replace(/^models\//, '').trim())
    .filter((id) => MODEL_NAME_PATTERN.test(id));
  return [...new Set(ids)].slice(0, 80);
}

/**
 * Descoberta de modelos feita no servidor. Com `providerId`, a credencial e a
 * configuração vêm do registro cifrado — nunca do cliente — e `secretRef` legado
 * não é usado. Nunca grava, loga ou devolve a chave; a origem é revalidada
 * novamente contra a allowlist anti-SSRF antes do fetch.
 */
export async function discoverProviderModels(raw: unknown): Promise<AiProviderModelsResult> {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const providerId = String(data.providerId ?? '').trim();
  let savedProvider: ProviderWithKey | null = null;
  if (providerId) {
    savedProvider = await getPostgresServerRepositories().aiProviders.findById(providerId);
    if (!savedProvider) throw new Error('Provedor não encontrado.');
    if (String(data.apiKey ?? '').trim()) {
      throw new Error(
        'Ao buscar modelos de um provedor salvo, a chave cifrada gravada é usada. Salve a nova chave antes de testá-la.',
      );
    }
  }

  // Com providerId, tipo/preset/URL gravados são a única fonte: uma URL enviada
  // pelo cliente não pode redirecionar a chave salva para outra origem.
  const kind = savedProvider ? savedProvider.kind : (String(data.kind ?? '') as AiProviderKind);
  if (kind !== 'gemini' && kind !== 'openai_compatible') {
    throw new Error('Tipo de provedor inválido.');
  }
  const presetRaw = savedProvider ? (savedProvider.preset ?? '') : String(data.preset ?? '');
  const preset = presetRaw ? getProviderPreset(presetRaw) : undefined;
  if (presetRaw && !preset) {
    throw new Error('Preset de provedor inválido.');
  }
  const apiKey = savedProvider
    ? (resolveProviderApiKey(savedProvider) ?? '')
    : String(data.apiKey ?? '').trim();
  if (apiKey) {
    if (apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
      throw new Error('Chave de API inválida.');
    }
  } else if (preset ? preset.requiresApiKey : true) {
    throw new Error(
      savedProvider
        ? 'Este provedor não tem chave cifrada salva. Cole a chave, salve o provedor e tente novamente; o secretRef legado não é usado na descoberta.'
        : 'Informe a chave de API para este provedor.',
    );
  }

  let source: string;
  let headers: Record<string, string>;
  if (kind === 'gemini') {
    source = 'https://generativelanguage.googleapis.com/v1beta/models';
    headers = { 'x-goog-api-key': apiKey, Accept: 'application/json' };
  } else {
    // Mesma regra de normalizeProviderInput: linha sem URL herda a do preset.
    const baseUrl = String(
      savedProvider ? (savedProvider.baseUrl ?? preset?.baseUrl ?? '') : (data.baseUrl ?? ''),
    )
      .trim()
      .replace(/\/+$/, '');
    if (!isAllowedBaseUrl(baseUrl)) {
      throw new Error(
        'URL base não autorizada. Use uma origem HTTPS pública, Ollama local ou uma URL de loopback cadastrada em AI_PROVIDER_LOCAL_BASE_URLS.',
      );
    }
    source = `${baseUrl}/models`;
    headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);
  try {
    const response = await fetch(source, {
      headers,
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'error',
    });
    if (!response.ok) throw new Error(`A API respondeu HTTP ${response.status}.`);
    const body = await response.text();
    // Nunca corte o JSON antes de parsear: catálogos grandes (ex.: agregadores)
    // geravam "Unterminated string" em vez de uma falha compreensível.
    if (body.length > DISCOVERY_MAX_CHARS) {
      throw new Error('A API retornou uma lista de modelos muito grande.');
    }
    const models = parseDiscoveredModels(JSON.parse(body) as unknown);
    if (models.length === 0) throw new Error('A API não retornou modelos disponíveis.');
    return { models, source: redactSecrets(source, [apiKey]) };
  } catch (error) {
    throw new Error(errorMessage(error, 'Não foi possível buscar os modelos.', [apiKey]));
  } finally {
    clearTimeout(timeout);
  }
}
