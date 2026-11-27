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

const { createRateLimiter } = await import('../../src/server/rate-limit.ts');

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
