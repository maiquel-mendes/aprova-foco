/**
 * Retry compartilhado entre scraper e PDF. Erros transitórios (timeout,
 * rate limit, indisponibilidade) merecem nova tentativa com backoff; erro de
 * parse/validação não melhora ao repetir a mesma resposta.
 */

export class AiRequestCancelledError extends Error {
  constructor(message = 'Coleta cancelada pelo usuário.') {
    super(message);
    this.name = 'AiRequestCancelledError';
  }
}

export interface RetryInfo {
  attempt: number;
  error: unknown;
  delayMs: number;
}

export interface WithRetryOptions {
  attempts?: number;
  baseMs?: number;
  maxMs?: number;
  signal?: AbortSignal | undefined;
  onRetry?: ((info: RetryInfo) => void) | undefined;
  shouldRetry?: ((error: unknown) => boolean) | undefined;
}

const TRANSIENT =
  /(timeout|timed out|abort|rate limit|429|502|503|504|sobrecarga|temporar|unavailable|network|econnreset|fetch failed)/i;
const PERMANENT =
  /(resposta de ia|questão \d+|não é uma lista|não contém questões|não é um objeto|excede o limite|incompleta|inválida|schema|json)/i;

/** Erro de parse/validação não é transitório; cancelamento nunca é retentado. */
export function isRetryableAiError(error: unknown): boolean {
  if (error instanceof AiRequestCancelledError) return false;
  if (error instanceof SyntaxError) return false;
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (PERMANENT.test(message)) return false;
  return TRANSIENT.test(message) || message.length === 0;
}

/** Backoff exponencial com jitter determinístico injetável (testes). */
export function retryDelayMs(
  attempt: number,
  baseMs: number,
  maxMs: number,
  random: () => number = Math.random,
): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.round(ceiling * (0.5 + random() * 0.5));
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiRequestCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(new AiRequestCancelledError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: WithRetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, Math.round(options.attempts ?? 3));
  const baseMs = Math.max(0, Math.round(options.baseMs ?? 500));
  const maxMs = Math.max(baseMs, Math.round(options.maxMs ?? 4000));
  const shouldRetry = options.shouldRetry ?? isRetryableAiError;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (options.signal?.aborted) throw new AiRequestCancelledError();
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (error instanceof AiRequestCancelledError || attempt >= attempts || !shouldRetry(error)) {
        throw error;
      }
      const delayMs = retryDelayMs(attempt, baseMs, maxMs);
      options.onRetry?.({ attempt, error, delayMs });
      await wait(delayMs, options.signal);
    }
  }

  throw lastError;
}
