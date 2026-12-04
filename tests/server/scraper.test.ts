import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  return {
    ...actual,
    GoogleGenAI: class {
      models = { generateContent };
    },
  };
});

import { PROVIDER_HALF_OPEN_AFTER_MS } from '../../src/server/ai/provider-config.ts';
import { resetProviderHealthForTests } from '../../src/server/ai/router.ts';
import {
  fetchOfficialPortalHtml,
  scrapeOfficialPortalQuestions,
  validateOfficialScrapeUrl,
} from '../../src/server/scraper.ts';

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

  it('rejeita credenciais e portas incomuns', () => {
    expect(() => validateOfficialScrapeUrl('https://user:pass@www.cebraspe.org.br/')).toThrow(
      /Credenciais/,
    );
    expect(() => validateOfficialScrapeUrl('https://www.cebraspe.org.br:4444/')).toThrow(/Porta/);
  });

  it('rejeita porta explícita incompatível com o protocolo', () => {
    expect(() => validateOfficialScrapeUrl('http://www.cebraspe.org.br:443/')).toThrow(/Porta/);
    expect(() => validateOfficialScrapeUrl('https://www.cebraspe.org.br:80/')).toThrow(/Porta/);
  });
});

interface FetchCall {
  input: string;
  init: RequestInit | undefined;
}

function fakeFetch(responses: Response[]) {
  const calls: FetchCall[] = [];
  let index = 0;
  const impl = async (input: string, init?: RequestInit) => {
    calls.push({ input, init });
    const response = responses[index];
    index += 1;
    if (!response) throw new Error('fetch inesperado no teste');
    return response;
  };
  return Object.assign(impl, { calls });
}

const portalUrl = new URL('https://www.cebraspe.org.br/concursos');

