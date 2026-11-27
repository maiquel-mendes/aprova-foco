import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';

export interface RateLimitRule {
  name: string;
  matches: (path: string, method: string) => boolean;
  limit: number;
  windowMs: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/** Janela fixa em memória, sem dependências e sem timers pendurados no processo. */
const buckets = new Map<string, RateBucket>();
const MAX_TRACKED_KEYS = 10_000;

function normalizePath(path: string): string {
  // O Express roteia sem diferenciar caixa; as regras precisam fazer o mesmo.
  return path.toLowerCase();
}

function pruneExpired(now: number): void {
  if (buckets.size < MAX_TRACKED_KEYS) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    return;
  }
  // Sob pressão, descarta todo o estado em vez de crescer sem limite.
  buckets.clear();
}

/** Identifica a sessão por hash do cookie, sem guardar ou logar o token em claro. */
function sessionFingerprint(cookie: string | undefined): string {
  if (!cookie) return 'anon';
  return createHash('sha256').update(cookie).digest('hex').slice(0, 16);
}

export function createRateLimiter(rules: RateLimitRule[]): RequestHandler {
  return (req, res, next) => {
    const path = normalizePath(req.path);
    if (path === '/api/health') return next();
    const rule = rules.find((candidate) => candidate.matches(path, req.method));
    if (!rule) return next();

    // req.ip usa X-Forwarded-For somente quando trust proxy foi configurado
    // explicitamente; a sessão evita que um usuário bloqueie os demais atrás
    // do mesmo proxy.
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${rule.name}:${ip}:${sessionFingerprint(req.headers.cookie)}`;
    const now = Date.now();
    pruneExpired(now);

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + rule.windowMs };
    }
    bucket.count += 1;
    buckets.set(key, bucket);

    res.setHeader('X-RateLimit-Limit', String(rule.limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, rule.limit - bucket.count)));
    if (bucket.count > rule.limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res
        .status(429)
        .json({ error: 'Muitas requisições. Aguarde antes de tentar novamente.' });
    }
    next();
  };
}

/** Regras globais da API: operações caras têm cotas próprias e bem menores. */
export const API_RATE_LIMIT_RULES: RateLimitRule[] = [
  {
    name: 'provider-test',
    matches: (path, method) =>
      method.toUpperCase() === 'POST' && /^\/api\/v1\/admin\/providers\/[^/]+\/test\/?$/.test(path),
    limit: 8,
    windowMs: 60_000,
  },
  {
    name: 'provider-write',
    matches: (path, method) =>
      ['POST', 'PATCH', 'DELETE'].includes(method.toUpperCase()) &&
      path.startsWith('/api/v1/admin/providers'),
    limit: 30,
    windowMs: 60_000,
  },
  {
    name: 'ai-heavy',
    matches: (path) =>
      path.startsWith('/api/pdfs/extract') ||
      path.startsWith('/api/scraper/run') ||
      path.startsWith('/api/ai/'),
    limit: 20,
    windowMs: 60_000,
  },
  {
    name: 'auth',
    matches: (path) => path.startsWith('/api/auth/'),
    limit: 30,
    windowMs: 60_000,
  },
  {
    name: 'api-global',
    matches: (path) => path.startsWith('/api/'),
    limit: 240,
    windowMs: 60_000,
  },
];
