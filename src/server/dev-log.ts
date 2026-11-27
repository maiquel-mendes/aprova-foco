import type { Response as ExpressResponse, RequestHandler } from 'express';
import { redactSecrets } from './ai/provider-config.ts';

/**
 * Canal de observabilidade exclusivo de desenvolvimento. Nada aqui é montado
 * quando NODE_ENV=production; o buffer vive apenas na memória do processo.
 */
export type DevLogSource = 'backend' | 'browser' | 'test';
export type DevLogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface DevLogEvent {
  id: number;
  ts: string;
  source: DevLogSource;
  level: DevLogLevel;
  message: string;
  context?: string;
}

export interface DevLogInput {
  source?: unknown;
  level?: unknown;
  message?: unknown;
  context?: unknown;
}

const SOURCES = new Set<DevLogSource>(['backend', 'browser', 'test']);
const LEVELS = new Set<DevLogLevel>(['debug', 'info', 'warn', 'error']);
const SENSITIVE_KEYS =
  /(?:^|[-_])(?:authorization|cookie|set[-_]?cookie|api[-_]?key|apikey|access[-_]?token|refresh[-_]?token|client[-_]?secret|token|password|secret|private[-_]?key|keyhint|apikeyciphertext)(?:$|[-_])/i;
const UNSAFE_CONTEXT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BUFFER_LIMIT = 400;
const INGEST_LIMIT = 120;
const INGEST_WINDOW_MS = 60_000;
const MAX_INGEST_KEYS = 2_000;

const events: DevLogEvent[] = [];
const listeners = new Set<(event: DevLogEvent) => void>();
const ingestBuckets = new Map<string, { count: number; resetAt: number }>();
let sequence = 0;

export function isDevLogEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.DEV_LOGS !== 'false';
}

/**
 * Remove controles e reaplica a redação de segredos do projeto.
 * `redactSecrets()` já limita o resultado a 300 caracteres; `max` é apenas um
 * teto adicional para contextos menores.
 */
export function sanitizeDevLogText(value: unknown, max = 300): string {
  const raw = Array.from(String(value ?? ''))
    .map((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : char;
    })
    .join('')
    .slice(0, max);
  return redactSecrets(raw).replace(
    /([?&](?:access_token|refresh_token|client_secret|secret)=)[^&\s]+/gi,
    '$1[REDACTED]',
  );
}

/** Serializa contexto sem campos de credencial e sem estruturas profundas. */
export function sanitizeDevLogContext(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  function clean(input: unknown, depth: number): unknown {
    if (depth > 3) return '[deep]';
    if (typeof input === 'string') return sanitizeDevLogText(input, 300);
    if (typeof input === 'number' || typeof input === 'boolean') return input;
    if (Array.isArray(input)) return input.slice(0, 12).map((item) => clean(item, depth + 1));
    if (typeof input === 'object' && input !== null) {
      const result: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(input).slice(0, 16)) {
        if (SENSITIVE_KEYS.test(key) || UNSAFE_CONTEXT_KEYS.has(key)) continue;
        result[key.slice(0, 40)] = clean(item, depth + 1);
      }
      return result;
    }
    return sanitizeDevLogText(String(input), 200);
  }
  return sanitizeDevLogText(JSON.stringify(clean(value, 0)), 300);
}

/** Valida e normaliza um evento bruto; nunca confia no `source` do cliente. */
export function parseDevLogInput(raw: DevLogInput): {
  source: DevLogSource;
  level: DevLogLevel;
  message: string;
  context?: string;
} | null {
  const message = sanitizeDevLogText(raw.message, 300).trim();
  if (!message) return null;
  const source = SOURCES.has(raw.source as DevLogSource) ? (raw.source as DevLogSource) : 'backend';
  const level = LEVELS.has(raw.level as DevLogLevel) ? (raw.level as DevLogLevel) : 'info';
  return {
    source,
    level,
    message,
    context: sanitizeDevLogContext(raw.context),
  };
}

