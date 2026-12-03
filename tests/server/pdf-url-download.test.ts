import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  downloadPdfFromUrl,
  MAX_URL_PDF_BYTES,
  PdfUrlError,
  validatePdfUrl,
} from '../../src/server/pdf/url-download.ts';

const lookupMock = vi.hoisted(() => vi.fn());

vi.mock('node:dns/promises', () => ({
  lookup: (...args: unknown[]) => lookupMock(...args),
}));

/** PDF mínimo válido o bastante para `validatePdfBuffer`. */
const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
  'latin1',
);

function pdfResponse(body: Buffer = MINIMAL_PDF, status = 200): Response {
  return new Response(new Uint8Array(body), {
    status,
    headers: { 'content-type': 'application/pdf', 'content-length': String(body.length) },
  });
}

const fetchMock = vi.fn();

beforeEach(() => {
  lookupMock.mockReset();
  fetchMock.mockReset();
  lookupMock.mockResolvedValue([{ address: '93.184.216.34' }]);
  vi.stubGlobal('fetch', fetchMock);
});

describe('validatePdfUrl', () => {
  it('aceita qualquer domínio público — a allowlist foi retirada', () => {
    expect(validatePdfUrl('https://banca-desconhecida.example.com/prova.pdf').hostname).toBe(
      'banca-desconhecida.example.com',
    );
  });

  it('recusa credenciais embutidas na URL', () => {
    expect(() => validatePdfUrl('https://user:senha@example.com/prova.pdf')).toThrow(PdfUrlError);
  });

  it('recusa protocolos não HTTP', () => {
    for (const url of ['file:///etc/passwd', 'ftp://example.com/a.pdf', 'data:text/plain,x']) {
      expect(() => validatePdfUrl(url)).toThrow(PdfUrlError);
    }
  });

  it('recusa rede local em todas as formas usuais', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      '10.1.2.3',
      '192.168.0.10',
      '172.16.5.5',
      '169.254.169.254',
      '[::1]',
      '[::ffff:127.0.0.1]',
      '[::ffff:7f00:1]',
      '[::ffff:a9fe:a9fe]',
      'servidor.local',
    ]) {
      expect(() => validatePdfUrl(`http://${host}/prova.pdf`), host).toThrow(PdfUrlError);
    }
  });
});

describe('downloadPdfFromUrl', () => {
  it('baixa o PDF e devolve a URL final', async () => {
    fetchMock.mockResolvedValue(pdfResponse());

    const result = await downloadPdfFromUrl('https://example.com/prova.pdf');

    expect(result.buffer.equals(MINIMAL_PDF)).toBe(true);
    expect(result.finalUrl).toBe('https://example.com/prova.pdf');
  });

  it('revalida o destino de cada redirect', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: '/final.pdf' } }),
      )
      .mockResolvedValueOnce(pdfResponse());

    const result = await downloadPdfFromUrl('https://example.com/entrada');

    expect(result.finalUrl).toBe('https://example.com/final.pdf');
  });

  it('bloqueia redirect para rede interna', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }),
    );

    await expect(downloadPdfFromUrl('https://example.com/prova.pdf')).rejects.toThrow(/rede local/);
  });

  it('bloqueia domínio que resolve para IP privado', async () => {
    lookupMock.mockResolvedValue([{ address: '10.0.0.7' }]);

    await expect(downloadPdfFromUrl('https://interno.example.com/prova.pdf')).rejects.toThrow(
      /rede local/,
    );
  });

  it('recusa HTML com 200 — tela de login não é PDF', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>login</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    );

    await expect(downloadPdfFromUrl('https://example.com/prova.pdf')).rejects.toThrow(
      /não devolve/,
    );
  });

  it('recusa corpo que não é PDF mesmo com content-type correto', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>erro</html>', {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      }),
    );

    await expect(downloadPdfFromUrl('https://example.com/prova.pdf')).rejects.toThrow(
      /não é um PDF/,
    );
  });

  it('recusa arquivo acima do teto declarado', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array(MINIMAL_PDF), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-length': String(MAX_URL_PDF_BYTES + 1),
        },
      }),
    );

    await expect(downloadPdfFromUrl('https://example.com/grande.pdf')).rejects.toThrow(/30 MB/);
  });

  it('respeita teto menor informado pelo chamador', async () => {
    const padded = Buffer.from(`%PDF-1.4\n${'x'.repeat(400)}\n%%EOF\n`, 'latin1');
    fetchMock.mockResolvedValue(pdfResponse(padded));

    await expect(
      downloadPdfFromUrl('https://example.com/gabarito.pdf', undefined, { maxBytes: 64 }),
    ).rejects.toThrow(/excede o limite/);
  });

  it('desiste depois de redirects demais', async () => {
    fetchMock.mockImplementation(
      async () => new Response(null, { status: 302, headers: { location: '/loop' } }),
    );

    await expect(downloadPdfFromUrl('https://example.com/loop')).rejects.toThrow(/vezes demais/);
  });

  it('propaga cancelamento do cliente', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      downloadPdfFromUrl('https://example.com/prova.pdf', controller.signal),
    ).rejects.toThrow(PdfUrlError);
  });
});