describe('fetchOfficialPortalHtml', () => {
  it('retorna o HTML de uma resposta bem-sucedida e envia redirect manual', async () => {
    const fetcher = fakeFetch([new Response('<html><body>conteúdo</body></html>')]);
    const result = await fetchOfficialPortalHtml(portalUrl, fetcher);
    expect(result.status).toBe(200);
    expect(result.html).toContain('conteúdo');
    expect(result.finalUrl.toString()).toBe(portalUrl.toString());
    expect(fetcher.calls).toHaveLength(1);
    expect(fetcher.calls[0]!.init?.redirect).toBe('manual');
  });

  it('rejeita stream acima do limite sem content-length', async () => {
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('a'.repeat(512 * 1024 + 1)));
        controller.close();
      },
    });
    await expect(
      fetchOfficialPortalHtml(portalUrl, fakeFetch([new Response(oversized)])),
    ).rejects.toThrow(/limite de tamanho/);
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

  it('aceita redirect relativo, host em maiúsculas e porta padrão explícita', async () => {
    const cases = [
      '/pagina-relativa',
      'https://WWW.CEBRASPE.ORG.BR/pagina-maiuscula',
      'https://www.cebraspe.org.br:443/porta-padrao',
    ];
    for (const location of cases) {
      const fetcher = fakeFetch([
        new Response(null, { status: 302, headers: { Location: location } }),
        new Response('final'),
      ]);
      await expect(fetchOfficialPortalHtml(portalUrl, fetcher)).resolves.toMatchObject({
        status: 200,
        html: 'final',
      });
      expect(fetcher.calls).toHaveLength(2);
    }
  });

  it('rejeita redirect com credenciais na URL', async () => {
    await expect(
      fetchOfficialPortalHtml(
        portalUrl,
        fakeFetch([
          new Response(null, {
            status: 302,
            headers: { Location: 'https://user:pass@www.cebraspe.org.br/admin' },
          }),
        ]),
      ),
    ).rejects.toThrow(/Credenciais/);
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

describe('scrapeOfficialPortalQuestions', () => {
  it('propaga erro de segurança sem cair no fallback', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    try {
      await expect(
        scrapeOfficialPortalQuestions(
          {
            sourceName: 'Portal',
            sourceUrl: 'https://www.cebraspe.org.br/concursos',
            board: 'Cebraspe',
            career: 'Tribunais',
            quantity: undefined,
          },
          fakeFetch([
            new Response(null, {
              status: 302,
              headers: { Location: 'http://127.0.0.1:3000/admin' },
            }),
          ]),
        ),
      ).rejects.toThrow(/rede privada/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('scrapeOfficialPortalQuestions — sub-lotes e resiliência da IA', () => {
  const params = {
    sourceName: 'Portal Oficial',
    sourceUrl: 'https://www.cebraspe.org.br/concursos',
    board: 'Cebraspe',
    career: 'Tribunais',
  };

  function makeItem(index: number) {
    return {
      subject: 'Direito Constitucional',
      topic: 'Direitos fundamentais',
      organ: 'CEBRASPE',
      difficulty: 'Média' as const,
      questionType: 'multiple_choice' as const,
      statement: `Questão ${index} sobre direitos fundamentais e garantias constitucionais.`,
      options: [
        { key: 'A', text: 'Correta' },
        { key: 'B', text: 'Incorreta' },
      ],
      correctOption: 'A',
      commentary: 'Comentário didático.',
    };
  }

  function promptOf(call: unknown): string {
    const arg = call as { contents?: unknown } | undefined;
    return typeof arg?.contents === 'string' ? arg.contents : JSON.stringify(arg?.contents ?? '');
  }

  beforeEach(() => {
    generateContent.mockReset();
    resetProviderHealthForTests();
    // Chave fictícia apenas para selecionar o provedor Gemini mockado.
    vi.stubEnv('GEMINI_API_KEY', 'chave-ficticia-de-teste');
    vi.stubEnv('DATABASE_URL', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('gera em lotes de até 5 e descarta repetições da mesma coleta', async () => {
    const firstBatch = Array.from({ length: 5 }, (_, index) => makeItem(index + 1));
    firstBatch[4] = makeItem(1);
    generateContent
      .mockResolvedValueOnce({ text: JSON.stringify(firstBatch) })
      .mockResolvedValueOnce({ text: JSON.stringify([makeItem(6)]) });

    const result = await scrapeOfficialPortalQuestions(
      { ...params, quantity: 6 },
      fakeFetch([new Response('<html><body>Editais de concursos</body></html>')]),
    );

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(promptOf(generateContent.mock.calls[0]![0])).toMatch(/exatamente 5 questões/);
    expect(promptOf(generateContent.mock.calls[1]![0])).toMatch(/exatamente 1 questões/);
    expect(result.questions).toHaveLength(5);
    expect(result.metrics).toMatchObject({
      found: 5,
      duplicatesDiscarded: 1,
      failed: 0,
      retries: 0,
      partial: false,
    });
  });

  it('não repete a varredura de provedores após falha transitória', async () => {
    generateContent.mockRejectedValueOnce(new Error('provider timeout'));

    const result = await scrapeOfficialPortalQuestions(
      { ...params, quantity: 5 },
      fakeFetch([new Response('<html><body>Editais de concursos</body></html>')]),
    );

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(result.questions).toHaveLength(0);
    expect(result.metrics).toMatchObject({
      found: 0,
      failed: 5,
      retries: 0,
      circuitBreaks: 0,
      partial: true,
    });
    expect(result.summary).toMatch(/Coleta parcial: 5 questões não geradas por falha transitória/);
  });

  it('distingue erro permanente de configuração da falha transitória', async () => {
    generateContent.mockRejectedValue(new Error('schema inválido'));

    const result = await scrapeOfficialPortalQuestions(
      { ...params, quantity: 4 },
      fakeFetch([new Response('<html><body>Editais de concursos</body></html>')]),
    );

    expect(result.metrics).toMatchObject({
      partial: true,
      partialReason: 'configuration',
      circuitBreaks: 0,
    });
    expect(result.summary).toMatch(/falha de configuração ou contrato da IA/);
    expect(result.summary).not.toMatch(/falha transitória/);
  });

  it('faz uma sonda de recuperação quando todos os provedores estão em quarentena', async () => {
    const failingFetch = () =>
      fakeFetch([new Response('<html><body>Editais de concursos</body></html>')]);
    generateContent.mockRejectedValue(new Error('429 rate limit'));

    const first = await scrapeOfficialPortalQuestions({ ...params, quantity: 4 }, failingFetch());
    const second = await scrapeOfficialPortalQuestions({ ...params, quantity: 4 }, failingFetch());

    // Primeira chamada consome o provedor; segunda faz uma sonda de recuperação.
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(first.metrics.circuitBreaks).toBe(0);
    expect(second.metrics).toMatchObject({ failed: 4, circuitBreaks: 0, partial: true });
    expect(second.summary).toMatch(/falha transitória dos provedores/);
  });

  it('faz uma única sonda de half-open e limpa a quarentena após sucesso', async () => {
    const failingFetch = () =>
      fakeFetch([new Response('<html><body>Editais de concursos</body></html>')]);
    generateContent
      .mockRejectedValueOnce(new Error('provider timeout'))
      .mockResolvedValueOnce({ text: JSON.stringify([makeItem(1)]) });

    await scrapeOfficialPortalQuestions({ ...params, quantity: 4 }, failingFetch());
    expect(generateContent).toHaveBeenCalledTimes(1);

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + PROVIDER_HALF_OPEN_AFTER_MS + 1);
      const recovered = await scrapeOfficialPortalQuestions(
        { ...params, quantity: 4 },
        failingFetch(),
      );
      expect(generateContent).toHaveBeenCalledTimes(2);
      expect(recovered.metrics).toMatchObject({ found: 1, failed: 3, circuitBreaks: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});
