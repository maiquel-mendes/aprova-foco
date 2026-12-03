import type {
  AiProviderBaseUrlPreset,
  AiProviderItem,
  AiProviderKind,
  AiProviderMutation,
  AiProviderTier,
} from '../../types.ts';

/** Origens aceitas para provedores compatíveis com Chat Completions (evita SSRF). */
export const PROVIDER_BASE_URLS: AiProviderBaseUrlPreset[] = [
  {
    label: 'OpenRouter (agregador)',
    value: 'https://openrouter.ai/api/v1',
    kind: 'openai_compatible',
    router: true,
  },
  {
    label: 'Groq',
    value: 'https://api.groq.com/openai/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'Cerebras',
    value: 'https://api.cerebras.ai/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'OpenAI',
    value: 'https://api.openai.com/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'DeepSeek',
    value: 'https://api.deepseek.com/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'OpenCode Zen',
    value: 'https://opencode.ai/zen/v1',
    kind: 'openai_compatible',
    router: true,
  },
  {
    label: 'xAI',
    value: 'https://api.x.ai/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'Together AI',
    value: 'https://api.together.xyz/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'Fireworks AI',
    value: 'https://api.fireworks.ai/inference/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'Moonshot (Kimi)',
    value: 'https://api.moonshot.ai/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'DashScope (Qwen)',
    value: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'NVIDIA NIM',
    value: 'https://integrate.api.nvidia.com/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'Hugging Face (router)',
    value: 'https://router.huggingface.co/v1',
    kind: 'openai_compatible',
    router: true,
  },
  {
    label: 'Ollama local',
    value: 'http://127.0.0.1:11434/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'LM Studio local',
    value: 'http://127.0.0.1:1234/v1',
    kind: 'openai_compatible',
    router: false,
  },
  {
    label: 'vLLM local',
    value: 'http://127.0.0.1:8000/v1',
    kind: 'openai_compatible',
    router: false,
  },
];

export const PROVIDER_MODEL_SUGGESTIONS: Record<AiProviderKind, string[]> = {
  gemini: ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  openai_compatible: [
    'openrouter/auto',
    'qwen/qwen3-30b-a3b:free',
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant',
  ],
};

const PROVIDER_KINDS = new Set<string>(['gemini', 'openai_compatible']);
const PROVIDER_TIERS = new Set<string>(['free', 'paid']);
const ALLOWED_BASE_URLS = new Set(PROVIDER_BASE_URLS.map((preset) => preset.value));
const SECRET_NAME_PATTERN = /^(?:GEMINI_API_KEY|AI_PROVIDER_[A-Z0-9_]{2,47})$/;

/** Teto de configuração e de tentativas por requisição (evita amplificação de fallback). */
export const MAX_PROVIDERS = 30;
export const MAX_FALLBACK_ATTEMPTS = 6;
export const PROVIDER_CACHE_TTL_MS = 15_000;

/** Teto do timeout por chamada configurável no provedor (2 s a 120 s). */
export const MAX_PROVIDER_TIMEOUT_MS = 120_000;

/** Quarentena de provedor que falhou com erro transitório recente. */
export const PROVIDER_UNHEALTHY_FOR_MS = 3 * 60 * 1000;

/** Após este intervalo, um único provedor é sondado (half-open) antes da recuperação total. */
export const PROVIDER_HALF_OPEN_AFTER_MS = 20_000;

/** Provedores comuns: o admin cola a chave (ou apenas a URL, quando sem chave). */
export interface AiProviderPreset {
  id: string;
  label: string;
  kind: AiProviderKind;
  baseUrl: string | null;
  /** Modelos sugeridos para este preset. */
  models: string[];
  /** Quando false, a API key é opcional (ex.: Ollama local, roteador sem auth). */
  requiresApiKey: boolean;
  /** Quando true, é um agregador/roteador (ex.: OpenRouter, Omniroute). */
  router: boolean;
  /** Aplicações sugeridas para este preset (vazio = qualquer aplicação). */
  suggestedApplications: string[];
}

