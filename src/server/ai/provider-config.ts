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
    label: 'Ollama local',
    value: 'http://127.0.0.1:11434/v1',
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

export function isAllowedBaseUrl(value: unknown): boolean {
  return typeof value === 'string' && ALLOWED_BASE_URLS.has(value.trim().replace(/\/+$/, ''));
}

/** Remove qualquer segredo conhecido antes de logar ou devolver mensagens ao cliente. */
export function redactSecrets(message: string): string {
  let clean = message;
  for (const name of Object.keys(process.env)) {
    if (!SECRET_NAME_PATTERN.test(name)) continue;
    const secret = process.env[name];
    if (secret && secret.trim().length >= 4) {
      clean = clean.split(secret).join('[REDACTED]');
    }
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

export function isAllowedSecretRef(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value === 'GEMINI_API_KEY') return true;
  return /^AI_PROVIDER_[A-Z0-9_]{2,47}$/.test(value);
}

export function resolveProviderSecret(secretRef: string): string | undefined {
  if (!isAllowedSecretRef(secretRef)) return undefined;
  const value = process.env[secretRef];
  return value && value.trim() ? value : undefined;
}

/** Normaliza e valida o payload administrativo; nunca recebe nem devolve chave de API. */
export function normalizeProviderInput(raw: unknown): AiProviderMutation {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dados do provedor inválidos.');
  }
  const input = raw as Record<string, unknown>;

  const slug = text(input.slug, '', 2, 40).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) {
    throw new Error('Identificador deve usar apenas letras minúsculas, números e hífen.');
  }

  const kindRaw = String(input.kind ?? 'gemini');
  if (!PROVIDER_KINDS.has(kindRaw)) {
    throw new Error('Tipo de provedor inválido.');
  }
  const kind = kindRaw as AiProviderKind;

  const tierRaw = String(input.tier ?? 'free');
  if (!PROVIDER_TIERS.has(tierRaw)) {
    throw new Error('Categoria de plano inválida.');
  }
  const tier = tierRaw as AiProviderTier;

  const baseUrl = String(input.baseUrl ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (kind === 'openai_compatible' && !ALLOWED_BASE_URLS.has(baseUrl)) {
    throw new Error('URL base não autorizada. Escolha uma origem da lista permitida.');
  }
  if (kind === 'gemini' && baseUrl) {
    throw new Error('Provedores Gemini não aceitam URL base personalizada.');
  }

  const secretRef = text(input.secretRef, '', 2, 60);
  if (!isAllowedSecretRef(secretRef)) {
    throw new Error(
      'Variável de chave inválida: use GEMINI_API_KEY ou AI_PROVIDER_<NOME>_API_KEY.',
    );
  }

  const model = text(input.model, '', 2, 120);
  if (!/^[A-Za-z0-9._:/-]{2,120}$/.test(model)) {
    throw new Error(
      'Modelo inválido: use letras, números, ponto, hífen, underscore, barra ou dois-pontos.',
    );
  }

  return {
    slug,
    displayName: text(input.displayName, '', 2, 80),
    kind,
    model,
    baseUrl: baseUrl || null,
    secretRef,
    tier,
    priority: clampInt(input.priority, 0, 0, 9999),
    enabled: input.enabled === undefined ? true : Boolean(input.enabled),
    isRouter: Boolean(input.isRouter),
    timeoutMs: clampInt(input.timeoutMs, 20000, 2000, 120000),
    maxOutputTokens: clampInt(input.maxOutputTokens, 16384, 16, 65536),
  };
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
