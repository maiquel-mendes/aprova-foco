import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  userRow: null as any,
  repos: null as any,
  testCalls: 0,
  discoverCalls: 0,
}));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => (state.userRow ? [state.userRow] : []),
        }),
      }),
    }),
  }),
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado nestes testes');
  },
}));

vi.mock('../../src/server/auth/index.ts', () => ({
  auth: {
    api: {
      getSession: async () => (state.sessionUserId ? { user: { id: state.sessionUserId } } : null),
    },
    handler: async () => new Response('{}', { status: 200 }),
  },
  isGoogleSignInEnabled: false,
}));

vi.mock('../../src/server/repositories/PostgresRepository.ts', () => ({
  getPostgresServerRepositories: () => state.repos,
}));

vi.mock('../../src/server/ai/router.ts', () => ({
  discoverProviderModels: vi.fn(async () => {
    state.discoverCalls += 1;
    return {
      models: ['llama-3.1-8b-instant'],
      source: 'https://api.groq.com/openai/v1/models',
    };
  }),
  generateWithFallback: vi.fn(async () => ({ text: '{}' })),
}));

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
process.env.AI_PROVIDER_GROQ_API_KEY = 'groq-secret-value-123';
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const { createAppServer } = await import('../../src/server/app.ts');

type Bundle = Awaited<ReturnType<typeof createAppServer>>;

let bundle: Bundle;
let baseUrl: string;

function setSession(userId: string | null, role: 'admin' | 'editor' | 'user' = 'admin') {
  state.sessionUserId = userId;
  state.userRow = userId
    ? { id: userId, email: `${userId}@example.test`, displayName: userId, role, level: 3 }
    : null;
}

const headers = { origin: APP_URL, cookie: 'better-auth.session_token=test-only' };

function withCookie(value: string) {
  return { origin: APP_URL, cookie: `better-auth.session_token=${value}` };
}

