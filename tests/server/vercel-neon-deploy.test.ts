import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// --- Mocks: nenhuma rede, nenhum segredo real, nenhum banco real. ---

vi.mock('../../src/server/auth/bootstrap.ts', () => ({
  ensureAuthBootstrapState: vi.fn(async () => undefined),
}));

vi.mock('../../src/server/auth/index.ts', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => null),
    },
  },
  isGoogleSignInEnabled: false,
}));

vi.mock('../../src/server/dev-log.ts', () => ({
  installConsoleCapture: vi.fn(),
  installProcessErrorCapture: vi.fn(),
  isDevLogEnabled: () => false,
  isDevLogRequestPath: () => false,
  devLogResponseMiddleware: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => {
    throw new Error('getPgDb não deve ser usado neste teste');
  },
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
  isServerless: () => false,
}));

const originalEnv = process.env;

beforeEach(() => {
  process.env = { ...originalEnv };
  delete process.env.VERCEL;
  delete process.env.AWS_LAMBDA_FUNCTION_NAME;
  delete process.env.CHAT_ENABLED;
  // AUTH_SECRET determinístico de teste (≥ 32 chars), exigido pelo Better Auth.
  process.env.AUTH_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
});

afterEach(() => {
  process.env = originalEnv;
  vi.restoreAllMocks();
});

async function importApp() {
  // Re-importa o módulo após alterar process.env para reavaliar isChatEnabled.
  vi.resetModules();
  return await import('../../src/server/app.ts');
}

describe('deploy Vercel + Neon — flag de chat e configuração', () => {
  describe('isChatEnabled (gate de chat ao vivo)', () => {
    it('local (sem VERCEL/Lambda): chat ON por padrão', async () => {
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(true);
    });

    it('local com CHAT_ENABLED=false: chat OFF', async () => {
      process.env.CHAT_ENABLED = 'false';
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(false);
    });

    it('local com CHAT_ENABLED=true: chat ON explícito', async () => {
      process.env.CHAT_ENABLED = 'true';
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(true);
    });

    it('Vercel (VERCEL=1) sem CHAT_ENABLED: chat OFF por padrão', async () => {
      process.env.VERCEL = '1';
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(false);
    });

    it('Vercel com CHAT_ENABLED=true: chat ON explícito', async () => {
      process.env.VERCEL = '1';
      process.env.CHAT_ENABLED = 'true';
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(true);
    });

    it('AWS Lambda sem CHAT_ENABLED: chat OFF por padrão', async () => {
      process.env.AWS_LAMBDA_FUNCTION_NAME = 'aprovafoco';
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(false);
    });

    it('Valor inválido de CHAT_ENABLED em Vercel é tratado como OFF', async () => {
      process.env.VERCEL = '1';
      process.env.CHAT_ENABLED = '1';
      const { isChatEnabled } = await importApp();
      expect(isChatEnabled()).toBe(false);
    });
  });

  describe('createHttpApp expõe chatEnabled no /api/health', () => {
    async function healthJson(chatEnv: Record<string, string | undefined>) {
      // Reseta os módulos para reavaliar process.env com os novos valores.
      Object.entries(chatEnv).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
      vi.resetModules();
      const { createHttpApp } = await import('../../src/server/app.ts');
      const app = createHttpApp();
      const server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', resolve));
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      const body = (await res.json()) as { status?: string; chatEnabled?: boolean };
      server.close();
      return body;
    }

    it('retorna chatEnabled false em serverless por padrão', async () => {
      const body = await healthJson({ VERCEL: '1', CHAT_ENABLED: undefined });
      expect(body).toMatchObject({ status: 'ok', chatEnabled: false });
    });

    it('retorna chatEnabled true quando habilitado explicitamente', async () => {
      const body = await healthJson({ CHAT_ENABLED: 'true' });
      expect(body).toMatchObject({ status: 'ok', chatEnabled: true });
    });
  });
});
