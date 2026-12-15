import { rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const TEST_LOG_FILE = join(tmpdir(), `aprovafoco-dev-log-routes-${process.pid}.ndjson`);

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  userRow: null as any,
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
  getPostgresServerRepositories: () => ({
    users: { findAll: vi.fn().mockResolvedValue([]) },
  }),
}));

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const { createAppServer } = await import('../../src/server/app.ts');
const { clearDevLogs, listDevLogs } = await import('../../src/server/dev-log.ts');

type Bundle = Awaited<ReturnType<typeof createAppServer>>;

let bundle: Bundle;
let baseUrl: string;

function setSession(userId: string | null, role = 'user') {
  state.sessionUserId = userId;
  state.userRow = userId ? { id: userId, role, displayName: 'Teste' } : null;
}

async function startApp() {
  bundle = createAppServer();
  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(bundle.server.address() as AddressInfo).port}`;
}

describe('rotas de logs de dev', () => {
  beforeEach(async () => {
    rmSync(TEST_LOG_FILE, { force: true });
    process.env.DEV_LOG_FILE = TEST_LOG_FILE;
    clearDevLogs();
    setSession(null);
    delete process.env.DEV_LOGS;
    await startApp();
  });

  afterEach(async () => {
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
    if (bundle.wss) await new Promise<void>((resolve) => bundle.wss!.close(() => resolve()));
    delete process.env.DEV_LOGS;
    delete process.env.DEV_LOG_FILE;
    rmSync(TEST_LOG_FILE, { force: true });
    clearDevLogs();
  });

  it('exige sessão e papel de admin para o painel', async () => {
    expect((await fetch(`${baseUrl}/dev/logs`)).status).toBe(401);

    setSession('user-1', 'user');
    expect((await fetch(`${baseUrl}/dev/logs`)).status).toBe(403);

    setSession('admin-1', 'admin');
    const response = await fetch(`${baseUrl}/dev/logs`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Logs de dev');
  });

  it('valida ingestão e nunca aceita origem backend do cliente', async () => {
    const post = (body: unknown) =>
      fetch(`${baseUrl}/api/v1/dev/logs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: APP_URL },
        body: JSON.stringify(body),
      });

    expect((await post({ source: 'browser', message: 'sem sessão' })).status).toBe(401);
    setSession('user-1', 'user');
    expect((await post({ source: 'backend', level: 'error', message: 'forjado' })).status).toBe(
      204,
    );
    expect(listDevLogs().at(-1)).toMatchObject({ source: 'browser', level: 'error' });

    expect((await post({ source: 'browser', message: '   ' })).status).toBe(400);
    // Origens de teste são aceitas somente em loopback (o servidor efêmero é 127.0.0.1).
    expect((await post({ source: 'test', message: 'teste local' })).status).toBe(204);
    expect(listDevLogs().at(-1)).toMatchObject({ source: 'test', message: 'teste local' });
  });

  it('registra SSE somente para admin', async () => {
    setSession('user-1', 'user');
    expect((await fetch(`${baseUrl}/api/v1/dev/logs/stream`)).status).toBe(403);

    setSession('admin-1', 'admin');
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/v1/dev/logs/stream`, {
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    controller.abort();
  });

  it('bloqueia o NDJSON mesmo quando o Vite o serve como arquivo estático', async () => {
    writeFileSync(TEST_LOG_FILE, '{"message":"conteúdo sensível"}\n');
    // Simula o middleware do Vite: qualquer caminho não bloqueado é servido.
    bundle.app.use((_req, res) => res.status(200).type('text/plain').send('arquivo do Vite'));

    expect((await fetch(`${baseUrl}/arquivo-normal`)).status).toBe(200);
    const blocked = await fetch(`${baseUrl}/.dev-logs/errors.ndjson`);
    expect(blocked.status).toBe(404);
    expect(await blocked.text()).not.toContain('arquivo do Vite');
    expect((await fetch(`${baseUrl}/%2Edev-logs/errors.ndjson.1`)).status).toBe(404);
  });

  it('não registra rotas quando DEV_LOGS=false', async () => {
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
    if (bundle.wss) await new Promise<void>((resolve) => bundle.wss!.close(() => resolve()));

    process.env.DEV_LOGS = 'false';
    await startApp();
    expect((await fetch(`${baseUrl}/dev/logs`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/v1/dev/logs`)).status).toBe(404);
  });
});