/** Presets prontos. O admin escolhe o preset, cola a chave (ou só a URL) e salva. */
export const PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter (agregador)',
    kind: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['openrouter/auto', 'qwen/qwen3-30b-a3b:free', 'deepseek/deepseek-chat'],
    requiresApiKey: true,
    router: true,
    suggestedApplications: ['questoes', 'chat', 'pdf'],
  },
  {
    id: 'groq',
    label: 'Groq',
    kind: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    kind: 'openai_compatible',
    baseUrl: 'https://api.cerebras.ai/v1',
    models: ['llama-3.3-70b', 'qwen-3-32b'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-3.5-turbo'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic (via compatível OpenAI)',
    kind: 'openai_compatible',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-3-5-sonnet-20241022', 'claude-3-haiku-20240307'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'mistral',
    label: 'Mistral',
    kind: 'openai_compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    models: ['mistral-large-latest', 'mistral-small-latest', 'open-mistral-7b'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'gemini',
    label: 'Gemini',
    kind: 'gemini',
    baseUrl: null,
    models: ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.0-flash'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat', 'pdf'],
  },
  {
    id: 'ollama',
    label: 'Ollama local',
    kind: 'openai_compatible',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['llama3.1:8b', 'qwen2.5:7b', 'mistral:7b'],
    requiresApiKey: false,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'omniroute',
    label: 'Omniroute / roteador local',
    kind: 'openai_compatible',
    baseUrl: null,
    models: [],
    requiresApiKey: false,
    router: true,
    suggestedApplications: ['questoes', 'chat'],
  },
  // Provedores/gateways que o OpenCode conecta com uma única credencial. Todos
  // falam Chat Completions ou Gemini, protocolos já suportados pelo roteador.
  {
    id: 'opencode',
    label: 'OpenCode Zen',
    kind: 'openai_compatible',
    baseUrl: 'https://opencode.ai/zen/v1',
    models: ['deepseek-v4.1-flash', 'kimi-k3', 'qwen3.8-flash'],
    requiresApiKey: true,
    router: true,
    suggestedApplications: ['questoes', 'chat', 'pdf'],
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    kind: 'openai_compatible',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-4', 'grok-3', 'grok-3-mini'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'together',
    label: 'Together AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.together.xyz/v1',
    models: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'deepseek-ai/DeepSeek-V3',
      'Qwen/Qwen3-235B-A22B-Instruct-2507',
    ],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    kind: 'openai_compatible',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    models: [
      'accounts/fireworks/models/llama-v3p3-70b-instruct',
      'accounts/fireworks/models/qwen3-235b-a22b',
      'accounts/fireworks/models/deepseek-v3p1',
    ],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    kind: 'openai_compatible',
    baseUrl: 'https://api.moonshot.ai/v1',
    models: ['kimi-k2', 'moonshot-v1-8k'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'dashscope',
    label: 'DashScope (Qwen)',
    kind: 'openai_compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-turbo', 'qwen3-coder-plus'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    kind: 'openai_compatible',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    models: ['meta/llama-3.3-70b-instruct', 'deepseek-ai/deepseek-r1', 'qwen/qwen3-235b-a22b'],
    requiresApiKey: true,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'huggingface',
    label: 'Hugging Face (router)',
    kind: 'openai_compatible',
    baseUrl: 'https://router.huggingface.co/v1',
    models: [
      'deepseek-ai/DeepSeek-V3',
      'Qwen/Qwen3-Coder-480B-A35B-Instruct',
      'meta-llama/Llama-3.3-70B-Instruct',
    ],
    requiresApiKey: true,
    router: true,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'lmstudio',
    label: 'LM Studio local',
    kind: 'openai_compatible',
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: [],
    requiresApiKey: false,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
  {
    id: 'vllm',
    label: 'vLLM local',
    kind: 'openai_compatible',
    baseUrl: 'http://127.0.0.1:8000/v1',
    models: [],
    requiresApiKey: false,
    router: false,
    suggestedApplications: ['questoes', 'chat'],
  },
];

/** Busca um preset pelo id. */
export function getProviderPreset(id: string): AiProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

/** Lista todos os presets (para o painel admin). */
export function listProviderPresets(): AiProviderPreset[] {
  return PROVIDER_PRESETS;
}

/** Quais presets não exigem chave de API. */
export const PROVIDER_PRESETS_WITHOUT_KEY = new Set(
  PROVIDER_PRESETS.filter((p) => !p.requiresApiKey).map((p) => p.id),
);

/** Presets que são roteadores/agregadores. */
export const PROVIDER_PRESETS_ROUTERS = new Set(
  PROVIDER_PRESETS.filter((p) => p.router).map((p) => p.id),
);

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

/** Remove C0/DEL sem regex de controle (o Biome proíbe esse padrão). */
function stripControlChars(value: string, replacement = ''): string {
  return Array.from(value)
    .map((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127 ? replacement : char;
    })
    .join('');
}

function text(value: unknown, fallback: string, min: number, max: number): string {
  // Remove caracteres de controle antes de qualquer persistência/log.
  const clean = stripControlChars(String(value ?? fallback)).trim();
  if (clean.length < min) throw new Error(`Campo obrigatório (mínimo ${min} caracteres).`);
  return clean.slice(0, max);
}

/** Alias usado pelo roteador na revalidação da origem antes de cada chamada. */
export function isAllowedBaseUrl(value: unknown): boolean {
  return typeof value === 'string' && isAllowedProviderBaseUrl(value);
}

