import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

const APP_URL = 'http://localhost:3000';

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  userRow: null as any,
  getSessionCalls: [] as any[],
  repos: null as any,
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
      getSession: async ({ headers }: any) => {
        state.getSessionCalls.push(headers);
        return state.sessionUserId ? { user: { id: state.sessionUserId } } : null;
      },
    },
    handler: async () => new Response('{}', { status: 200 }),
  },
  isGoogleSignInEnabled: false,
}));

vi.mock('../../src/server/repositories/PostgresRepository.ts', () => ({
  getPostgresServerRepositories: () => state.repos,
}));

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const { createAppServer } = await import('../../src/server/app.ts');

type Bundle = Awaited<ReturnType<typeof createAppServer>>;

let bundle: Bundle;
let baseUrl: string;
let sockets: WebSocket[];

function setSession(userId: string | null, row?: any) {
  state.sessionUserId = userId;
  state.userRow = row ?? null;
}

function nextMessage(ws: WebSocket): Promise<any> {
  return new Promise((resolve) => {
    ws.once('message', (raw) => resolve(JSON.parse(raw.toString())));
  });
}

function opened(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
}

function rejectedHandshake(ws: WebSocket, expectedStatus: number): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once('unexpected-response', (_request, response) => {
      try {
        expect(response.statusCode).toBe(expectedStatus);
        resolve();
      } catch (error) {
        reject(error);
      }
    });
    ws.once('error', () => {});
    ws.once('open', () => reject(new Error('Handshake deveria ter falhado')));
  });
}

describe('HTTP — CSRF, sessão e RBAC', () => {
  beforeEach(async () => {
    sockets = [];
    state.getSessionCalls = [];
    state.repos = {
      users: {
        findAll: vi.fn().mockResolvedValue([{ id: 'admin-1', role: 'admin' }]),
      },
      questions: {
        create: vi.fn().mockResolvedValue({ id: 'question-1' }),
      },
    };
    setSession(null);

    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const { port } = bundle.server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    for (const ws of sockets) ws.terminate();
    if (bundle.wss) await new Promise<void>((resolve) => bundle.wss!.close(() => resolve()));
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  });

  it('expõe health sem exigir sessão', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: 'ok', driver: 'postgres' });
  });

  it('bloqueia mutação cross-site antes da validação de sessão', async () => {
    const crossSite = await fetch(`${baseUrl}/api/v1/questions`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: '{}',
    });
    expect(crossSite.status).toBe(403);
    await expect(crossSite.json()).resolves.toEqual({ error: 'Origem não autorizada.' });
    expect(state.getSessionCalls).toHaveLength(0);

    const missingOrigin = await fetch(`${baseUrl}/api/v1/questions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(missingOrigin.status).toBe(403);
    expect(state.getSessionCalls).toHaveLength(0);

    const sameOrigin = await fetch(`${baseUrl}/api/v1/questions`, {
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: '{}',
    });
    expect(sameOrigin.status).toBe(401);
    expect(state.getSessionCalls).toHaveLength(1);
  });

  it('deriva papel do banco e aplica RBAC nas rotas protegidas', async () => {
    const headers = { origin: APP_URL, cookie: 'better-auth.session_token=test-only' };

    setSession('user-1', {
      id: 'user-1',
      email: 'user@example.test',
      displayName: 'Usuário',
      role: 'user',
      level: 1,
    });
    const denied = await fetch(`${baseUrl}/api/v1/admin/users`, { headers });
    expect(denied.status).toBe(403);
    expect(state.repos.users.findAll).not.toHaveBeenCalled();
    expect(state.getSessionCalls.at(-1)?.get('cookie')).toBe('better-auth.session_token=test-only');

    setSession('editor-1', {
      id: 'editor-1',
      email: 'editor@example.test',
      displayName: 'Editor',
      role: 'editor',
      level: 2,
    });
    const created = await fetch(`${baseUrl}/api/v1/questions`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ statement: 'Questão de teste' }),
    });
    expect(created.status).toBe(201);
    expect(state.repos.questions.create).toHaveBeenCalledWith(
      { statement: 'Questão de teste' },
      { uid: 'editor-1' },
    );

    setSession('admin-1', {
      id: 'admin-1',
      email: 'admin@example.test',
      displayName: 'Admin',
      role: 'admin',
      level: 3,
    });
    const listed = await fetch(`${baseUrl}/api/v1/admin/users`, { headers });
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toEqual({
      users: [{ id: 'admin-1', role: 'admin' }],
    });
  });

  it('responde preflight CORS com credenciais para origem permitida', async () => {
    const response = await fetch(baseUrl, {
      method: 'OPTIONS',
      headers: { origin: APP_URL, 'access-control-request-method': 'POST' },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(APP_URL);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });
});

describe('WebSocket — handshake e identidade', () => {
  beforeEach(async () => {
    sockets = [];
    state.getSessionCalls = [];
    setSession(null);

    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    const { port } = bundle.server.address() as AddressInfo;
    baseUrl = `ws://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    for (const ws of sockets) ws.terminate();
    if (bundle.wss) await new Promise<void>((resolve) => bundle.wss!.close(() => resolve()));
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  });

  function connect(query = '', origin = APP_URL): WebSocket {
    const ws = new WebSocket(`${baseUrl}/ws${query}`, {
      origin,
      headers: { cookie: 'better-auth.session_token=test-only' },
    });
    sockets.push(ws);
    return ws;
  }

  it('rejeita origem desconhecida e sessão ausente no handshake', async () => {
    await rejectedHandshake(connect('', 'https://evil.example'), 403);
    expect(state.getSessionCalls).toHaveLength(0);

    await rejectedHandshake(connect(), 401);
    expect(state.getSessionCalls).toHaveLength(1);
  });

  it('usa identidade do banco e limita mensagem, ignorando campos spoofados', async () => {
    setSession('user-1', {
      id: 'user-1',
      email: 'ws@example.test',
      displayName: 'Nome do Banco',
      role: 'user',
      level: 7,
    });

    const ws = connect('?room=geral&name=root&level=999');
    const presenceFrame = nextMessage(ws);
    await opened(ws);

    const presence = await presenceFrame;
    expect(presence.type).toBe('presence:update');
    expect(presence.payload.users[0]).toMatchObject({ name: 'Nome do Banco', level: 7 });

    const chatFrame = nextMessage(ws);
    ws.send(JSON.stringify({ type: 'chat:send', message: '   ' }));
    ws.send(
      JSON.stringify({
        type: 'chat:send',
        authorName: 'root',
        authorLevel: 999,
        message: 'x'.repeat(900),
      }),
    );
    const chat = await chatFrame;
    expect(chat.type).toBe('chat:new');
    expect(chat.payload.authorName).toBe('Nome do Banco');
    expect(chat.payload.authorLevel).toBe(7);
    expect(chat.payload.message).toHaveLength(800);
  });

  it('fecha conexão quando a sala não é permitida', async () => {
    setSession('user-1', {
      id: 'user-1',
      email: 'ws@example.test',
      displayName: 'Nome do Banco',
      role: 'user',
      level: 1,
    });

    const ws = connect('?room=invalida');
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() }));
    });
    await opened(ws);
    await expect(closed).resolves.toEqual({ code: 1008, reason: 'Sala inválida.' });
  });
});
