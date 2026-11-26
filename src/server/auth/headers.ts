import type { IncomingHttpHeaders } from 'node:http';

/**
 * Converte os headers do Node/Express para a API `Headers` usada pelo Better Auth.
 * Nunca inclui headers com valor `undefined`.
 */
export function toHeaders(raw: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  return headers;
}
