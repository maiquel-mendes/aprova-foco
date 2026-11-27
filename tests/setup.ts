import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Opcional: com DEV_LOG_INGEST_URL apontando para o servidor de dev, console
 * error/warn dos testes também aparece no painel /dev/logs em tempo real.
 * Sem a variável, o setup permanece determinístico e sem rede.
 */
const ingestUrl = (process.env.DEV_LOG_INGEST_URL || '').trim();

// Evita que a suíte polua `.dev-logs/errors.ndjson` do projeto com ruído de teste.
if (!process.env.DEV_LOG_FILE) {
  process.env.DEV_LOG_FILE = join(tmpdir(), `aprovafoco-test-dev-log-${process.pid}.ndjson`);
}

if (ingestUrl) {
  const describe = (value: unknown): string => {
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return String(value);
    }
  };

  const send = (level: 'error' | 'warn', args: unknown[]) => {
    void fetch(ingestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Cliente Node não é browser: a defesa CSRF do app exige uma origem
        // confiável ou este header explícito em métodos que mutam estado.
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({
        source: 'test',
        level,
        message: args.map(describe).join(' ').slice(0, 600),
      }),
    }).catch(() => undefined);
  };

  const originalError = console.error.bind(console);
  const originalWarn = console.warn.bind(console);
  console.error = (...args: unknown[]) => {
    send('error', args);
    originalError(...args);
  };
  console.warn = (...args: unknown[]) => {
    send('warn', args);
    originalWarn(...args);
  };
}
