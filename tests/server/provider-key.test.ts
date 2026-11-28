import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  assertProviderEncryptionConfigured,
  decryptProviderKey,
  encryptProviderKey,
  providerKeyHint,
} = await import('../../src/server/ai/provider-key.ts');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('criptografia da chave de provedor', () => {
  it('cifra e descriptografa com AES-256-GCM e IV aleatório', () => {
    vi.stubEnv('AI_PROVIDER_ENCRYPTION_SECRET', 'secret-com-32-caracteres-ou-mais');
    const plaintext = 'sk-super-secreta-1234567890';
    const first = encryptProviderKey(plaintext);
    const second = encryptProviderKey(plaintext);

    expect(first).not.toContain(plaintext);
    expect(first).not.toBe(second);
    expect(decryptProviderKey(first)).toBe(plaintext);
  });

  it('rejeita ciphertext adulterado e secret fraco ou ausente', () => {
    vi.stubEnv('AI_PROVIDER_ENCRYPTION_SECRET', 'secret-com-32-caracteres-ou-mais');
    const ciphertext = encryptProviderKey('chave-valida-1234');
    const [format, iv, tag, payload] = ciphertext.split('.');
    const tampered = [format, iv, tag, `${payload!.slice(0, 2)}AA${payload!.slice(2)}`].join('.');

    expect(decryptProviderKey(tampered)).toBeNull();
    expect(() => assertProviderEncryptionConfigured()).not.toThrow();

    vi.stubEnv('AI_PROVIDER_ENCRYPTION_SECRET', 'curto');
    expect(decryptProviderKey(ciphertext)).toBeNull();
    expect(() => encryptProviderKey('chave-valida-1234')).toThrow(/Secret de criptografia/);
    expect(() => assertProviderEncryptionConfigured()).toThrow(/AI_PROVIDER_ENCRYPTION_SECRET/);
  });

  it('gera dica curta que não permite recuperar a chave', () => {
    const hint = providerKeyHint('sk-super-secreta-1234567890');
    expect(hint).toMatch(/^•••• [0-9A-F]{8}$/);
    expect(hint).not.toContain('secreta');
  });
});
