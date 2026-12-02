import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/server/auth/index.ts', () => ({
  auth: { api: { getSession: vi.fn(async () => null) } },
  isGoogleSignInEnabled: false,
}));
vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => {
    throw new Error('getPgDb não deve ser usado neste teste');
  },
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
}));

const { API_RATE_LIMIT_RULES, createRateLimiter } = await import('../../src/server/rate-limit.ts');

function makeRequest(ip: string) {
  let status = 200;
  const res: any = {
    setHeader: vi.fn(),
    status(code: number) {
      status = code;
      return this;
    },
    json: vi.fn(),
  };
  const req: any = {
    path: '/api/v1/rate-limit-check',
    method: 'GET',
    ip,
    socket: { remoteAddress: ip },
    headers: {},
  };
  let nextCalled = false;
  return {
    req,
    res,
    next: () => {
      nextCalled = true;
    },
    result: () => ({ status, nextCalled }),
  };
}

describe('rate limit em memória', () => {
  it('limita a coleta oficial a quatro execuções por sessão e doze por IP', () => {
    // Camada 1 (por IP) é a que roda antes do parser; a cota por sessão usa a mesma regra.
    const rule = API_RATE_LIMIT_RULES.find((item) => item.name === 'scraper-run');
    expect(rule).toMatchObject({ limit: 4, ipLimit: 12 });
    const middleware = createRateLimiter([rule!]);

    for (let index = 0; index < 12; index += 1) {
      const attempt = makeRequest('scraper-ip');
      attempt.req.path = '/api/scraper/run';
      attempt.req.method = 'POST';
      middleware(attempt.req, attempt.res, attempt.next);
      expect(attempt.result()).toEqual({ status: 200, nextCalled: true });
    }

    const blocked = makeRequest('scraper-ip');
    blocked.req.path = '/api/scraper/run';
    blocked.req.method = 'POST';
    middleware(blocked.req, blocked.res, blocked.next);
    expect(blocked.result().status).toBe(429);
  });

  it('casa exatamente POST /api/scraper/run e nada mais', () => {
    const rule = API_RATE_LIMIT_RULES.find((item) => item.name === 'scraper-run')!;
    expect(rule.matches('/api/scraper/run', 'POST')).toBe(true);
    expect(rule.matches('/api/scraper/run', 'GET')).toBe(false);
    expect(rule.matches('/api/scraper/run/extra', 'POST')).toBe(false);
    expect(rule.matches('/api/v1/scraper/run', 'POST')).toBe(false);
    expect(rule.matches('/api/v1/scraper/history', 'GET')).toBe(false);
    expect(rule.matches('/api/v1/scraper/commit', 'POST')).toBe(false);
  });

  it('declara cota 4 por sessão e 12 por IP na regra scraper-run', () => {
    const rule = API_RATE_LIMIT_RULES.find((item) => item.name === 'scraper-run')!;
    // A camada por sessão usa `limit`; a camada por IP usa `ipLimit`.
    expect(rule.limit).toBe(4);
    expect(rule.ipLimit).toBe(12);
  });

  it('preserva o bloqueio de um IP quando o mapa atinge o teto', () => {
    const middleware = createRateLimiter([
      { name: 'eviction-check', matches: () => true, limit: 1, ipLimit: 1, windowMs: 60_000 },
    ]);

    const first = makeRequest('victim');
    middleware(first.req, first.res, first.next);
    expect(first.result()).toEqual({ status: 200, nextCalled: true });

    const second = makeRequest('victim');
    middleware(second.req, second.res, second.next);
    expect(second.result().status).toBe(429);

    // Inunda o mapa além de MAX_TRACKED_KEYS com chaves distintas.
    for (let index = 0; index < 10_050; index += 1) {
      const flood = makeRequest(`flood-${index}`);
      middleware(flood.req, flood.res, flood.next);
      expect(flood.result().status).toBe(200);
    }

    const afterFlood = makeRequest('victim');
    middleware(afterFlood.req, afterFlood.res, afterFlood.next);
    expect(afterFlood.result().status).toBe(429);
  });
});
