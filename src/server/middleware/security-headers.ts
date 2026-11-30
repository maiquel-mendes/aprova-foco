/** Headers de defesa perimetral, sem dependência nova e sem sobrescrever outra camada. */
import type { RequestHandler } from 'express';
import { isDevLogRequestPath } from '../dev-log.ts';

const SHARED_CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
];

const PRODUCTION_CSP = [
  ...SHARED_CSP.slice(0, 1),
  "script-src 'self'",
  "connect-src 'self'",
  ...SHARED_CSP.slice(1),
].join('; ');

const DEVELOPMENT_CSP = [
  ...SHARED_CSP.slice(0, 1),
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' ws: wss:",
  ...SHARED_CSP.slice(1),
].join('; ');

function setOnce(res: Parameters<RequestHandler>[1], name: string, value: string): void {
  if (!res.hasHeader(name)) res.setHeader(name, value);
}

/** A página de logs é autocontida com script inline; os demais headers permanecem. */
function isLogsPage(requestPath: string): boolean {
  return requestPath === '/dev/logs' || isDevLogRequestPath(requestPath);
}

export const securityHeaders: RequestHandler = (req, res, next) => {
  setOnce(res, 'X-Content-Type-Options', 'nosniff');
  setOnce(res, 'Referrer-Policy', 'strict-origin-when-cross-origin');
  setOnce(res, 'X-Frame-Options', 'DENY');
  if (req.secure || req.protocol === 'https') {
    setOnce(res, 'Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (!isLogsPage(req.path)) {
    const csp = process.env.NODE_ENV === 'production' ? PRODUCTION_CSP : DEVELOPMENT_CSP;
    setOnce(res, 'Content-Security-Policy', csp);
  }
  next();
};