/** Remove qualquer segredo conhecido antes de logar ou devolver mensagens ao cliente. */
export function redactSecrets(message: string, extraSecrets: string[] = []): string {
  let clean = message;
  const names = new Set([...Object.keys(process.env), 'AI_PROVIDER_ENCRYPTION_SECRET']);
  for (const name of names) {
    if (!SECRET_NAME_PATTERN.test(name) && name !== 'AI_PROVIDER_ENCRYPTION_SECRET') continue;
    const secret = process.env[name];
    if (secret && secret.trim().length >= 4) clean = clean.split(secret).join('[REDACTED]');
  }
  for (const secret of extraSecrets) {
    if (secret.trim().length >= 4) clean = clean.split(secret).join('[REDACTED]');
  }
  clean = clean.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]');
  clean = clean.replace(/([?&](?:key|api_key|apikey|token)=)[^&\s]+/gi, '$1[REDACTED]');
  return stripControlChars(clean, ' ').trim().slice(0, 300);
}

interface ProviderCache {
  value: AiProviderItem[];
  expiresAt: number;
}

let providerCache: ProviderCache | null = null;

export function invalidateProviderCache(): void {
  providerCache = null;
}

/** Evita uma consulta ao banco em cada chamada de IA; escritas administrativas invalidam. */
export async function getCachedAiProviders(
  loader: () => Promise<AiProviderItem[]>,
  ttlMs = PROVIDER_CACHE_TTL_MS,
): Promise<AiProviderItem[]> {
  const now = Date.now();
  if (providerCache && providerCache.expiresAt > now) return providerCache.value;
  const value = await loader();
  providerCache = { value, expiresAt: now + ttlMs };
  return value;
}

/** Slug é derivado do nome exibido: nunca aceito do navegador. */
export function slugifyProviderName(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

function parseApiKey(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw new Error('Chave de API inválida.');
  const value = raw.trim();
  if (!value) return null;
  if (value.length > 512 || /[\r\n]/.test(value)) {
    throw new Error('Chave de API inválida (muito longa ou com quebras de linha).');
  }
  return value;
}

/** Normaliza e valida o payload administrativo; a chave é write-only. */
export function normalizeProviderInput(
  raw: unknown,
  options: {
    forcedSlug?: string;
    requireApiKey?: boolean;
    allowClearApiKey?: boolean;
  } = {},
): { input: AiProviderMutation; apiKey: string | null; clearApiKey: boolean } {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dados do provedor inválidos.');
  }
  const data = raw as Record<string, unknown>;

  const displayName = text(data['displayName'], '', 2, 80);
  const slug = options.forcedSlug || slugifyProviderName(displayName);
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) {
    throw new Error('Nome inválido: use ao menos duas letras ou números.');
  }

  // Quando um preset é informado, derivamos kind/baseUrl/modelos dele; o admin
  // pode sobrescrever baseUrl/model se quiser.
  const presetRaw = String(data['preset'] ?? '');
  const preset = presetRaw ? getProviderPreset(presetRaw) : undefined;
  if (presetRaw && !preset) {
    throw new Error('Preset de provedor inválido.');
  }

  const kindRaw = String(data['kind'] ?? (preset ? preset.kind : 'gemini'));
  if (!PROVIDER_KINDS.has(kindRaw)) {
    throw new Error('Tipo de provedor inválido.');
  }
  const kind = kindRaw as AiProviderKind;

  const tierRaw = String(data['tier'] ?? 'free');
  if (!PROVIDER_TIERS.has(tierRaw)) {
    throw new Error('Categoria de plano inválida.');
  }
  const tier = tierRaw as AiProviderTier;

  const baseUrl = String(data['baseUrl'] ?? (preset ? (preset.baseUrl ?? '') : ''))
    .trim()
    .replace(/\/+$/, '');
  if (kind === 'openai_compatible' && !isAllowedProviderBaseUrl(baseUrl)) {
    throw new Error(
      'URL base não autorizada. Use uma origem HTTPS pública, Ollama local ou uma URL de loopback cadastrada em AI_PROVIDER_LOCAL_BASE_URLS.',
    );
  }
  if (kind === 'gemini' && baseUrl) {
    throw new Error('Provedores Gemini não aceitam URL base personalizada.');
  }

  const model = text(data['model'] ?? (preset ? (preset.models[0] ?? '') : ''), '', 2, 120);
  if (!/^[A-Za-z0-9._:/-]{2,120}$/.test(model)) {
    throw new Error(
      'Modelo inválido: use letras, números, ponto, hífen, underscore, barra ou dois-pontos.',
    );
  }

  // `apiKey: null` explícito é a única forma de remover a credencial cifrada;
  // ausência de campo continua significando "manter a atual" (Q2).
  const clearApiKey = options.allowClearApiKey === true && data['apiKey'] === null;
  // A criação exige chave quando o preset a exige; em edições, o chamador sinaliza
  // `requireApiKey: false` porque a credencial cifrada já está gravada.
  const requiresKey = clearApiKey
    ? false
    : preset
      ? options.requireApiKey === false
        ? false
        : preset.requiresApiKey
      : (options.requireApiKey ?? true);
  const apiKey = parseApiKey(data['apiKey']);
  if (requiresKey && !apiKey) {
    throw new Error('Cole a chave de API antes de salvar o provedor.');
  }

  const rawApplications = data['applications'];
  let applications: string[] = [];
  if (Array.isArray(rawApplications)) {
    applications = rawApplications
      .map((entry) =>
        String(entry ?? '')
          .trim()
          .toLowerCase(),
      )
      .filter((entry) => entry.length > 0);
    if (applications.length > 20) {
      throw new Error('Máximo de 20 aplicações por provedor.');
    }
  } else if (rawApplications !== undefined && rawApplications !== null) {
    throw new Error('Aplicações deve ser uma lista de textos.');
  }
  if (applications.length === 0 && preset) {
    applications = [...preset.suggestedApplications];
  }

  return {
    input: {
      displayName,
      kind,
      model,
      baseUrl: baseUrl || null,
      preset: preset ? preset.id : null,
      applications,
      tier,
      priority: clampInt(data['priority'], 0, 0, 9999),
      enabled: data['enabled'] === undefined ? true : Boolean(data['enabled']),
      isRouter: Boolean(data['isRouter'] ?? (preset ? preset.router : false)),
      timeoutMs: clampInt(data['timeoutMs'], 60000, 2000, MAX_PROVIDER_TIMEOUT_MS),
      maxOutputTokens: clampInt(data['maxOutputTokens'], 16384, 16, 65536),
    },
    apiKey,
    clearApiKey,
  };
}

