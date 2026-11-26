import { describe, expect, it } from 'vitest';
import { fetchOfficialPortalHtml, validateOfficialScrapeUrl } from '../../src/server/scraper.ts';

describe('validateOfficialScrapeUrl', () => {
  it('aceita host da allowlist com HTTPS', () => {
    const url = validateOfficialScrapeUrl('https://www.cebraspe.org.br/concursos/2026');
    expect(url.hostname).toBe('www.cebraspe.org.br');
  });

  it('aceita host da allowlist em maiúsculas', () => {
    const url = validateOfficialScrapeUrl('https://WWW.VUNESP.COM.BR/portal');
    expect(url.hostname).toBe('www.vunesp.com.br');
  });

  it('aceita HTTP (a validação exige apenas HTTP/HTTPS)', () => {
    const url = validateOfficialScrapeUrl('http://www.gov.br/noticias');
    expect(url.protocol).toBe('http:');
  });

  it('rejeita string que não é URL', () => {
    expect(() => validateOfficialScrapeUrl('nao-e-uma-url')).toThrow(/URL inválida/);
  });

  it('rejeita protocolo diferente de HTTP/HTTPS', () => {
    expect(() => validateOfficialScrapeUrl('file:///etc/passwd')).toThrow(
      /Apenas URLs HTTP\/HTTPS/,
    );
  });

  it('rejeita localhost, IPs privados e sufixos locais', () => {
    const bloqueadas = [
      'http://localhost:3000/',
      'http://127.0.0.1:3000/',
      'http://10.0.0.5/',
      'http://192.168.1.1/',
      'http://172.16.0.1/',
      'http://servidor.internal/',
      'http://servidor.local/',
    ];
    for (const raw of bloqueadas) {
      expect(() => validateOfficialScrapeUrl(raw)).toThrow(/rede privada|local/i);
    }
  });

  it('rejeita host fora da allowlist', () => {
    expect(() => validateOfficialScrapeUrl('https://evil.example.com/')).toThrow(
      /não consta na lista de portais oficiais/,
    );
  });
});

function fakeFetch(responses: Response[]) {
  let index = 0;
  return async () => {
    const response = responses[index];
    index += 1;
    if (!response) throw new Error('fetch inesperado no teste');
    return response;
  };
}

const portalUrl = new URL('https://www.cebraspe.org.br/concursos');

describe('fetchOfficialPortalHtml', () => {
  it('retorna o HTML de uma resposta bem-sucedida', async () => {
    const result = await fetchOfficialPortalHtml(
      portalUrl,
      fakeFetch([new Response('<html><body>conteúdo</body></html>')]),
    );
    expect(result.status).toBe(200);
    expect(result.html).toContain('conteúdo');
    expect(result.finalUrl.toString()).toBe(portalUrl.toString());
  });

  it('segue redirect dentro da allowlist', async () => {
    const result = await fetchOfficialPortalHtml(
      portalUrl,
      fakeFetch([
        new Response(null, {
          status: 302,
          headers: { Location: 'https://www.cebraspe.org.br/nova-pagina' },
        }),
        new Response('final'),
      ]),
    );
    expect(result.finalUrl.pathname).toBe('/nova-pagina');
    expect(result.html).toBe('final');
  });

  it('rejeita redirect para endereço privado', async () => {
    await expect(
      fetchOfficialPortalHtml(
        portalUrl,
        fakeFetch([
          new Response(null, {
            status: 302,
            headers: { Location: 'http://127.0.0.1:3000/admin' },
          }),
        ]),
      ),
    ).rejects.toThrow(/rede privada/);
  });

  it('rejeita redirect para host fora da allowlist', async () => {
    await expect(
      fetchOfficialPortalHtml(
        portalUrl,
        fakeFetch([
          new Response(null, {
            status: 302,
            headers: { Location: 'https://evil.example.com/' },
          }),
        ]),
      ),
    ).rejects.toThrow(/não consta na lista de portais oficiais/);
  });

  it('rejeita redirect circular', async () => {
    await expect(
      fetchOfficialPortalHtml(
        portalUrl,
        fakeFetch([
          new Response(null, {
            status: 302,
            headers: { Location: 'https://www.cebraspe.org.br/passo-2' },
          }),
          new Response(null, {
            status: 302,
            headers: { Location: 'https://www.cebraspe.org.br/passo-2' },
          }),
        ]),
      ),
    ).rejects.toThrow(/circular/);
  });

  it('rejeita página acima do limite declarado', async () => {
    await expect(
      fetchOfficialPortalHtml(
        portalUrl,
        fakeFetch([new Response('x', { headers: { 'content-length': '999999' } })]),
      ),
    ).rejects.toThrow(/limite de tamanho/);
  });

  it('limita o número de redirects', async () => {
    const redirects = Array.from(
      { length: 4 },
      (_, index) =>
        new Response(null, {
          status: 302,
          headers: { Location: `https://www.cebraspe.org.br/passo-${index + 1}` },
        }),
    );
    await expect(fetchOfficialPortalHtml(portalUrl, fakeFetch(redirects))).rejects.toThrow(
      /Muitos redirects/,
    );
  });
});