export function pushDevLog(input: DevLogInput): DevLogEvent | null {
  const parsed = parseDevLogInput(input);
  if (!parsed) return null;
  const event: DevLogEvent = {
    id: ++sequence,
    ts: new Date().toISOString(),
    ...parsed,
  };
  events.push(event);
  if (events.length > BUFFER_LIMIT) events.splice(0, events.length - BUFFER_LIMIT);
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Um viewer com problema não pode derrubar a aplicação.
    }
  }
  return event;
}

export function listDevLogs(): DevLogEvent[] {
  return [...events];
}

export function clearDevLogs(): void {
  events.length = 0;
}

export function subscribeDevLogs(listener: (event: DevLogEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function describeConsoleArgs(args: unknown[]): string {
  return args
    .map((arg) => (arg instanceof Error ? arg.message : String(arg)))
    .join(' ')
    .slice(0, 600);
}

/** Espelha console.error/warn para o buffer sem alterar a saída do terminal. */
export function installConsoleCapture(): () => void {
  if (!isDevLogEnabled()) return () => undefined;
  const originalError = console.error;
  const originalWarn = console.warn;
  console.error = (...args: unknown[]) => {
    pushDevLog({ source: 'backend', level: 'error', message: describeConsoleArgs(args) });
    originalError.apply(console, args);
  };
  console.warn = (...args: unknown[]) => {
    pushDevLog({ source: 'backend', level: 'warn', message: describeConsoleArgs(args) });
    originalWarn.apply(console, args);
  };
  return () => {
    console.error = originalError;
    console.warn = originalWarn;
  };
}

/** Registra falhas de processo sem derrubar o servidor de desenvolvimento. */
export function installProcessErrorCapture(): () => void {
  if (!isDevLogEnabled()) return () => undefined;
  const onRejection = (reason: unknown) => {
    pushDevLog({
      source: 'backend',
      level: 'error',
      message: `Unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`,
      context: { stack: reason instanceof Error ? reason.stack : undefined },
    });
  };
  const onException = (error: Error) => {
    pushDevLog({
      source: 'backend',
      level: 'error',
      message: `Uncaught exception: ${error.message}`,
      context: { stack: error.stack },
    });
    process.exitCode = 1;
  };
  process.on('unhandledRejection', onRejection);
  process.on('uncaughtException', onException);
  return () => {
    process.off('unhandledRejection', onRejection);
    process.off('uncaughtException', onException);
  };
}

const IGNORED_RESPONSE_PATHS = new Set(['/api/health', '/api/v1/dev/logs']);

/** Captura automaticamente respostas 4xx/5xx, inclusive os catches de routes/v1.ts. */
export const devLogResponseMiddleware: RequestHandler = (req, res, next) => {
  if (!isDevLogEnabled()) return next();
  const originalJson = res.json.bind(res) as (body: unknown) => ExpressResponse;
  res.json = ((body: unknown) => {
    const status = res.statusCode;
    const path = req.path.replace(/\/+$/, '').slice(0, 160) || '/';
    if (
      status >= 400 &&
      !IGNORED_RESPONSE_PATHS.has(path) &&
      body &&
      typeof body === 'object' &&
      'error' in body
    ) {
      pushDevLog({
        source: 'backend',
        level: status >= 500 ? 'error' : 'warn',
        message: `${req.method} ${path} → ${status}: ${String((body as { error: unknown }).error)}`,
        context: { status, method: req.method, path },
      });
    }
    return originalJson(body);
  }) as unknown as ExpressResponse['json'];
  next();
};

export function isLoopbackAddress(address: string | undefined): boolean {
  const normalized = (address || '').replace(/^::ffff:/, '').toLowerCase();
  return normalized === '127.0.0.1' || normalized === '::1' || normalized === 'localhost';
}

export function consumeIngestQuota(ip: string): boolean {
  const now = Date.now();
  if (ingestBuckets.size >= MAX_INGEST_KEYS) {
    for (const [key, bucket] of ingestBuckets) {
      if (bucket.resetAt <= now) ingestBuckets.delete(key);
    }
  }
  const bucket = ingestBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    ingestBuckets.set(ip, { count: 1, resetAt: now + INGEST_WINDOW_MS });
    return true;
  }
  if (bucket.count >= INGEST_LIMIT) return false;
  bucket.count += 1;
  return true;
}
