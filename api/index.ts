import 'dotenv/config';
import { createHttpApp } from '../src/server/app.ts';
import { ensureAuthBootstrapState } from '../src/server/auth/bootstrap.ts';
import { installConsoleCapture, installProcessErrorCapture } from '../src/server/dev-log.ts';

// Instala a captura de logs de dev no servidor (sem efeito em produção serverless).
installConsoleCapture();
installProcessErrorCapture();

/**
 * Entrypoint serverless da Vercel.
 *
 * - Reutiliza o mesmo app HTTP do entrypoint local (`createHttpApp`),
 *   sem WebSocket, sem listen e sem Vite.
 * - Singleton em módulo: o app é montado uma vez e reutilizado entre
 *   invocações serverless (cold start paga o bootstrap apenas na primeira).
 * - Bootstrap do Better Auth é idempotente: seguro chamar a cada cold start.
 *
 * O Vercel roteia requisições para `api/*` para esta função via `vercel.json`.
 */

let httpApp: ReturnType<typeof createHttpApp> | null = null;
let bootstrapPromise: Promise<void> | null = null;

async function ensureBootstrap(): Promise<void> {
  if (!bootstrapPromise) {
    // Cacheia a Promise (não só um boolean) para evitar bootstrap duplicado
    // quando duas invocações chegam no mesmo cold start antes do await.
    bootstrapPromise = ensureAuthBootstrapState().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  await bootstrapPromise;
}

let appPromise: Promise<ReturnType<typeof createHttpApp>> | null = null;

async function getApp() {
  if (!httpApp) {
    if (!appPromise) {
      appPromise = (async () => {
        await ensureBootstrap();
        httpApp = createHttpApp();
        return httpApp;
      })().catch((err) => {
        appPromise = null;
        throw err;
      });
    }
    return appPromise;
  }
  return httpApp;
}

/**
 * Handler padrão da Vercel (serverless function).
 * Recebe (req, res) do runtime Node.js da Vercel.
 */
export default async function handler(req: any, res: any): Promise<void> {
  const app = await getApp();
  app(req, res);
}

// Exportação nomeada para ambientes que esperam um handler nomeado (ex.: adapters).
export const handle = handler;
