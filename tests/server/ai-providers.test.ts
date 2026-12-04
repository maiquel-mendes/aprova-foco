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
vi.stubEnv('AI_PROVIDER_ENCRYPTION_SECRET', 'test-encryption-secret-32-chars-minimum');

const { encryptProviderKey } = await import('../../src/server/ai/provider-key.ts');
const {
  AiRouterError,
  discoverProviderModels,
  generateWithFallback,
  orderAiProviders,
  resetProviderHealthForTests,
  resolveAiProviders,
  testAiProvider,
} = await import('../../src/server/ai/router.ts');
const {
  getCachedAiProviders,
  getConfiguredLocalBaseUrls,
  PROVIDER_HALF_OPEN_AFTER_MS,
  invalidateProviderCache,
  isAllowedBaseUrl,
  isAllowedProviderBaseUrl,
  listProviderPresets,
  normalizeProviderInput,
  redactSecrets,
  slugifyProviderName,
} = await import('../../src/server/ai/provider-config.ts');

function provider(overrides: Record<string, unknown> = {}): any {
  const configured = overrides.configured !== false;
  return {
    id: `provider-${Math.random().toString(36).slice(2)}`,
    slug: 'gemini-a',
    displayName: 'Gemini A',
    kind: 'gemini',
    model: 'gemini-4-hydrogen',
    baseUrl: null,
    keyHint: '•••• A1B2',
    apiKeyCiphertext: configured ? encryptProviderKey('gemini-secret-abcdefgh') : null,
    tier: 'free',
    priority: 0,
    enabled: true,
    isRouter: false,
    timeoutMs: 2000,
    maxOutputTokens: 16384,
    configured,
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

function generateContentCalls(): number {
  return state.generateContent.mock.calls.length;
}

beforeEach(() => {
  state.providers = [];
  resetProviderHealthForTests();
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

  it('deriva o slug do nome e valida URLs base digitadas livremente', () => {
    expect(slugifyProviderName('Groq — Llama 3.3 Gratuito!')).toBe('groq-llama-3-3-gratuito');
    expect(slugifyProviderName('  Servidor Oficial  ')).toBe('servidor-oficial');

    expect(isAllowedBaseUrl('https://openrouter.ai/api/v1')).toBe(true);
    expect(isAllowedBaseUrl('https://api.meuservidor.com/v1')).toBe(true);
    expect(isAllowedBaseUrl('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isAllowedBaseUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedBaseUrl('https://user:pass@api.exemplo.com/v1')).toBe(false);
    expect(isAllowedBaseUrl('https://localhost:443/v1')).toBe(true);
    expect(isAllowedBaseUrl('http://127.0.0.1:8080/chat')).toBe(false);
    expect(isAllowedBaseUrl('https://api.exemplo.com/v1?key=abc')).toBe(false);
    expect(isAllowedBaseUrl('https://openrouter.ai/api/v1/../../evil')).toBe(false);
  });

  it('oferece os provedores autoconfiguráveis com URL base permitida e modelos sugeridos', () => {
    const presets = listProviderPresets();
    const expectedIds = [
      'openrouter',
      'groq',
      'cerebras',
      'openai',
      'anthropic',
      'mistral',
      'deepseek',
      'gemini',
      'ollama',
      'omniroute',
      'opencode',
      'xai',
      'together',
      'fireworks',
      'moonshot',
      'dashscope',
      'nvidia',
      'huggingface',
      'lmstudio',
      'vllm',
    ];
    expect(presets.map((preset) => preset.id)).toEqual(expectedIds);

    for (const preset of presets) {
      expect(preset.label.length).toBeGreaterThan(1);
      if (preset.baseUrl) expect(isAllowedProviderBaseUrl(preset.baseUrl)).toBe(true);
      if (preset.requiresApiKey) expect(preset.models.length).toBeGreaterThan(0);
    }
    for (const id of ['ollama', 'omniroute', 'lmstudio', 'vllm']) {
      expect(presets.find((preset) => preset.id === id)?.requiresApiKey).toBe(false);
    }
    expect(presets.find((preset) => preset.id === 'opencode')?.router).toBe(true);
  });

  it('filtra a allowlist do ambiente e aceita loopback com caminho de API seguro', () => {
    const localUrl = 'http://127.0.0.1:8080/v1';
    const previous = process.env.AI_PROVIDER_LOCAL_BASE_URLS;
    try {
      expect(isAllowedBaseUrl(localUrl)).toBe(true);
      expect(getConfiguredLocalBaseUrls()).toEqual([]);

      process.env.AI_PROVIDER_LOCAL_BASE_URLS = [
        localUrl,
        'http://localhost:11434/v1/',
        'http://[::1]:9000/v1',
        'http://0.0.0.0:8080/v1',
        'http://169.254.169.254/latest/meta-data',
        'http://127.0.0.1:8080/v1?key=abc',
        'http://127.0.0.1:8080/v1?',
        'http://127.0.0.1:8080/v1#',
        'http://127.0.0.1:8080/*',
        'https://localhost.evil.com/v1',
      ].join(',');

      expect(getConfiguredLocalBaseUrls()).toEqual([
        localUrl,
        'http://localhost:11434/v1',
        'http://[::1]:9000/v1',
      ]);
      expect(isAllowedBaseUrl(localUrl)).toBe(true);
      expect(isAllowedBaseUrl('http://localhost:11434/v1')).toBe(true);
      expect(isAllowedBaseUrl('http://127.0.0.1:8081/v1')).toBe(true);
      expect(isAllowedBaseUrl('http://127.0.0.1:8080/chat')).toBe(false);
      expect(isAllowedBaseUrl('http://0.0.0.0:8080/v1')).toBe(false);
      expect(isAllowedBaseUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
      expect(isAllowedBaseUrl('http://127.0.0.1:8080/v1?key=abc')).toBe(false);
      expect(isAllowedBaseUrl('http://127.0.0.1:8080/v1?')).toBe(false);
      expect(isAllowedBaseUrl('http://127.0.0.1:8080/v1#')).toBe(false);

      expect(
        normalizeProviderInput({
          displayName: 'Omniroute local',
          kind: 'openai_compatible',
          model: 'llama-3.3-70b-versatile',
          baseUrl: localUrl,
          apiKey: 'chave-de-teste',
          tier: 'free',
          priority: 0,
          enabled: true,
          isRouter: false,
          timeoutMs: 20000,
          maxOutputTokens: 16384,
        }).input.baseUrl,
      ).toBe(localUrl);

      process.env.AI_PROVIDER_LOCAL_BASE_URLS = Array.from(
        { length: 25 },
        (_, index) => `http://127.0.0.1:${9300 + index}/v1`,
      ).join(',');
      expect(getConfiguredLocalBaseUrls()).toHaveLength(20);
    } finally {
      if (previous === undefined) delete process.env.AI_PROVIDER_LOCAL_BASE_URLS;
      else process.env.AI_PROVIDER_LOCAL_BASE_URLS = previous;
    }
  });

  it('rejeita SSRF, modelo inválido e caracteres de controle', () => {
    expect(() =>
      normalizeProviderInput({
        displayName: 'Ruim',
        kind: 'openai_compatible',
        model: 'gpt-4o',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        apiKey: 'chave-de-teste',
        tier: 'free',
        priority: 0,
        enabled: true,
        isRouter: false,
        timeoutMs: 20000,
        maxOutputTokens: 1000,
      }),
    ).toThrow(/URL base não autorizada/);

    const base = {
      displayName: 'Válido',
      kind: 'gemini',
      model: 'gemini-4-hydrogen',
      apiKey: 'chave-de-teste',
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
    expect(
      normalizeProviderInput({ ...base, displayName: 'Nome\u0000Limpo' }).input.displayName,
    ).toBe('NomeLimpo');
    expect(() =>
      normalizeProviderInput({ ...base, apiKey: undefined }, { requireApiKey: true }),
    ).toThrow(/Cole a chave/);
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
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];
    state.generateContent.mockRejectedValueOnce(new Error('429 too many requests'));

    const result = await generateWithFallback({ prompt: 'Responda em JSON.' });

    expect(result.provider).toBe('segundo');
    expect(result.attempts).toBe(2);
    expect(state.fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = state.fetchMock.mock.calls[0]!;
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

  it('tenta uma sonda de recuperação quando todos os provedores estão em quarentena', async () => {
    state.providers = [provider({ slug: 'unico' })];
    state.generateContent.mockRejectedValueOnce(new Error('429 too many requests'));

    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);
    expect(generateContentCalls()).toBe(1);

    // O provedor entrou em quarentena: a próxima chamada ainda faz uma sonda
    // de recuperação em vez de desistir sem tentar.
    state.generateContent.mockRejectedValueOnce(new Error('429 too many requests'));
    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);
    expect(generateContentCalls()).toBe(2);

    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toBeInstanceOf(AiRouterError);
  });

  it('não coloca em quarentena erro permanente de configuração', async () => {
    state.providers = [
      provider({
        slug: 'unico',
        kind: 'openai_compatible',
        baseUrl: 'http://127.0.0.1:9999/fora-da-allowlist',
      }),
    ];

    const first = await generateWithFallback({ prompt: 'teste' }).catch((error: unknown) => error);
    expect(first).toBeInstanceOf(AiRouterError);
    expect(state.fetchMock).not.toHaveBeenCalled();
    const attempts = (first as InstanceType<typeof AiRouterError>).attemptLog;
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: 'failed', retryable: false });
    expect((first as Error).message).not.toMatch(/quarentena/);

    // Sem quarentena: a chamada seguinte tenta de novo em vez de falhar rápido.
    const second = await generateWithFallback({ prompt: 'teste' }).catch((error: unknown) => error);
    expect((second as Error).message).toMatch(/Todos os provedores/);
    expect((second as Error).message).not.toMatch(/quarentena/);
  });

  it('cancelamento tem prioridade sobre o fast-fail de quarentena', async () => {
    state.providers = [provider({ slug: 'unico' })];
    state.generateContent.mockRejectedValueOnce(new Error('429 too many requests'));
    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);

    const controller = new AbortController();
    controller.abort();
    await expect(
      generateWithFallback({ prompt: 'teste', signal: controller.signal }),
    ).rejects.toThrow(/cancelada/i);
    expect(generateContentCalls()).toBe(1);
  });

  it('sonda apenas um provedor no half-open e libera a quarentena após sucesso', async () => {
    state.providers = [provider({ slug: 'unico' }), provider({ slug: 'segundo' })];
    state.generateContent.mockRejectedValue(new Error('provider timeout'));
    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);
    expect(generateContentCalls()).toBe(2);

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + PROVIDER_HALF_OPEN_AFTER_MS + 1);
      state.generateContent.mockReset();
      state.generateContent.mockResolvedValueOnce({ text: '{"ok":true}' });
      const result = await generateWithFallback({ prompt: 'teste' });
      expect(result.attempts).toBe(1);
      expect(generateContentCalls()).toBe(1);

      state.generateContent.mockResolvedValueOnce({ text: '{"ok":true}' });
      await generateWithFallback({ prompt: 'teste' });
      expect(generateContentCalls()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bloqueia URL base não allowlistada mesmo presente no banco', async () => {
    state.providers = [
      provider({
        slug: 'ssrf',
        kind: 'openai_compatible',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];

    await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(/Todos os provedores/);
    expect(state.fetchMock).not.toHaveBeenCalled();
  });

  it('usa URL de loopback na chamada e revalida a origem antes do fetch', async () => {
    const localUrl = 'http://127.0.0.1:8080/v1';
    const previous = process.env.AI_PROVIDER_LOCAL_BASE_URLS;
    try {
      process.env.AI_PROVIDER_LOCAL_BASE_URLS = localUrl;
      state.providers = [
        provider({
          slug: 'omniroute',
          kind: 'openai_compatible',
          baseUrl: localUrl,
          apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
        }),
      ];

      const result = await generateWithFallback({ prompt: 'Responda em JSON.' });
      expect(result.provider).toBe('omniroute');
      expect(state.fetchMock.mock.calls[0]![0]).toBe(`${localUrl}/chat/completions`);

      delete process.env.AI_PROVIDER_LOCAL_BASE_URLS;
      state.fetchMock.mockReset();
      state.fetchMock.mockResolvedValue(openAiResponse());
      const semEnv = await generateWithFallback({ prompt: 'Responda em JSON.' });
      expect(semEnv.provider).toBe('omniroute');
      expect(state.fetchMock).toHaveBeenCalledTimes(1);

      state.fetchMock.mockClear();
      state.providers = [
        provider({
          slug: 'omniroute',
          kind: 'openai_compatible',
          baseUrl: 'http://127.0.0.1:8080/chat',
          apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
        }),
      ];
      invalidateProviderCache();
      await expect(generateWithFallback({ prompt: 'teste' })).rejects.toThrow(
        /Todos os provedores/,
      );
      expect(state.fetchMock).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.AI_PROVIDER_LOCAL_BASE_URLS;
      else process.env.AI_PROVIDER_LOCAL_BASE_URLS = previous;
    }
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
    state.generateContent.mockResolvedValue({ text: 'OK' });

    const result = await testAiProvider('abc');
    expect(result.ok).toBe(true);
    expect(result.provider).toBe('gemini-a');
    expect(JSON.stringify(result)).not.toContain('gemini-secret-abcdefgh');
  });

  it('teste de conexão reporta resposta vazia com mensagem clara', async () => {
    state.providers = [provider({ id: 'vazio' })];
    state.generateContent.mockResolvedValue({ text: '' });

    const result = await testAiProvider('vazio');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/respondeu sem texto/);
    expect(result.error).not.toContain('Unexpected end of JSON input');
  });

  it('teste de conexão usa sonda compatível, sem schema nem limite de tokens', async () => {
    state.providers = [
      provider({
        id: 'openai',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];
    state.fetchMock.mockResolvedValue(openAiResponse('OK'));

    const result = await testAiProvider('openai');
    expect(result.ok).toBe(true);
    const [, options] = state.fetchMock.mock.calls[0]!;
    const body = JSON.parse(options.body);
    expect(body.response_format).toBeUndefined();
    expect(body.max_tokens).toBeUndefined();
    expect(body.messages.at(-1).content).toContain('OK');
  });

  it('inclui detalhe redacionado do erro HTTP do provedor', async () => {
    state.providers = [
      provider({
        id: 'erro400',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];
    state.fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'modelo inválido para groq-secret-xyz' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await testAiProvider('erro400');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('HTTP 400');
    expect(result.error).toContain('modelo inválido');
    expect(result.error).not.toContain('groq-secret-xyz');
  });

  it('resolve provedores do ambiente quando não há banco', async () => {
    vi.stubEnv('DATABASE_URL', '');
    const resolved = await resolveAiProviders();
    expect(resolved).toHaveLength(1);
    expect(resolved[0]!.slug).toBe('gemini-env');
    vi.stubEnv('DATABASE_URL', 'postgres://localhost/aprovafoco-test');
  });

  it('PDF sem camada de texto usa somente provedores Gemini', async () => {
    state.providers = [
      provider({
        slug: 'compativel',
        kind: 'openai_compatible',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
      provider({ slug: 'gemini', kind: 'gemini' }),
    ];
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
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];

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
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];
    state.fetchMock.mockResolvedValue(openAiResponse('{"items":[{"statement":"Questão 1"}]}'));

    const result = await generateWithFallback({
      prompt: 'Extraia questões.',
      jsonSchema: { type: 'ARRAY', items: { type: 'OBJECT' } },
    });

    expect(result.text).toBe('[{"statement":"Questão 1"}]');
    const [, options] = state.fetchMock.mock.calls[0]!;
    const body = JSON.parse(options.body);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('"type":"object"');
  });

  it('registra no log por que um provedor ficou fora da tentativa', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      state.providers = [
        provider({ slug: 'so-texto', applications: ['questoes', 'chat'] }),
        provider({ slug: 'pdf-ok', applications: [] }),
      ];
      state.generateContent.mockRejectedValue(new Error('HTTP 503 indisponível'));

      await expect(generateWithFallback({ prompt: 'teste', application: 'pdf' })).rejects.toThrow(
        /Todos os provedores/,
      );

      const lines = errorSpy.mock.calls.map((call) => String(call[0]));
      expect(
        lines.some((line) => line.includes('so-texto=aplicacoes[questoes|chat]_sem_pdf')),
      ).toBe(true);
      expect(lines.some((line) => line.includes('pdf-ok:failed'))).toBe(true);
      expect(lines.some((line) => line.includes('timeoutChamada=padrao'))).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('usa o timeout do provedor quando a chamada não declara teto', async () => {
    vi.useFakeTimers();
    try {
      state.providers = [provider({ slug: 'lento' })];
      state.generateContent.mockImplementation(
        ({ config }: { config: { abortSignal: AbortSignal } }) =>
          new Promise((_resolve, reject) => {
            config.abortSignal.addEventListener('abort', () =>
              reject(
                Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }),
              ),
            );
          }),
      );

      const pending = generateWithFallback({ prompt: 'teste' }).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(2001);
      const error = await pending;

      expect(error).toBeInstanceOf(AiRouterError);
      expect((error as Error).message).toMatch(/Timeout local de 2000 ms/);
      expect((error as Error).message).toMatch(/provedor=2000 ms/);
      expect((error as Error).message).toMatch(/chamada=padrão ms/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('permite que a extração em lote declare teto maior que o timeout do provedor', async () => {
    vi.useFakeTimers();
    try {
      state.providers = [provider({ slug: 'lento' })];
      state.generateContent.mockImplementation(
        ({ config }: { config: { abortSignal: AbortSignal } }) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => resolve({ text: '{"ok":true}' }), 50_000);
            config.abortSignal.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(
                Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }),
              );
            });
          }),
      );

      let settled = false;
      const pending = generateWithFallback({ prompt: 'teste', timeoutMs: 120000 }).then(
        (result) => {
          settled = true;
          return result;
        },
        (error: unknown) => {
          settled = true;
          throw error;
        },
      );

      // O timeout padrão do provedor (2 s) não pode abreviar a operação que
      // declarou 120 s: 50 s simulados precisam concluir com sucesso.
      await vi.advanceTimersByTimeAsync(3000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(47_100);
      const result = await pending;

      expect(result.text).toBe('{"ok":true}');
      expect(result.provider).toBe('lento');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('descoberta de modelos', () => {
  it('busca modelos Gemini sem expor a chave na URL ou no resultado', async () => {
    state.fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await discoverProviderModels({
      kind: 'gemini',
      apiKey: 'gemini-secret-abcdefgh',
    });

    expect(result.models).toEqual(['gemini-2.5-flash']);
    expect(result.source).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    const [url, options] = state.fetchMock.mock.calls[0]!;
    expect(url).not.toContain('gemini-secret-abcdefgh');
    expect(options.headers['x-goog-api-key']).toBe('gemini-secret-abcdefgh');
    expect(JSON.stringify(result)).not.toContain('gemini-secret-abcdefgh');
  });

  it('parseia catálogos grandes sem truncar o JSON', async () => {
    const catalogo = {
      data: Array.from({ length: 2000 }, (_, index) => ({ id: `modelo-${index}` })),
      padding: 'x'.repeat(300_000),
    };
    state.fetchMock.mockResolvedValue(
      new Response(JSON.stringify(catalogo), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await discoverProviderModels({
      kind: 'gemini',
      apiKey: 'gemini-secret-abcdefgh',
    });
    expect(result.models).toHaveLength(80);
    expect(result.models[0]).toBe('modelo-0');
  });

  it('busca modelos compatíveis com OpenAI e rejeita origem SSRF', async () => {
    state.fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'llama-3.3-70b-versatile' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await discoverProviderModels({
      kind: 'openai_compatible',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'groq-secret-xyz',
    });
    expect(result.models).toEqual(['llama-3.3-70b-versatile']);
    const [url, options] = state.fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.groq.com/openai/v1/models');
    expect(options.headers.Authorization).toBe('Bearer groq-secret-xyz');

    state.fetchMock.mockClear();
    await expect(
      discoverProviderModels({
        kind: 'openai_compatible',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        apiKey: 'groq-secret-xyz',
      }),
    ).rejects.toThrow(/URL base não autorizada/);
    expect(state.fetchMock).not.toHaveBeenCalled();
  });

  it('descobre modelos em URL de loopback com caminho de API seguro', async () => {
    const localUrl = 'http://127.0.0.1:8080/v1';
    const previous = process.env.AI_PROVIDER_LOCAL_BASE_URLS;
    try {
      state.fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ data: [{ id: 'omniroute-model' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
      process.env.AI_PROVIDER_LOCAL_BASE_URLS = localUrl;

      const result = await discoverProviderModels({
        kind: 'openai_compatible',
        baseUrl: localUrl,
        apiKey: 'groq-secret-xyz',
      });
      expect(result.models).toEqual(['omniroute-model']);
      expect(state.fetchMock.mock.calls[0]![0]).toBe(`${localUrl}/models`);

      delete process.env.AI_PROVIDER_LOCAL_BASE_URLS;
      state.fetchMock.mockReset();
      state.fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ data: [{ id: 'omniroute-model' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
      const semEnv = await discoverProviderModels({
        kind: 'openai_compatible',
        baseUrl: localUrl,
        apiKey: 'groq-secret-xyz',
      });
      expect(semEnv.models).toEqual(['omniroute-model']);
      expect(state.fetchMock).toHaveBeenCalledTimes(1);

      state.fetchMock.mockClear();
      const error = await discoverProviderModels({
        kind: 'openai_compatible',
        baseUrl: 'http://127.0.0.1:8080/chat',
        apiKey: 'groq-secret-xyz',
      }).catch((err: unknown) => err);
      expect(String(error)).toContain('URL base não autorizada');
      expect(state.fetchMock).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.AI_PROVIDER_LOCAL_BASE_URLS;
      else process.env.AI_PROVIDER_LOCAL_BASE_URLS = previous;
    }
  });

  it('redata a chave mesmo quando a API a devolve em uma mensagem de erro', async () => {
    state.fetchMock.mockResolvedValue(
      new Response('chave groq-secret-xyz inválida', {
        status: 401,
        headers: { 'content-type': 'text/plain' },
      }),
    );
    const error = await discoverProviderModels({
      kind: 'openai_compatible',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'groq-secret-xyz',
    }).catch((err: unknown) => err);
    expect(String(error)).toContain('HTTP 401');
    expect(String(error)).not.toContain('groq-secret-xyz');
  });

  it('na edição usa a chave cifrada salva e ignora chave/URL enviadas pelo cliente', async () => {
    state.providers = [
      provider({
        id: 'salvo',
        kind: 'openai_compatible',
        preset: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];
    state.fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'llama-3.3-70b-versatile' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await discoverProviderModels({
      kind: 'openai_compatible',
      baseUrl: 'https://exemplo.atacante.test/v1',
      preset: 'groq',
      apiKey: '',
      providerId: 'salvo',
    });

    expect(result.models).toEqual(['llama-3.3-70b-versatile']);
    const [url, options] = state.fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.groq.com/openai/v1/models');
    expect(options.headers.Authorization).toBe('Bearer groq-secret-xyz');
    expect(JSON.stringify(result)).not.toContain('groq-secret-xyz');
  });

  it('herda a URL do preset quando o provedor salvo não tem URL gravada', async () => {
    state.providers = [
      provider({
        id: 'sem-url',
        kind: 'openai_compatible',
        preset: 'groq',
        baseUrl: null,
        apiKeyCiphertext: encryptProviderKey('groq-secret-xyz'),
      }),
    ];
    state.fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'llama-3.3-70b-versatile' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const result = await discoverProviderModels({
      kind: 'gemini',
      baseUrl: 'https://exemplo.atacante.test/v1',
      preset: 'openrouter',
      apiKey: '',
      providerId: 'sem-url',
    });

    expect(result.models).toEqual(['llama-3.3-70b-versatile']);
    expect(state.fetchMock.mock.calls[0]![0]).toBe('https://api.groq.com/openai/v1/models');
    expect(state.fetchMock.mock.calls[0]![1].headers.Authorization).toBe('Bearer groq-secret-xyz');
  });

  it('rejeita chave do cliente quando o provedor salvo é informado', async () => {
    state.providers = [provider({ id: 'salvo', kind: 'gemini', preset: 'gemini' })];

    await expect(
      discoverProviderModels({
        kind: 'gemini',
        preset: 'gemini',
        apiKey: 'chave-do-cliente',
        providerId: 'salvo',
      }),
    ).rejects.toThrow(/Salve a nova chave antes de testá-la/);
    expect(state.fetchMock).not.toHaveBeenCalled();
  });

  it('explica que secretRef legado não substitui a chave cifrada na descoberta', async () => {
    state.providers = [
      provider({
        id: 'legado',
        kind: 'gemini',
        preset: 'gemini',
        configured: false,
        secretRef: 'GEMINI_API_KEY',
        apiKeyCiphertext: null,
      }),
    ];

    await expect(
      discoverProviderModels({
        kind: 'gemini',
        preset: 'gemini',
        apiKey: '',
        providerId: 'legado',
      }),
    ).rejects.toThrow(/não tem chave cifrada salva/);
    expect(state.fetchMock).not.toHaveBeenCalled();
  });

  it('redata a chave salva se a API a devolver em uma mensagem de erro', async () => {
    state.providers = [
      provider({
        id: 'erro-salvo',
        kind: 'gemini',
        preset: 'gemini',
        apiKeyCiphertext: encryptProviderKey('gemini-secret-abcdefgh'),
      }),
    ];
    state.fetchMock.mockResolvedValue(
      new Response('chave gemini-secret-abcdefgh rejeitada', {
        status: 401,
        headers: { 'content-type': 'text/plain' },
      }),
    );

    const error = await discoverProviderModels({
      kind: 'gemini',
      preset: 'gemini',
      apiKey: '',
      providerId: 'erro-salvo',
    }).catch((err: unknown) => err);
    expect(String(error)).toContain('HTTP 401');
    expect(String(error)).not.toContain('gemini-secret-abcdefgh');
  });
});
