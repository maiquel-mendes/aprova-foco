import { describe, expect, it } from 'vitest';
import { validateOfficialScrapeUrl } from '../../src/server/scraper.ts';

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
