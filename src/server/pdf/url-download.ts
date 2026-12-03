/**
 * Download de PDF por URL.
 *
 * A allowlist de bancas foi retirada por decisão de produto: o produto precisa
 * aceitar "qualquer link com um PDF" e a classificação de conteúdo decide se
 * aquilo é prova. A allowlist deixa de ser o gate de qualidade.
 *
 * As proteções que permanecem são as que impedem o servidor de ser usado como
 * proxy para a rede interna — e elas não dependem de conhecer o domínio:
 * protocolo, credenciais na URL, porta, resolução DNS (não só literal),
 * revalidação a cada redirect, teto de tamanho e checagem de conteúdo.
 */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { PdfValidationError, validatePdfBuffer } from '../pdf-validation.ts';

/** Teto do corpo baixado por URL. */
export const MAX_URL_PDF_BYTES = 30 * 1024 * 1024;
/** Saltos de redirect permitidos. */
const MAX_REDIRECTS = 3;
/** Timeout para estabelecer a conexão. */
const CONNECT_TIMEOUT_MS = 10_000;
/** Timeout de leitura do corpo, por pedaço. */
const READ_IDLE_TIMEOUT_MS = 20_000;

export class PdfUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfUrlError';
  }
}

const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', '::1', '::']);

/**
 * Extrai o IPv4 embutido num endereço `::ffff:0:0/96`.
 *
 * O `URL` do Node normaliza `[::ffff:127.0.0.1]` para a forma hexadecimal
 * `[::ffff:7f00:1]`; aceitar só a forma pontilhada deixava passar SSRF para a
 * rede interna. Cobre também a forma longa `0:0:0:0:0:ffff:7f00:1`.
 */
function mappedIpv4FromIpv6(lower: string): string | undefined {
  const dotted = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted?.[1]) return dotted[1];

  const halves = lower.split('::');
  if (halves.length > 2) return undefined;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  const groups = [...left, ...Array.from({ length: Math.max(0, missing) }, () => '0'), ...right];
  if (groups.length !== 8) return undefined;
  if (!groups.slice(0, 5).every((group) => /^0+$/.test(group))) return undefined;
  if (!/^ffff$/i.test(groups[5] ?? '')) return undefined;

  const high = Number.parseInt(groups[6] ?? '', 16);
  const low = Number.parseInt(groups[7] ?? '', 16);
  if (!Number.isFinite(high) || !Number.isFinite(low)) return undefined;
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

/** Bloqueia IP privado, reservado e qualquer IPv6 fora de `2000::/3`. */
function isBlockedIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    if (/^(10\.|127\.|0\.|169\.254\.|192\.168\.)/.test(address)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(address)) return true;
    // Faixas de documentação, benchmark e multicast/reservadas.
    if (
      /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|198\.(1[89]|51\.100)\.|203\.0\.113\.|22[4-9]\.|23\d\.|24\d\.|25[0-5]\.)/.test(
        address,
      )
    ) {
      return true;
    }
    return false;
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(lower)) return true; // unique local
    if (/^fe[89ab][0-9a-f]:/.test(lower)) return true; // link local
    const mapped = mappedIpv4FromIpv6(lower);
    if (mapped) return isBlockedIp(mapped);
    // Política padrão: só IPv6 global unicast (`2000::/3`) é público.
    const firstGroup = Number.parseInt(lower.split(':')[0] ?? '0', 16);
    if (!Number.isFinite(firstGroup) || firstGroup < 0x2000 || firstGroup > 0x3fff) return true;
    return false;
  }
  return false;
}

/** `URL.hostname` mantém os colchetes em IPv6 literal; `isIP` não os aceita. */
function normalizeHostname(hostname: string): string {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  return lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = normalizeHostname(hostname);
  if (!lower) return true;
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  if (lower.endsWith('.local') || lower.endsWith('.internal') || lower.endsWith('.localhost')) {
    return true;
  }
  if (isIP(lower)) return isBlockedIp(lower);
  return false;
}

/**
 * Valida sintaxe e destino da URL. Olha `hostname` já normalizado pelo parser
 * — nunca a string crua, que aceitaria `https://host-permitido@interno/`.
 */
export function validatePdfUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new PdfUrlError(
      'URL inválida. Informe um endereço completo começando por http:// ou https://.',
    );
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PdfUrlError('Apenas links HTTP ou HTTPS são aceitos.');
  }
  if (parsed.username || parsed.password) {
    throw new PdfUrlError('A URL não pode conter usuário ou senha.');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new PdfUrlError('Este endereço aponta para a rede local e não é permitido.');
  }
  if (/\.(pdf)$/i.test(parsed.pathname) === false && !parsed.search) {
    // Não é bloqueio: muitos links de banca não terminam em .pdf.
    // A validação real acontece pelo conteúdo baixado.
  }
  return parsed;
}

async function assertResolvesToPublicIp(rawHostname: string): Promise<void> {
  const hostname = normalizeHostname(rawHostname);
  if (isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new PdfUrlError('Este endereço aponta para a rede local e não é permitido.');
    }
    return;
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new PdfUrlError('Não foi possível resolver o endereço do link.');
  }
  if (addresses.length === 0) {
    throw new PdfUrlError('O link não aponta para nenhum endereço válido.');
  }
  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new PdfUrlError('Este endereço aponta para a rede local e não é permitido.');
    }
  }
}

function isPdfContentType(value: string | null): boolean {
  if (!value) return false;
  const type = value.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    type === 'application/pdf' ||
    type === 'application/x-pdf' ||
    type === 'application/octet-stream'
  );
}

function limitLabel(maxBytes: number): string {
  const mb = maxBytes / 1024 / 1024;
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
}