const safeProvider = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'groq-gratis',
  displayName: 'Groq gratuito',
  kind: 'openai_compatible',
  model: 'llama-3.1-8b-instant',
  baseUrl: 'https://api.groq.com/openai/v1',
  preset: 'groq',
  secretRef: 'GEMINI_API_KEY',
  keyHint: '•••• A1B2',
  apiKeyCiphertext: 'ciphertext-que-nunca-deve-sair-da-api',
  tier: 'free',
  priority: 0,
  enabled: true,
  isRouter: false,
  timeoutMs: 20000,
  maxOutputTokens: 16384,
  configured: true,
  lastTestStatus: 'untested',
  lastTestedAt: null,
  lastTestError: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('rotas administrativas de provedores de IA', () => {
  beforeEach(async () => {
    state.testCalls = 0;
    state.discoverCalls = 0;
    state.repos = {
      aiProviders: {
        presets: vi
          .fn()
          .mockResolvedValue({ baseUrls: [], models: { gemini: [], openai_compatible: [] } }),
        list: vi.fn().mockResolvedValue([safeProvider]),
        findById: vi.fn().mockResolvedValue(safeProvider),
        create: vi.fn().mockResolvedValue(safeProvider),
        update: vi.fn().mockResolvedValue(safeProvider),
        delete: vi.fn().mockResolvedValue(undefined),
        reorder: vi.fn().mockResolvedValue([safeProvider]),
        discoverModels: vi.fn().mockResolvedValue({
          models: ['llama-3.1-8b-instant'],
          source: 'https://api.groq.com/openai/v1/models',
        }),
        test: vi.fn().mockImplementation(async () => {
          state.testCalls += 1;
          return {
            ok: true,
            provider: safeProvider.slug,
            model: safeProvider.model,
            latencyMs: 12,
          };
        }),
      },
    };
    setSession(null);

    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(bundle.server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    bundle.wss?.close();
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  });

  it('exige sessão para listar e aplica RBAC nas mutações', async () => {
    const anonymous = await fetch(`${baseUrl}/api/v1/admin/providers`, { headers });
    expect(anonymous.status).toBe(401);

    setSession('user-1', 'user');
    const denied = await fetch(`${baseUrl}/api/v1/admin/providers`, { headers });
    expect(denied.status).toBe(403);
    expect(state.repos.aiProviders.list).not.toHaveBeenCalled();

    setSession('editor-1', 'editor');
    const deniedWrite = await fetch(`${baseUrl}/api/v1/admin/providers`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(deniedWrite.status).toBe(403);
    expect(state.repos.aiProviders.create).not.toHaveBeenCalled();
  });

  it('devolve metadados sem segredo e valida payload na criação', async () => {
    setSession('admin-1', 'admin');
    const response = await fetch(`${baseUrl}/api/v1/admin/providers`, { headers });
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.providers).toHaveLength(1);
    // Nem a chave em claro nem o ciphertext podem vazar; só a dica curta.
    expect(JSON.stringify(payload)).not.toContain('groq-secret-value-123');
    expect(JSON.stringify(payload)).not.toContain('ciphertext-que-nunca-deve-sair-da-api');
    expect(payload.providers[0].keyHint).toBe('•••• A1B2');
    expect(payload.providers[0].configured).toBe(true);
    // O nome da variável legado é metadado (não segredo): a UI copia só ele.
    expect(payload.providers[0].secretRef).toBe('GEMINI_API_KEY');

    const created = await fetch(`${baseUrl}/api/v1/admin/providers`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Groq pago',
        kind: 'openai_compatible',
        model: 'llama-3.1-8b-instant',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: 'groq-secret-value-123',
        tier: 'paid',
        priority: 0,
        enabled: true,
        isRouter: false,
        timeoutMs: 20000,
        maxOutputTokens: 16384,
      }),
    });
    const createdPayload = await created.json();
    expect(created.status).toBe(201);
    expect(JSON.stringify(createdPayload)).not.toContain('groq-secret-value-123');
    expect(JSON.stringify(createdPayload)).not.toContain('ciphertext-que-nunca-deve-sair-da-api');
    expect(state.repos.aiProviders.create).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'groq-secret-value-123' }),
    );

    const presets = await fetch(`${baseUrl}/api/v1/admin/providers/presets`, { headers });
    expect(presets.status).toBe(200);
  });

  it('testa conexão sem devolver a chave e limita abuso por sessão', async () => {
    setSession('admin-1', 'admin');
    const url = `${baseUrl}/api/v1/admin/providers/${safeProvider.id}/test`;

    const first = await fetch(url, { method: 'POST', headers });
    expect(first.status).toBe(200);
    const result = await first.json();
    expect(result).toMatchObject({ ok: true, provider: 'groq-gratis' });
    expect(JSON.stringify(result)).not.toContain('secret');

    for (let index = 0; index < 7; index += 1) {
      await fetch(url, { method: 'POST', headers });
    }
    const blocked = await fetch(url, { method: 'POST', headers });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(state.testCalls).toBe(8);
  });

  it('aplica o limite também com a URL em maiúsculas', async () => {
    setSession('uppercase-admin', 'admin');
    const url = `${baseUrl}/API/V1/ADMIN/PROVIDERS/${safeProvider.id}/TEST`;
    const sessionHeaders = withCookie('uppercase-path');

    for (let index = 0; index < 8; index += 1) {
      const response = await fetch(url, { method: 'POST', headers: sessionHeaders });
      expect(response.status).toBe(200);
    }
    const blocked = await fetch(url, { method: 'POST', headers: sessionHeaders });
    expect(blocked.status).toBe(429);
    expect(state.testCalls).toBe(8);
  });

  it('não compartilha a cota entre sessões atrás do mesmo IP', async () => {
    const url = `${baseUrl}/api/v1/admin/providers/${safeProvider.id}/test`;

    for (const cookie of ['sessao-a', 'sessao-b']) {
      const uid = `${cookie}-admin`;
      setSession(uid, 'admin');
      for (let index = 0; index < 8; index += 1) {
        const response = await fetch(url, { method: 'POST', headers: withCookie(cookie) });
        expect(response.status).toBe(200);
      }
      const blocked = await fetch(url, { method: 'POST', headers: withCookie(cookie) });
      expect(blocked.status).toBe(429);
    }
    expect(state.testCalls).toBe(16);
  });

  it('não renova a cota ao rotacionar cookies sem sessão válida', async () => {
    setSession(null);
    const url = `${baseUrl}/api/v1/admin/providers/${safeProvider.id}/test`;

    for (let index = 0; index < 8; index += 1) {
      const response = await fetch(url, {
        method: 'POST',
        headers: withCookie(`invalido-${index}`),
      });
      expect(response.status).toBe(401);
    }
    const blocked = await fetch(url, {
      method: 'POST',
      headers: withCookie('invalido-8'),
    });
    expect(blocked.status).toBe(429);
    expect(state.testCalls).toBe(0);
  });

  it('rejeita mutação sem Origin confiável mesmo com sessão de admin', async () => {
    setSession('admin-1', 'admin');
    const response = await fetch(`${baseUrl}/api/v1/admin/providers`, {
      method: 'POST',
      headers: {
        cookie: headers.cookie,
        'content-type': 'application/json',
        'sec-fetch-site': 'cross-site',
      },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(403);
    expect(state.repos.aiProviders.create).not.toHaveBeenCalled();
  });

  it('busca modelos apenas para admin com CSRF válido e sem devolver a chave', async () => {
    const url = `${baseUrl}/api/v1/admin/providers/models/discover`;
    const body = JSON.stringify({
      kind: 'openai_compatible',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'groq-secret-value-123',
    });
    const requestInit = {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body,
    };

    setSession('editor-models', 'editor');
    expect((await fetch(url, requestInit)).status).toBe(403);
    expect(state.discoverCalls).toBe(0);

    setSession('admin-models', 'admin');
    const response = await fetch(url, requestInit);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.models).toEqual(['llama-3.1-8b-instant']);
    expect(JSON.stringify(payload)).not.toContain('groq-secret-value-123');
    expect(state.discoverCalls).toBe(1);
  });

  it('limita descoberta de modelos a seis requisições por minuto por sessão', async () => {
    setSession('admin-rate', 'admin');
    const url = `${baseUrl}/api/v1/admin/providers/models/discover`;
    const requestInit = {
      method: 'POST',
      headers: { ...withCookie('discover-rate'), 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'gemini', apiKey: 'chave-de-teste' }),
    };

    for (let index = 0; index < 6; index += 1) {
      expect((await fetch(url, requestInit)).status).toBe(200);
    }
    const blocked = await fetch(url, requestInit);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(state.discoverCalls).toBe(6);
  });

  it('rejeita descoberta cross-site antes de consultar a API', async () => {
    setSession('admin-csrf', 'admin');
    const response = await fetch(`${baseUrl}/api/v1/admin/providers/models/discover`, {
      method: 'POST',
      headers: {
        cookie: headers.cookie,
        'content-type': 'application/json',
        'sec-fetch-site': 'cross-site',
      },
      body: JSON.stringify({ kind: 'gemini', apiKey: 'chave-de-teste' }),
    });
    expect(response.status).toBe(403);
    expect(state.discoverCalls).toBe(0);
  });
});
