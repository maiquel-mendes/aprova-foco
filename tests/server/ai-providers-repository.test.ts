import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => ({ db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => testState.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado em testes');
  },
}));

process.env.AI_PROVIDER_ENCRYPTION_SECRET = 'secret-com-32-caracteres-ou-mais-para-testes';

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
testState.db = testDb.db;

const { decryptProviderKey } = await import('../../src/server/ai/provider-key.ts');
const {
  pgCreateAiProvider,
  pgFindAiProvider,
  pgListAiProviders,
  pgReorderAiProviders,
  pgUpdateAiProvider,
} = await import('../../src/server/repositories/postgres.ts');

function input(displayName: string, overrides: Record<string, unknown> = {}) {
  return {
    displayName,
    kind: 'gemini',
    model: 'gemini-4-hydrogen',
    baseUrl: null,
    apiKey: 'sk-chave-de-teste-1234567890',
    tier: 'free',
    priority: 0,
    enabled: true,
    isRouter: false,
    timeoutMs: 20000,
    maxOutputTokens: 16384,
    ...overrides,
  } as const;
}

describe('repositório de provedores de IA em PGlite', () => {
  beforeEach(async () => {
    process.env.AI_PROVIDER_ENCRYPTION_SECRET = 'secret-com-32-caracteres-ou-mais-para-testes';
    await testDb.reset();
  });

  afterAll(async () => {
    await testDb.close();
    testState.db = null;
  });

  it('gera o slug a partir do nome e guarda apenas ciphertext com dica', async () => {
    const created = await pgCreateAiProvider(input('Groq — Llama Gratuito!'));

    expect(created.slug).toBe('groq-llama-gratuito');
    expect(created.configured).toBe(true);
    expect(created.keyHint).toMatch(/^•••• [0-9A-F]{8}$/);
    expect(JSON.stringify(created)).not.toContain('sk-chave-de-teste-1234567890');
    expect(decryptProviderKey(created.apiKeyCiphertext || null)).toBe(
      'sk-chave-de-teste-1234567890',
    );
  });

  it('desambigua slugs repetidos ao cadastrar e ao renomear', async () => {
    const first = await pgCreateAiProvider(input('Provedor Comum'));
    const second = await pgCreateAiProvider(input('Provedor Comum!'));
    expect(first.slug).toBe('provedor-comum');
    expect(second.slug).toBe('provedor-comum-2');

    const renamed = await pgUpdateAiProvider(second.id, { displayName: 'Provedor Comum' });
    expect(renamed.slug).toBe('provedor-comum-2');
  });

  it('exige chave ao criar e permite manter a chave ao editar sem reenvio', async () => {
    await expect(pgCreateAiProvider({ ...input('Sem Chave'), apiKey: '' })).rejects.toThrow(
      /Cole a chave/,
    );

    const created = await pgCreateAiProvider(input('Com Chave'));
    const updated = await pgUpdateAiProvider(created.id, { displayName: 'Com Chave Nova' });
    expect(updated.configured).toBe(true);
    expect(updated.keyHint).toBe(created.keyHint);
    expect(updated.apiKeyCiphertext).toBe(created.apiKeyCiphertext);

    const rotated = await pgUpdateAiProvider(created.id, { apiKey: 'sk-chave-rotacionada-987' });
    expect(rotated.configured).toBe(true);
    expect(rotated.keyHint).not.toBe(created.keyHint);
    expect(decryptProviderKey(rotated.apiKeyCiphertext || null)).toBe('sk-chave-rotacionada-987');
  });

  it('edita sem reexigir chave um provedor criado por preset que exige credencial', async () => {
    const groq = {
      ...input('Groq Com Chave'),
      preset: 'groq',
      kind: 'openai_compatible',
      model: 'llama-3.3-70b-versatile',
      baseUrl: null,
    } as const;
    const created = await pgCreateAiProvider(groq);
    expect(created.preset).toBe('groq');
    expect(created.configured).toBe(true);

    // A exigência continua valendo na criação.
    await expect(pgCreateAiProvider({ ...groq, apiKey: '' })).rejects.toThrow(/Cole a chave/);

    const disabled = await pgUpdateAiProvider(created.id, { enabled: false });
    expect(disabled.enabled).toBe(false);
    expect(disabled.keyHint).toBe(created.keyHint);
    expect(disabled.apiKeyCiphertext).toBe(created.apiKeyCiphertext);

    const renamed = await pgUpdateAiProvider(created.id, { displayName: 'Groq Renomeado' });
    expect(renamed.displayName).toBe('Groq Renomeado');
    expect(renamed.configured).toBe(true);
    expect(renamed.keyHint).toBe(created.keyHint);
    expect(renamed.apiKeyCiphertext).toBe(created.apiKeyCiphertext);
  });

  it('remove a chave cifrada com apiKey: null e preserva o secretRef legado', async () => {
    const created = await pgCreateAiProvider(input('Com Chave Temporaria'));
    expect(created.configured).toBe(true);

    const cleared = await pgUpdateAiProvider(created.id, { apiKey: null });

    expect(cleared.configured).toBe(false);
    expect(cleared.apiKeyCiphertext).toBeNull();
    expect(cleared.keyHint).toBeNull();
    expect(cleared.secretRef).toBe('GEMINI_API_KEY');
    expect(JSON.stringify(cleared)).not.toContain('sk-chave-de-teste-1234567890');
  });

  it('marca como não configurado se o secret de criptografia mudar', async () => {
    const created = await pgCreateAiProvider(input('Temporario'));
    process.env.AI_PROVIDER_ENCRYPTION_SECRET = 'outro-secret-com-32-caracteres-ou-mais';
    const reloaded = await pgFindAiProvider(created.id);
    expect(reloaded?.configured).toBe(false);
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