/**
 * Lê o corpo em stream, respeitando teto e timeout ocioso.
 *
 * O `controller` é o mesmo da conexão: no timeout ocioso ele é abortado e o
 * leitor é cancelado explicitamente. Sem isso, o `Promise.race` abandonava a
 * leitura pendente e deixava o socket aberto (e até 30 MB retidos por
 * requisição lenta).
 */
async function readBody(
  response: Response,
  signal: AbortSignal | undefined,
  maxBytes: number,
  controller: AbortController,
): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new PdfUrlError(
      `O arquivo tem ${(declared / 1024 / 1024).toFixed(1)} MB e excede o limite de ${limitLabel(maxBytes)}.`,
    );
  }

  const body = response.body;
  if (!body) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new PdfUrlError(`O arquivo excede o limite de ${limitLabel(maxBytes)}.`);
    }
    return buffer;
  }

  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  try {
    for (;;) {
      if (signal?.aborted) throw new PdfUrlError('Download cancelado.');
      const idle = new Promise<never>((_, reject) => {
        idleTimer = setTimeout(() => {
          controller.abort();
          reject(new PdfUrlError('O servidor demorou demais para enviar o arquivo.'));
        }, READ_IDLE_TIMEOUT_MS);
        // Não mantém o processo vivo só por causa do temporizador.
        if (typeof idleTimer === 'object' && 'unref' in idleTimer) idleTimer.unref();
      });
      const { done, value } = await Promise.race([reader.read(), idle]).finally(() => {
        if (idleTimer) clearTimeout(idleTimer);
      });
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new PdfUrlError(`O arquivo excede o limite de ${limitLabel(maxBytes)}.`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

export interface DownloadedPdf {
  buffer: Buffer;
  /** URL final após redirects; é a procedência auditável do arquivo. */
  finalUrl: string;
  contentType: string | null;
}

export interface DownloadPdfOptions {
  /** Teto do corpo. O padrão é `MAX_URL_PDF_BYTES` e valores maiores são limitados a ele. */
  maxBytes?: number;
}

/**
 * Baixa um PDF de uma URL pública. `HEAD` não é usado: parte dos servidores de
 * banca responde erro de protocolo a ele, e recusar por isso derrubaria links
 * válidos.
 */
export async function downloadPdfFromUrl(
  rawUrl: string,
  signal?: AbortSignal,
  options: DownloadPdfOptions = {},
): Promise<DownloadedPdf> {
  const requestedBytes = options.maxBytes ?? MAX_URL_PDF_BYTES;
  const maxBytes = Math.max(
    1,
    Math.min(MAX_URL_PDF_BYTES, Math.round(Number(requestedBytes) || MAX_URL_PDF_BYTES)),
  );
  let current = validatePdfUrl(rawUrl);
  // Um `AbortSignal` já abortado não dispara o listener registrado abaixo, que
  // só reage a eventos futuros: sem esta checagem a requisição partiria mesmo
  // com o cliente já desconectado.
  if (signal?.aborted) throw new PdfUrlError('Download cancelado.');

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (signal?.aborted) throw new PdfUrlError('Download cancelado.');
    await assertResolvesToPublicIp(current.hostname);

    const controller = new AbortController();
    const connectTimer = setTimeout(() => controller.abort(), CONNECT_TIMEOUT_MS);
    if (typeof connectTimer === 'object' && 'unref' in connectTimer) connectTimer.unref();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    let response: Response;
    try {
      response = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          // Alguns portais recusam clientes sem User-Agent de navegador.
          'user-agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
          accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.5',
        },
      });
    } catch {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) throw new PdfUrlError('Download cancelado.');
      const timedOut = controller.signal.aborted;
      // Não repassa texto do `undici` (host/porta da rede interna) ao cliente.
      throw new PdfUrlError(
        timedOut
          ? 'O servidor não respondeu a tempo.'
          : 'Não foi possível baixar o arquivo. Confira o link e tente novamente.',
      );
    } finally {
      clearTimeout(connectTimer);
    }

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      signal?.removeEventListener('abort', onAbort);
      const location = response.headers.get('location');
      if (!location) throw new PdfUrlError('O link redirecionou sem informar o destino.');
      const next = validatePdfUrl(new URL(location, current).toString());
      await assertResolvesToPublicIp(next.hostname);
      current = next;
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      signal?.removeEventListener('abort', onAbort);
      throw new PdfUrlError(
        response.status === 404
          ? 'O arquivo não foi encontrado no link informado (404).'
          : `O servidor respondeu com erro ${response.status}.`,
      );
    }

    const contentType = response.headers.get('content-type');
    if (!isPdfContentType(contentType)) {
      await response.body?.cancel().catch(() => {});
      signal?.removeEventListener('abort', onAbort);
      // Página de erro e tela de login costumam vir como text/html com 200.
      throw new PdfUrlError(
        `O link não devolve um PDF (recebido: ${contentType ?? 'sem content-type'}). Confira se o endereço aponta para o arquivo.`,
      );
    }

    let buffer: Buffer;
    try {
      buffer = await readBody(response, signal, maxBytes, controller);
    } catch (error) {
      if (signal?.aborted) throw new PdfUrlError('Download cancelado.');
      if (controller.signal.aborted && !(error instanceof PdfUrlError)) {
        throw new PdfUrlError('O servidor demorou demais para enviar o arquivo.');
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }

    try {
      validatePdfBuffer(buffer);
    } catch (error) {
      if (error instanceof PdfValidationError) {
        throw new PdfUrlError('O arquivo baixado não é um PDF válido.');
      }
      throw error;
    }

    return { buffer, finalUrl: current.toString(), contentType };
  }

  throw new PdfUrlError('O link redirecionou vezes demais.');
}
