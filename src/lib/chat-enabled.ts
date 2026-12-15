import { apiFetch } from './api.ts';

/**
 * Descobre se o chat ao vivo está habilitado no servidor, consultando
 * `GET /api/health` (que expõe `chatEnabled`). Nunca lê variáveis de
 * ambiente do servidor no cliente: a fonte de verdade é o próprio health.
 *
 * Em caso de falha de rede ou payload inesperado, retorna `false` (fallback
 * seguro: o chat é considerado indisponível e o Fórum continua funcionando).
 */
export async function fetchChatEnabled(): Promise<boolean> {
  try {
    const health = await apiFetch<{ chatEnabled?: boolean }>('/api/health');
    return typeof health.chatEnabled === 'boolean' ? health.chatEnabled : false;
  } catch {
    return false;
  }
}
