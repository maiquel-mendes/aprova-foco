import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  providers: [] as any[],
  generateContent: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  Type: {
    OBJECT: 'OBJECT',
    ARRAY: 'ARRAY',
    STRING: 'STRING',
    BOOLEAN: 'BOOLEAN',
    INTEGER: 'INTEGER',
  },
  GoogleGenAI: class {
    models = { generateContent: (...args: any[]) => state.generateContent(...args) };
  },
}));

vi.mock('../../src/server/repositories/PostgresRepository.ts', () => ({
  getPostgresServerRepositories: () => ({
    aiProviders: {
      list: async () => state.providers,
      findById: async (id: string) =>
        state.providers.find((provider) => provider.id === id) || null,
    },
  }),
}));

vi.mock('../../src/server/repositories/postgres.ts', () => ({
  pgRecordAiProviderTest: vi.fn(async () => undefined),
}));

vi.stubEnv('DATABASE_URL', 'postgres://localhost/aprovafoco-test');
vi.stubEnv('GEMINI_API_KEY', 'gemini-secret-abcdefgh');

const { generateWithFallback, orderAiProviders, resolveAiProviders, testAiProvider } = await import(
  '../../src/server/ai/router.ts'
);
const {
  getCachedAiProviders,
  invalidateProviderCache,
  isAllowedBaseUrl,
  isAllowedSecretRef,
  normalizeProviderInput,
  redactSecrets,
} = await import('../../src/server/ai/provider-config.ts');

function provider(overrides: Record<string, unknown> = {}): any {
  return {
    id: `provider-${Math.random().toString(36).slice(2)}`,
    slug: 'gemini-a',
    displayName: 'Gemini A',
    kind: 'gemini',
    model: 'gemini-4-hydrogen',
    baseUrl: null,
    secretRef: 'GEMINI_API_KEY',
    tier: 'free',
    priority: 0,
    enabled: true,
    isRouter: false,
    timeoutMs: 2000,
    maxOutputTokens: 16384,
    configured: true,
    lastTestStatus: 'untested',
    lastTestedAt: null,
    lastTestError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function openAiResponse(text = '{"ok":true}'): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  state.providers = [];
  state.generateContent.mockReset();
  state.fetchMock.mockReset();
  state.fetchMock.mockResolvedValue(openAiResponse());
  vi.stubGlobal('fetch', state.fetchMock);
  invalidateProviderCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  invalidateProviderCache();
});

