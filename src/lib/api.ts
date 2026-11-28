import { reportDevLog } from './dev-logs.ts';

function resolveApiUrl(path: string): string {
  const base = (import.meta.env['VITE_API_BASE_URL'] || '').trim();
  if (!base) return path;
  const cleanBase = base.endsWith('/') ? base.slice(0, -1) : base;
  return `${cleanBase}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(path), {
    ...options,
    headers,
    // A sessão do Better Auth vive em cookie HttpOnly.
    credentials: 'include',
  });

  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    const message = errPayload?.error || `Falha na requisição (${res.status}).`;
    reportDevLog(
      'warn',
      `${options.method || 'GET'} ${path.split('?')[0]} → ${res.status}: ${message}`,
    );
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}
