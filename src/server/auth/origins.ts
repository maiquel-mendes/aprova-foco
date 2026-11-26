const DEFAULT_APP_URL = 'http://localhost:3000';

/** Origens permitidas para cookies, CORS, CSRF e handshake WebSocket. */
export function getTrustedOrigins(): string[] {
  const origins = [process.env.APP_URL || DEFAULT_APP_URL, process.env.CORS_ORIGIN]
    .map((value) => (value || '').trim().replace(/\/$/, ''))
    .filter((value): value is string => Boolean(value) && value !== '*');
  return Array.from(new Set(origins));
}

export function isTrustedOrigin(origin: string | undefined, trustedOrigins: string[]): boolean {
  if (!origin) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  return trustedOrigins.some((trusted) => {
    try {
      const allowed = new URL(trusted);
      return allowed.protocol === parsed.protocol && allowed.host === parsed.host;
    } catch {
      return false;
    }
  });
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Defesa CSRF para as rotas próprias que usam cookie HttpOnly.
 * Exige Origin confiável ou `Sec-Fetch-Site: same-origin` em métodos que mutam estado.
 */
export function isCsrfRequestAllowed(
  method: string,
  origin: string | undefined,
  secFetchSite: string | undefined,
  trustedOrigins: string[],
): boolean {
  if (!UNSAFE_METHODS.has(method.toUpperCase())) return true;
  if (isTrustedOrigin(origin, trustedOrigins)) return true;
  return secFetchSite === 'same-origin';
}
