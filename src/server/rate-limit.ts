import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { type AuthRequest, resolveSessionPrincipal } from '../middleware/auth.ts';

export interface RateLimitRule {
  name: string;
  matches: (path: string, method: string) => boolean;
  /** Cota por sessão autenticada (ou por IP quando não há sessão válida). */
  limit: number;
  /** Teto agregado por IP; padrão: 10x a cota por sessão. */
  ipLimit?: number;
  windowMs: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
  lastSeen: number;
  /** Buckets bloqueados sobrevivem à evicão para não renovar cota de abusador. */
  blocked: boolean;
}

/** Janela fixa em memória, sem dependências e sem timers pendurados no processo. */
const buckets = new Map<string, RateBucket>();
const MAX_TRACKED_KEYS = 10_000;

function normalizePath(path: string): string {
  // O Express roteia sem diferenciar caixa; as regras precisam fazer o mesmo.
  return path.toLowerCase();
}

function prune(now: number): void {
  // Varredura completa só perto do teto; buckets expirados abaixo disso são
  // inofensivos e são removidos antes de qualquer evicão.
  if (buckets.size < MAX_TRACKED_KEYS - 500) return;
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  if (buckets.size < MAX_TRACKED_KEYS) return;

  // Nunca zera as cotas de terceiros: remove apenas as chaves menos usadas e
  // que não estejam bloqueadas (assim um flood não renova a cota de um abusador).
  const candidates = [...buckets.entries()].filter(([, bucket]) => !bucket.blocked);
  const oldest = (candidates.length > 0 ? candidates : [...buckets.entries()])
    .sort((left, right) => left[1].lastSeen - right[1].lastSeen)
    .slice(0, Math.max(1, Math.ceil(MAX_TRACKED_KEYS * 0.05)));
  for (const [key] of oldest) buckets.delete(key);
}

interface Consumption {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

function consume(key: string, limit: number, windowMs: number, now: number): Consumption {
  prune(now);
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs, lastSeen: now, blocked: false };
  }
  bucket.count += 1;
  bucket.lastSeen = now;
  bucket.blocked = bucket.count > limit;
  buckets.set(key, bucket);
  return {
    allowed: bucket.count <= limit,
    remaining: Math.max(0, limit - bucket.count),
    resetAt: bucket.resetAt,
  };
}

function reject(res: Parameters<RequestHandler>[1], result: Consumption, limit: number): boolean {
  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  if (result.allowed) return false;
  res.setHeader(
    'Retry-After',
    String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))),
  );
  res.status(429).json({ error: 'Muitas requisições. Aguarde antes de tentar novamente.' });
  return true;
}

function findRule(rules: RateLimitRule[], req: Parameters<RequestHandler>[0]) {
  const path = normalizePath(req.path);
  if (path === '/api/health') return null;
  return rules.find((candidate) => candidate.matches(path, req.method)) ?? null;
}

function clientIp(req: Parameters<RequestHandler>[0]): string {
  // req.ip usa X-Forwarded-For somente quando trust proxy foi configurado.
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

/**
 * Camada 1 (antes do parser e do Better Auth): teto agregado por IP, sem
 * consultar sessão. Impede flood de body e limita o custo de validações ruins.
 */
export function createRateLimiter(rules: RateLimitRule[]): RequestHandler {
  return (req, res, next) => {
    const rule = findRule(rules, req);
    if (!rule) return next();
    const result = consume(
      `${rule.name}:ip:${clientIp(req)}`,
      rule.ipLimit ?? rule.limit * 10,
      rule.windowMs,
      Date.now(),
    );
    if (reject(res, result, rule.ipLimit ?? rule.limit * 10)) return;
    next();
  };
}

/**
 * Camada 2 (depois do CSRF): cota por sessão validada. Cookie inválido ou
 * rotacionado cai no bucket `anon:<ip>`, então trocar o cabeçalho não renova a
 * cota. A identidade resolvida é reaproveitada por `requireAuth`.
 */
export function createSessionRateLimiter(rules: RateLimitRule[]): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      const rule = findRule(rules, req);
      if (!rule) return next();

      const authReq = req as AuthRequest & { sessionResolved?: boolean };
      if (req.headers.cookie && !authReq.sessionResolved) {
        let principal = null;
        try {
          principal = await resolveSessionPrincipal(req.headers);
        } catch {
          principal = null;
        }
        authReq.sessionResolved = true;
        authReq.user = principal ?? undefined;
      }

      const identity = authReq.user
        ? `u:${fingerprint(authReq.user.uid)}`
        : `anon:${clientIp(req)}`;
      const result = consume(`${rule.name}:${identity}`, rule.limit, rule.windowMs, Date.now());
      if (reject(res, result, rule.limit)) return;
      next();
    })().catch(next);
  };
}

/** Regras globais da API: operações caras têm cotas próprias e bem menores. */
export const API_RATE_LIMIT_RULES: RateLimitRule[] = [
  {
    name: 'provider-models-discover',
    matches: (path, method) =>
      method.toUpperCase() === 'POST' &&
      /^\/api\/v1\/admin\/providers\/models\/discover\/?$/.test(path),
    limit: 6,
    windowMs: 60_000,
  },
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