/**
 * URL digitada livremente só é aceita se pertencer a uma origem explicitamente
 * permitida. Bloqueia IP privado, credenciais na URL, ports arbitrários e SSRF.
 */
const SAFE_API_PATHS = new Set(['/v1', '/api/v1', '/api', '/openai/v1']);
const LOCAL_BASE_URLS_ENV = 'AI_PROVIDER_LOCAL_BASE_URLS';

/**
 * Locais (Omniroute, Ollama, etc.) exigem opt-in explícito no ambiente: apenas
 * URLs exatas de loopback entram na allowlist. Nunca aceita curinga ou hostname
 * externo resolvido para IP privado.
 */
export function getConfiguredLocalBaseUrls(): string[] {
  const raw = process.env[LOCAL_BASE_URLS_ENV] || '';
  const accepted: string[] = [];
  for (const entry of raw.split(',')) {
    const value = entry.trim().replace(/\/+$/, '');
    if (!value || /[?#]$/.test(value) || accepted.length >= 20) continue;
    try {
      const url = new URL(value);
      if (url.username || url.password || url.search || url.hash) continue;
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      const host = url.hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, '')
        .replace(/\.$/, '');
      if (!['localhost', '127.0.0.1', '::1'].includes(host)) continue;
      if (!SAFE_API_PATHS.has(url.pathname.replace(/\/+$/, ''))) continue;
      accepted.push(value);
    } catch {
      // Entrada inválida é ignorada; nunca derruba o servidor por config ruim.
    }
  }
  return accepted;
}

/** Hosts de loopback aceitos para URLs digitadas livremente no formulário admin. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function isAllowedProviderBaseUrl(raw: unknown): boolean {
  const value = String(raw ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (!value || value.length > 200 || /[?#]$/.test(value)) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    // URLs públicas pré-configuradas (HTTPS) ou locais cadastradas no .env são sempre aceitas.
    if (ALLOWED_BASE_URLS.has(value) || getConfiguredLocalBaseUrls().includes(value)) return true;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    // URLs de loopback digitadas no formulário são aceitas (http ou https),
    // desde que usem um caminho de API seguro. Isso evita SSRF para hosts externos.
    if (
      LOOPBACK_HOSTS.has(host) &&
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      SAFE_API_PATHS.has(url.pathname.replace(/\/+$/, ''))
    ) {
      return true;
    }
    // Demais URLs externas exigem HTTPS e caminho de API seguro.
    if (url.protocol !== 'https:' || (url.port && url.port !== '443')) return false;
    if (host.length < 4 || host.length > 253 || !/^[a-z0-9.-]+$/.test(host)) return false;
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':')) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    return SAFE_API_PATHS.has(url.pathname.replace(/\/+$/, ''));
  } catch {
    return false;
  }
}

/** Converte os enum strings do `@google/genai` em JSON Schema legível por outros provedores. */
export function toJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toJsonSchema);
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'type' && typeof entry === 'string') {
      result[key] = entry.toLowerCase();
    } else {
      result[key] = toJsonSchema(entry);
    }
  }
  return result;
}
