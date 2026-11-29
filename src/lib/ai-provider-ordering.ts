import type { AiProviderItem, AiProviderTier } from '../types';

/**
 * Comparador idêntico ao de `orderAiProviders` no roteador. A UI não deve ter
 * uma "ordem bonita" diferente da ordem que o servidor realmente usa.
 */
export function compareProvidersForRouter(left: AiProviderItem, right: AiProviderItem): number {
  if (left.tier !== right.tier) return left.tier === 'free' ? -1 : 1;
  if (left.priority !== right.priority) return left.priority - right.priority;
  return left.slug.localeCompare(right.slug);
}

/** Ordena todos os provedores (inclusive inativos) na ordem efetiva do roteador. */
export function sortProvidersForRouter(providers: AiProviderItem[]): AiProviderItem[] {
  return [...providers].sort(compareProvidersForRouter);
}

/** Um provedor só entra na fila de fallback quando está habilitado e tem credencial. */
export function isProviderEligible(provider: AiProviderItem): boolean {
  return provider.enabled && provider.configured;
}

/** Único provedor cuja credencial vem de env; os demais só têm `secretRef` legado. */
const LEGACY_ENV_PROVIDER_ID = 'env-default';

export type CredentialSource = 'encrypted' | 'env' | 'none';

export function credentialSource(provider: AiProviderItem): CredentialSource {
  if (provider.id === LEGACY_ENV_PROVIDER_ID && provider.secretRef?.trim()) return 'env';
  if (provider.configured) return 'encrypted';
  return 'none';
}

/** Descreve a credencial sem jamais devolver ou copiar a chave. */
export function credentialLabel(provider: AiProviderItem): string {
  const source = credentialSource(provider);
  if (source === 'encrypted') {
    return provider.keyHint ? `Configurada · termina em ${provider.keyHint}` : 'Configurada';
  }
  if (source === 'env') {
    const escopo = 'somente no provedor legado env-default';
    return provider.configured
      ? `Usa env: ${provider.secretRef} (${escopo})`
      : `Sem chave (usa env: ${provider.secretRef} — ${escopo})`;
  }
  // `secretRef` é metadado histórico: não há fallback de env para linhas do banco.
  return 'Sem chave (não entra na fila)';
}

export function connectionLabel(provider: AiProviderItem): string {
  if (provider.lastTestStatus === 'ok') return 'Conectado';
  if (provider.lastTestStatus === 'error') return 'Falhou';
  return 'Nunca testado';
}

/**
 * Troca dois provedores adjacentes dentro do mesmo tier. Nunca cruza a fronteira
 * gratuito → pago, preservando a regra de custo do roteador (Q1).
 */
export function moveProviderWithinTier(
  providers: AiProviderItem[],
  id: string,
  direction: -1 | 1,
): AiProviderItem[] | null {
  const ordered = sortProvidersForRouter(providers);
  const index = ordered.findIndex((provider) => provider.id === id);
  if (index < 0) return null;
  const tier = ordered[index]?.tier;
  if (!tier) return null;

  let start = index;
  let end = index;
  while (start > 0 && ordered[start - 1]?.tier === tier) start -= 1;
  while (end < ordered.length - 1 && ordered[end + 1]?.tier === tier) end += 1;

  const target = index + direction;
  if (target < start || target > end) return null;

  const reordered = [...ordered];
  const current = reordered[index];
  const neighbour = reordered[target];
  if (!current || !neighbour) return null;
  reordered[index] = neighbour;
  reordered[target] = current;
  return reordered;
}

/**
 * Move um provedor para a primeira posição do próprio tier. `expectedTier`
 * impede promover um pago sobre um principal gratuito, por exemplo.
 */
export function promoteProviderWithinTier(
  providers: AiProviderItem[],
  id: string,
  expectedTier?: AiProviderTier | null,
): AiProviderItem[] | null {
  const ordered = sortProvidersForRouter(providers);
  const index = ordered.findIndex((provider) => provider.id === id);
  if (index < 0) return null;
  const provider = ordered[index];
  if (!provider) return null;
  if (expectedTier && provider.tier !== expectedTier) return null;

  let start = index;
  while (start > 0 && ordered[start - 1]?.tier === provider.tier) start -= 1;
  if (index === start) return ordered;

  const reordered = [...ordered];
  reordered.splice(index, 1);
  reordered.splice(start, 0, provider);
  return reordered;
}
