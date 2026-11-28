import { describe, expect, it, vi } from 'vitest';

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

import { scrapeOfficialPortalQuestions } from '../../src/server/scraper.ts';

describe('scrapeOfficialPortalQuestions — fronteira com a IA', () => {
  it('não chama o Gemini quando um redirect é rejeitado', async () => {
    generateContent.mockClear();

    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1:3000/admin' },
      });
    };

    await expect(
      scrapeOfficialPortalQuestions(
        {
          sourceName: 'Portal',
          sourceUrl: 'https://www.cebraspe.org.br/concursos',
          board: 'Cebraspe',
          career: 'Tribunais',
          quantity: undefined,
        },
        fetchImpl,
      ),
    ).rejects.toThrow(/rede privada/);

    expect(calls).toBe(1);
    expect(generateContent).not.toHaveBeenCalled();
  });
});
