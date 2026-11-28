import { describe, expect, it } from 'vitest';
import {
  compareProvidersForRouter,
  credentialLabel,
  isProviderEligible,
  moveProviderWithinTier,
  promoteProviderWithinTier,
  sortProvidersForRouter,
} from '../../src/lib/ai-provider-ordering';
import type { AiProviderItem } from '../../src/types';

/** Nenhum valor aqui é uma credencial real: são apenas marcadores de teste. */
function provider(slug: string, overrides: Partial<AiProviderItem> = {}): AiProviderItem {
  return {
    id: `id-${slug}`,
    slug,
    displayName: slug,
    kind: 'openai_compatible',
    model: 'modelo-de-teste',
    baseUrl: 'https://api.example.test/v1',
    preset: null,
    secretRef: null,
    applications: [],
    keyHint: null,
    tier: 'free',
    priority: 0,
    enabled: true,
    isRouter: false,
    timeoutMs: 20000,
    maxOutputTokens: 16384,
    configured: true,
    lastTestStatus: 'untested',
    lastTestedAt: null,
    lastTestError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('ordenação exibida na área de IA', () => {
  it('usa exatamente a ordem do roteador: tier, prioridade, slug', () => {
    const shuffled = [
      provider('pago-primeiro', { tier: 'paid' }),
      provider('gratuito-tarde', { priority: 5 }),
      provider('gratuito-b'),
      provider('gratuito-a'),
    ];

    expect(sortProvidersForRouter(shuffled).map((item) => item.slug)).toEqual([
      'gratuito-a',
      'gratuito-b',
      'gratuito-tarde',
      'pago-primeiro',
    ]);
    expect(
      compareProvidersForRouter(provider('gratuito-a'), provider('pago-primeiro')),
    ).toBeLessThan(0);
  });

  it('considera elegíveis apenas provedores habilitados e com credencial', () => {
    expect(isProviderEligible(provider('ok'))).toBe(true);
    expect(isProviderEligible(provider('desligado', { enabled: false }))).toBe(false);
    expect(isProviderEligible(provider('sem-chave', { configured: false }))).toBe(false);
  });

  it('troca apenas vizinhos da mesma categoria', () => {
    const ordered = sortProvidersForRouter([
      provider('gratis-2', { priority: 1 }),
      provider('pago', { tier: 'paid' }),
      provider('gratis-1'),
    ]);

    const moved = moveProviderWithinTier(ordered, 'id-gratis-2', -1);
    expect(moved?.map((item) => item.slug)).toEqual(['gratis-2', 'gratis-1', 'pago']);
    expect(moveProviderWithinTier(ordered, 'id-gratis-1', -1)).toBeNull();
    expect(moveProviderWithinTier(ordered, 'id-pago', 1)).toBeNull();
    expect(moveProviderWithinTier(ordered, 'id-inexistente', 1)).toBeNull();
  });

  it('promove somente dentro da categoria, sem ultrapassar gratuitos', () => {
    const ordered = sortProvidersForRouter([
      provider('pago', { tier: 'paid' }),
      provider('gratis-2', { priority: 1 }),
      provider('gratis-1'),
    ]);

    const promotedFree = promoteProviderWithinTier(ordered, 'id-gratis-2', 'free');
    expect(promotedFree?.map((item) => item.slug)).toEqual(['gratis-2', 'gratis-1', 'pago']);

    const promotedPaid = promoteProviderWithinTier(ordered, 'id-pago', 'paid');
    expect(promotedPaid?.map((item) => item.slug)).toEqual(['gratis-1', 'gratis-2', 'pago']);
    expect(promoteProviderWithinTier(ordered, 'id-pago', 'free')).toBeNull();
  });
});

describe('mascaramento da credencial na UI', () => {
  const fakeSecret = 'sk-chave-ficticia-nao-deve-aparecer-1234567890';

  it('mostra somente o sufixo registrado quando a chave é cifrada', () => {
    const label = credentialLabel(
      provider('com-chave', { keyHint: '•••• A1B2', configured: true }),
    );
    expect(label).toContain('•••• A1B2');
    expect(label).not.toContain(fakeSecret);
  });

  it('exibe o nome da variável legada sem revelar valor algum', () => {
    const label = credentialLabel(
      provider('via-env', { configured: false, secretRef: 'GEMINI_API_KEY' }),
    );
    expect(label).toBe('Ausente (usa env: GEMINI_API_KEY)');
    expect(label).not.toContain(fakeSecret);
  });

  it('identifica ausência total de credencial', () => {
    expect(credentialLabel(provider('sem-nada', { configured: false, secretRef: null }))).toBe(
      'Sem chave',
    );
  });
});
