import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => ({ db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => testState.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado em testes');
  },
}));

process.env.AI_PROVIDER_GROQ_API_KEY = 'groq-secret-value-123';

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
testState.db = testDb.db;

const { pgCreateAiProvider, pgListAiProviders, pgReorderAiProviders } = await import(
  '../../src/server/repositories/postgres.ts'
);

function input(slug: string) {
  return {
    slug,
    displayName: `Provedor ${slug}`,
    kind: 'gemini',
    model: 'gemini-4-hydrogen',
    baseUrl: null,
    secretRef: 'GEMINI_API_KEY',
    tier: 'free',
    priority: 0,
    enabled: true,
    isRouter: false,
    timeoutMs: 20000,
    maxOutputTokens: 16384,
  } as const;
}

describe('repositório de provedores de IA em PGlite', () => {
  beforeEach(async () => {
    await testDb.reset();
  });

  afterAll(async () => {
    await testDb.close();
    testState.db = null;
  });

  it('reordena em uma única atualização e persiste a prioridade', async () => {
    const first = await pgCreateAiProvider(input('primeiro'));
    const second = await pgCreateAiProvider(input('segundo'));

    const ordered = await pgReorderAiProviders([second.id, first.id]);
    expect(ordered.map((provider) => provider.slug)).toEqual(['segundo', 'primeiro']);
    expect(ordered.map((provider) => provider.priority)).toEqual([0, 1]);

    const persisted = await pgListAiProviders();
    expect(persisted.find((provider) => provider.id === second.id)?.priority).toBe(0);
    expect(persisted.find((provider) => provider.id === first.id)?.priority).toBe(1);
  });

  it('aceita lista vazia quando não há provedores cadastrados', async () => {
    await expect(pgReorderAiProviders([])).resolves.toEqual([]);
  });

  it('rejeita lista maior que o teto, duplicada, com ID inexistente ou fora do formato', async () => {
    const provider = await pgCreateAiProvider(input('unico'));
    const uuid = '00000000-0000-4000-8000-000000000000';

    await expect(pgReorderAiProviders(Array.from({ length: 31 }, () => uuid))).rejects.toThrow(
      /no máximo 30/,
    );
    await expect(pgReorderAiProviders([provider.id, provider.id])).rejects.toThrow(/duplicado/i);
    await expect(pgReorderAiProviders([uuid])).rejects.toThrow(/exatamente os provedores/);
    await expect(pgReorderAiProviders(['não-uuid'])).rejects.toThrow(/inválida/i);
  });
});
