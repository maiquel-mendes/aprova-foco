import { describe, expect, it, vi } from 'vitest';
import {
  AiRequestCancelledError,
  isRetryableAiError,
  retryDelayMs,
  withRetry,
} from '../../src/server/retry.ts';

describe('withRetry', () => {
  it('retenta erro transitório com backoff e preserva o resultado', async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('provider timeout'))
      .mockResolvedValueOnce('ok');
    const onRetry = vi.fn();

    const result = await withRetry(fn, { attempts: 3, baseMs: 1, maxMs: 4, onRetry });

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, delayMs: expect.any(Number) }),
    );
  });

  it('não retenta erro de parse/validação', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('Resposta de IA em formato inválido.'));

    await expect(withRetry(fn, { attempts: 3, baseMs: 1 })).rejects.toThrow(/formato inválido/);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(isRetryableAiError(new SyntaxError('bad json'))).toBe(false);
  });

  it('classifica timeout/rate-limit como transitório', () => {
    expect(isRetryableAiError(new Error('Request timed out'))).toBe(true);
    expect(isRetryableAiError(new Error('HTTP 429 rate limit'))).toBe(true);
    expect(isRetryableAiError(new AiRequestCancelledError())).toBe(false);
  });

  it('propaga cancelamento sem esperar o backoff', async () => {
    const controller = new AbortController();
    controller.abort();
    const fn = vi.fn().mockResolvedValue('nunca');

    await expect(withRetry(fn, { attempts: 3, signal: controller.signal })).rejects.toBeInstanceOf(
      AiRequestCancelledError,
    );
    expect(fn).not.toHaveBeenCalled();
  });

  it('aplica jitter determinístico ao backoff', () => {
    expect(retryDelayMs(1, 1000, 4000, () => 0)).toBe(500);
    expect(retryDelayMs(1, 1000, 4000, () => 1)).toBe(1000);
    expect(retryDelayMs(4, 1000, 4000, () => 1)).toBe(4000);
  });
});
