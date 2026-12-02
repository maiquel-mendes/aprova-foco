import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { securityHeaders } = await import('../../src/server/middleware/security-headers.ts');

const servers: Server[] = [];

function makeApp(trustProxy = false) {
  const app = express();
  if (trustProxy) app.set('trust proxy', true);
  app.use(securityHeaders);
  app.get('/json', (_req, res) => res.json({ ok: true }));
  app.get('/html', (_req, res) => res.type('html').send('<h1>ok</h1>'));
  app.get('/dev/logs', (_req, res) => res.type('html').send('<script>ok()</script>'));
  return app;
}

async function serve(app: express.Express) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const server of servers.splice(0)) server.close();
});

describe('middleware de headers de segurança', () => {
  it('envia headers em JSON e HTML, sem HSTS em HTTP comum', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const base = await serve(makeApp());
    for (const path of ['/json', '/html']) {
      const response = await fetch(`${base}${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(response.headers.get('strict-transport-security')).toBeNull();
    }
  });

  it('distingue CSP de produção e de desenvolvimento (HMR)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const prod = await serve(makeApp());
    const prodCsp = (await fetch(`${prod}/json`)).headers.get('content-security-policy')!;
    const prodScript = prodCsp.split('; ').find((directive) => directive.startsWith('script-src'));
    expect(prodScript).toBe("script-src 'self'");
    expect(prodCsp).not.toContain('unsafe-eval');

    vi.stubEnv('NODE_ENV', 'development');
    const dev = await serve(makeApp());
    const devCsp = (await fetch(`${dev}/json`)).headers.get('content-security-policy')!;
    expect(devCsp).toContain('connect-src');
    expect(devCsp).toContain('ws:');
    expect(devCsp).toContain('wss:');
    expect(devCsp).toContain('https://fonts.googleapis.com');
  });

  it('omite só o CSP na página de logs, preservando os demais headers', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const base = await serve(makeApp());
    const response = await fetch(`${base}/dev/logs`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-security-policy')).toBeNull();
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('envia HSTS somente quando a conexão é HTTPS', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const base = await serve(makeApp(true));
    const secure = await fetch(`${base}/json`, { headers: { 'x-forwarded-proto': 'https' } });
    expect(secure.headers.get('strict-transport-security')).toContain('max-age=31536000');
    const plain = await fetch(`${base}/json`, { headers: { 'x-forwarded-proto': 'http' } });
    expect(plain.headers.get('strict-transport-security')).toBeNull();
  });
});