describe('configuração de provedores', () => {
  it('ordena gratuitos antes de pagos, respeita prioridade e remove inválidos', () => {
    const ordered = orderAiProviders([
      provider({ slug: 'pago', tier: 'paid', priority: 0 }),
      provider({ slug: 'gratuito-b', priority: 5 }),
      provider({ slug: 'gratuito-a', priority: 5 }),
      provider({ slug: 'desligado', enabled: false }),
      provider({ slug: 'sem-chave', configured: false }),
    ]);
    expect(ordered.map((item) => item.slug)).toEqual(['gratuito-a', 'gratuito-b', 'pago']);
  });

  it('aceita apenas refs de segredo permitidos e URLs base allowlistadas', () => {
    expect(isAllowedSecretRef('GEMINI_API_KEY')).toBe(true);
    expect(isAllowedSecretRef('AI_PROVIDER_OPENROUTER_API_KEY')).toBe(true);
    expect(isAllowedSecretRef('process.env.SECRET')).toBe(false);
    expect(isAllowedSecretRef('AI_PROVIDER_x')).toBe(false);

    expect(isAllowedBaseUrl('https://openrouter.ai/api/v1')).toBe(true);
    expect(isAllowedBaseUrl('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isAllowedBaseUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedBaseUrl('https://openrouter.ai/api/v1/../../evil')).toBe(false);
  });

  it('rejeita SSRF, modelo inválido e caracteres de controle', () => {
    expect(() =>
      normalizeProviderInput({
        slug: 'ruim',
        displayName: 'Ruim',
        kind: 'openai_compatible',
        model: 'gpt-4o',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        secretRef: 'AI_PROVIDER_META',
        tier: 'free',
        priority: 0,
        enabled: true,
        isRouter: false,
        timeoutMs: 20000,
        maxOutputTokens: 1000,
      }),
    ).toThrow(/URL base não autorizada/);

    const base = {
      slug: 'valido',
      displayName: 'Válido',
      kind: 'gemini',
      model: 'gemini-4-hydrogen',
      secretRef: 'GEMINI_API_KEY',
      tier: 'free',
      priority: 0,
      enabled: true,
      isRouter: false,
      timeoutMs: 20000,
      maxOutputTokens: 16384,
    };
    expect(() => normalizeProviderInput({ ...base, model: 'modelo com espaço' })).toThrow(
      /Modelo inválido/,
    );
    expect(normalizeProviderInput({ ...base, displayName: 'Nome\u0000Limpo' }).displayName).toBe(
      'NomeLimpo',
    );
  });

  it('redata segredos e tokens em mensagens de erro', () => {
    const message = 'falha com gemini-secret-abcdefgh e Bearer abcdefghijklmnop';
    const redacted = redactSecrets(message);
    expect(redacted).not.toContain('gemini-secret-abcdefgh');
    expect(redacted).toContain('[REDACTED]');
  });

  it('cacheia a configuração e invalida quando solicitado', async () => {
    const loader = vi.fn(async () => [provider()]);
    await getCachedAiProviders(loader, 60_000);
    await getCachedAiProviders(loader, 60_000);
    expect(loader).toHaveBeenCalledTimes(1);
    invalidateProviderCache();
    await getCachedAiProviders(loader, 60_000);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

describe('roteador com fallback', () => {
  it('avança para o próximo provedor após falha transitória', async () => {
    state.providers = [
      provider({ slug: 'primeiro', kind: 'gemini' }),
      provider({
        slug: 'segundo',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        secretRef: 'AI_PROVIDER_GROQ_API_KEY',
      }),
    ];
    vi.stubEnv('AI_PROVIDER_GROQ_API_KEY', 'groq-secret-xyz');
    state.generateContent.mockRejectedValueOnce(new Error('429 too many requests'));

    const result = await generateWithFallback({ prompt: 'Responda em JSON.' });

    expect(result.provider).toBe('segundo');
    expect(result.attempts).toBe(2);
    expect(state.fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = state.fetchMock.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer groq-secret-xyz');
  });

  it('nunca executa mais que o teto de tentativas', async () => {
    state.providers = Array.from({ length: 10 }, (_, index) =>
      provider({ slug: `g-${String(index).padStart(2, '0')}` }),
    );
    state.generateContent.mockRejectedValue(new Error('500 erro transitório'));

    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);
    expect(state.generateContent).toHaveBeenCalledTimes(6);
  });

  it('bloqueia URL base não allowlistada mesmo presente no banco', async () => {
    state.providers = [
      provider({
        slug: 'ssrf',
        kind: 'openai_compatible',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        secretRef: 'AI_PROVIDER_GROQ_API_KEY',
      }),
    ];
    vi.stubEnv('AI_PROVIDER_GROQ_API_KEY', 'groq-secret-xyz');

    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);
    expect(state.fetchMock).not.toHaveBeenCalled();
  });

  it('vaza segredos em nenhuma mensagem devolvida ao chamador', async () => {
    state.providers = [provider()];
    state.generateContent.mockRejectedValue(new Error('chave gemini-secret-abcdefgh rejeitada'));

    let message = '';
    try {
      await generateWithFallback({ prompt: 'teste' });
    } catch (error: any) {
      message = error?.message || '';
    }
    expect(message).toContain('Todos os provedores');
    expect(message).not.toContain('gemini-secret-abcdefgh');
  });

  it('mantém o Gemini implícito quando nenhum cadastrado tem chave', async () => {
    state.providers = [provider({ configured: false })];
    state.generateContent.mockResolvedValue({ text: '{"ok":true}' });

    const result = await generateWithFallback({ prompt: 'teste' });

    expect(result.provider).toBe('gemini-env');
    expect(state.generateContent).toHaveBeenCalledTimes(1);
  });

  it('teste de conexão registra sucesso sem expor a chave', async () => {
    state.providers = [provider({ id: 'abc' })];
    state.generateContent.mockResolvedValue({ text: '{"ok":true}' });

    const result = await testAiProvider('abc');
    expect(result.ok).toBe(true);
    expect(result.provider).toBe('gemini-a');
    expect(JSON.stringify(result)).not.toContain('gemini-secret-abcdefgh');
  });

  it('resolve provedores do ambiente quando não há banco', async () => {
    vi.stubEnv('DATABASE_URL', '');
    const resolved = await resolveAiProviders();
    expect(resolved).toHaveLength(1);
    expect(resolved[0].secretRef).toBe('GEMINI_API_KEY');
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/aprovafoco-test');
  });

  it('PDF sem camada de texto usa somente provedores Gemini', async () => {
    state.providers = [
      provider({
        slug: 'compativel',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        secretRef: 'AI_PROVIDER_GROQ_API_KEY',
      }),
      provider({ slug: 'gemini', kind: 'gemini' }),
    ];
    vi.stubEnv('AI_PROVIDER_GROQ_API_KEY', 'groq-secret-xyz');
    state.generateContent.mockResolvedValue({ text: '{"ok":true}' });

    const result = await generateWithFallback({
      prompt: 'Extraia questões.',
      parts: [{ inlineData: { mimeType: 'application/pdf', data: 'Ynl0ZXM=' } }],
    });

    expect(result.provider).toBe('gemini');
    expect(state.fetchMock).not.toHaveBeenCalled();
    expect(state.generateContent).toHaveBeenCalledTimes(1);
  });

  it('falha com mensagem clara se só existem compatíveis para PDF inline', async () => {
    state.providers = [
      provider({
        slug: 'compativel',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        secretRef: 'AI_PROVIDER_GROQ_API_KEY',
      }),
    ];
    vi.stubEnv('AI_PROVIDER_GROQ_API_KEY', 'groq-secret-xyz');

    await expect(
      generateWithFallback({
        prompt: 'Extraia questões.',
        parts: [{ inlineData: { mimeType: 'application/pdf', data: 'Ynl0ZXM=' } }],
      }),
    ).rejects.toThrow(/PDF sem camada de texto/);
    expect(state.fetchMock).not.toHaveBeenCalled();
  });

  it('embrulha schema com raiz array para compatíveis e devolve o array', async () => {
    state.providers = [
      provider({
        slug: 'compativel',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        secretRef: 'AI_PROVIDER_GROQ_API_KEY',
      }),
    ];
    vi.stubEnv('AI_PROVIDER_GROQ_API_KEY', 'groq-secret-xyz');
    state.fetchMock.mockResolvedValue(openAiResponse('{"items":[{"statement":"Questão 1"}]}'));

    const result = await generateWithFallback({
      prompt: 'Extraia questões.',
      jsonSchema: { type: 'ARRAY', items: { type: 'OBJECT' } },
    });

    expect(result.text).toBe('[{"statement":"Questão 1"}]');
    const [, options] = state.fetchMock.mock.calls[0];
    const body = JSON.parse(options.body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('"type":"object"');
  });
});
