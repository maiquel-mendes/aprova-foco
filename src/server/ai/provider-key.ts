import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { AiProviderItem } from '../../types.ts';

const ENCRYPTION_SECRET_ENV = 'AI_PROVIDER_ENCRYPTION_SECRET';
const MAGIC = Buffer.from('afkey01', 'utf8');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HINT_SUFFIX_BYTES = 4;

function encryptionKey(): Buffer | null {
  const raw = process.env[ENCRYPTION_SECRET_ENV] || '';
  if (raw.length < 32) return null;
  return createHash('sha256').update(raw, 'utf8').digest();
}

/** Exige secret explícito e forte; não há fallback inseguro. */
export function assertProviderEncryptionConfigured(): void {
  if (!encryptionKey()) {
    throw new Error(
      `Defina ${ENCRYPTION_SECRET_ENV} com ao menos 32 caracteres antes de salvar chaves de provedores.`,
    );
  }
}

/** CSPRNG, AES-256-GCM; o prefixo identifica o formato para futura rotação. */
export function encryptProviderKey(plaintext: string): string {
  const key = encryptionKey();
  if (!key) throw new Error(`Secret de criptografia ausente ou fraco (${ENCRYPTION_SECRET_ENV}).`);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [MAGIC, iv, tag, ciphertext].map((part) => part.toString('base64url')).join('.');
}

/** Retorna null quando o ciphertext foi adulterado ou a chave de cripto mudou. */
export function decryptProviderKey(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const key = encryptionKey();
  if (!key) return null;
  const parts = stored.split('.');
  if (parts.length !== 4) return null;
  try {
    const [magic, iv, tag, ciphertext] = parts.map((part) => Buffer.from(part, 'base64url'));
    if (!magic || !iv || !tag || !ciphertext) return null;
    if (magic.length !== MAGIC.length || !timingSafeEqual(magic, MAGIC)) return null;
    if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || ciphertext.length === 0) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Dica curta e não reversível, segura para exibir na lista administrativa. */
export function providerKeyHint(plaintext: string): string {
  const digest = createHash('sha256').update(plaintext, 'utf8').digest();
  return `•••• ${digest.subarray(0, HINT_SUFFIX_BYTES).toString('hex').toUpperCase()}`;
}

/**
 * Chave efetiva usada nas chamadas: ciphertext salvo pelo admin. Retorna null
 * quando o provedor não tem chave (ex.: Ollama, roteador local sem auth). O
 * único fallback via env é o provedor sintético legado `gemini-env`, que nunca
 * persiste no banco.
 */
export type ProviderWithKey = AiProviderItem & { apiKeyCiphertext?: string | null };

export function resolveProviderApiKey(provider: ProviderWithKey): string | null {
  if (provider.id === 'env-default') {
    const legacy = process.env.GEMINI_API_KEY;
    return legacy && legacy.trim() ? legacy : null;
  }
  return decryptProviderKey(provider.apiKeyCiphertext);
}
