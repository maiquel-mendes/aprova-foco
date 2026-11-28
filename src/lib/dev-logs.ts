/**
 * Captura global de erros do browser em desenvolvimento. Em produção o módulo
 * é eliminado pelo Vite (`import.meta.env.DEV` é substituído por `false`).
 */
type DevLogLevel = 'debug' | 'info' | 'warn' | 'error';

interface BrowserLogEvent {
  source: 'browser';
  level: DevLogLevel;
  message: string;
  context?: Record<string, unknown> | undefined;
}

const ENABLED = import.meta.env.DEV && import.meta.env['VITE_DEV_LOGS'] !== 'false';
const MAX_QUEUE = 40;
const FLUSH_MS = 300;

let queue: BrowserLogEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;
let installed = false;

function resolveEndpoint(): string {
  const base = (import.meta.env['VITE_API_BASE_URL'] || '').trim().replace(/\/+$/, '');
  return `${base}/api/v1/dev/logs`;
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

async function flush(): Promise<void> {
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  if (flushing || queue.length === 0) return;
  flushing = true;
  const batch = queue;
  queue = [];
  try {
    await Promise.all(
      batch.map((event) =>
        fetch(resolveEndpoint(), {
          method: 'POST',
          credentials: 'include',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(event),
        }),
      ),
    );
  } catch {
    // Nunca transformar falha de telemetria em erro da aplicação.
  } finally {
    flushing = false;
  }
}

export function reportDevLog(
  level: DevLogLevel,
  message: string,
  context?: Record<string, unknown>,
) {
  if (!ENABLED || !message) return;
  queue.push({ source: 'browser', level, message: message.slice(0, 600), context });
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  if (timer === undefined) timer = setTimeout(() => void flush(), FLUSH_MS);
}

/** Instala captura de `error`, `unhandledrejection` e console.error/warn. */
export function installBrowserDevLogs(): void {
  if (!ENABLED || installed) return;
  installed = true;

  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);

  console.error = (...args: unknown[]) => {
    reportDevLog('error', args.map(describe).join(' '));
    originalError(...args);
  };
  console.warn = (...args: unknown[]) => {
    reportDevLog('warn', args.map(describe).join(' '));
    originalWarn(...args);
  };

  window.addEventListener('error', (event: ErrorEvent) => {
    reportDevLog('error', event.message || 'Erro de runtime no browser', {
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error instanceof Error ? event.error.stack : undefined,
    });
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    reportDevLog('error', `Promise rejeitada: ${describe(event.reason)}`, {
      stack: event.reason instanceof Error ? event.reason.stack : undefined,
    });
  });

  window.addEventListener('pagehide', () => void flush());
}
