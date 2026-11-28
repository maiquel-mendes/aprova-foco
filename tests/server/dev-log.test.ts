import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  clearDevLogs,
  consumeIngestQuota,
  devLogResponseMiddleware,
  installConsoleCapture,
  isDevLogEnabled,
  isDevLogRequestPath,
  isLoopbackAddress,
  listDevLogs,
  parseDevLogInput,
  pushDevLog,
  resolveDevLogFile,
  sanitizeDevLogContext,
  sanitizeDevLogText,
  subscribeDevLogs,
} = await import('../../src/server/dev-log.ts');

const previousLogFile = process.env.DEV_LOG_FILE;
const testLogFile = join(tmpdir(), `aprovafoco-dev-log-${process.pid}.ndjson`);

function logFiles(): string[] {
  return [testLogFile, `${testLogFile}.1`, `${testLogFile}.2`, `${testLogFile}.3`];
}

function removeTestLogs() {
  for (const file of logFiles()) rmSync(file, { force: true });
}

beforeEach(() => {
  removeTestLogs();
  process.env.DEV_LOG_FILE = testLogFile;
  process.env.AI_PROVIDER_ENCRYPTION_SECRET = 'segredo-de-criptografia-de-teste';
  clearDevLogs();
});

afterEach(() => {
  removeTestLogs();
  if (previousLogFile === undefined) delete process.env.DEV_LOG_FILE;
  else process.env.DEV_LOG_FILE = previousLogFile;
  delete process.env.AI_PROVIDER_ENCRYPTION_SECRET;
  clearDevLogs();
});

describe('buffer de logs de desenvolvimento', () => {
  it('redata segredos, Bearer, query e caracteres de controle', () => {
    const message = `falha segredo-de-criptografia-de-teste Bearer abcdefghijklmnop ?key=outro-segredo&access_token=token-secreto\u0000`;
    const clean = sanitizeDevLogText(message);
    expect(clean).not.toContain('segredo-de-criptografia-de-teste');
    expect(clean).not.toContain('abcdefghijklmnop');
    expect(clean).not.toContain('outro-segredo');
    expect(clean).not.toContain('token-secreto');
    expect(clean).toContain('[REDACTED]');
    expect(clean).not.toContain('\u0000');
  });

  it('remove campos sensíveis do contexto', () => {
    const context = sanitizeDevLogContext({
      message: 'ok',
      authorization: 'Bearer secreto',
      cookie: 'session=abc',
      apiKey: 'sk-123456',
      'x-api-key': 'outra-chave',
      accessToken: 'access-123456',
      nested: { password: 'senha', status: 500, secretaria: 'SP' },
    });
    expect(context).not.toContain('Bearer secreto');
    expect(context).not.toContain('sk-123456');
    expect(context).not.toContain('outra-chave');
    expect(context).not.toContain('access-123456');
    expect(context).not.toContain('senha');
    expect(context).toContain('"status":500');
    expect(context).toContain('"secretaria":"SP"');
  });

  it('descarta chaves que podem poluir o prototype do contexto', () => {
    const payload = JSON.parse('{"__proto__":{"poluido":true},"seguro":"ok"}');
    const context = sanitizeDevLogContext(payload);
    expect(context).toContain('"seguro":"ok"');
    expect(context).not.toContain('poluido');
    expect(({} as Record<string, unknown>).poluido).toBeUndefined();
  });

  it('normaliza origem/nível e rejeita mensagem vazia', () => {
    expect(parseDevLogInput({ message: '  erro  ', source: 'hacker', level: 'fatal' })).toEqual({
      source: 'backend',
      level: 'info',
      message: 'erro',
      context: undefined,
    });
    expect(parseDevLogInput({ message: '   ' })).toBeNull();
  });

  it('mantém no máximo 400 eventos e notifica inscritos', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeDevLogs(listener);
    for (let index = 0; index < 405; index += 1) {
      pushDevLog({ message: `evento-${index}`, source: 'test' });
    }
    expect(listDevLogs()).toHaveLength(400);
    expect(listDevLogs()[0]!.message).toBe('evento-5');
    expect(listener).toHaveBeenCalledTimes(405);
    unsubscribe();
  });

  it('espelha console.error/warn e restaura os originais', () => {
    const original = console.error;
    const restore = installConsoleCapture();
    try {
      console.error('falha capturada');
      expect(listDevLogs().at(-1)).toMatchObject({
        source: 'backend',
        level: 'error',
        message: 'falha capturada',
      });
    } finally {
      restore();
    }
    expect(console.error).toBe(original);
  });

  it('captura respostas 4xx/5xx sem duplicar mensagens do próprio endpoint', () => {
    const req = { method: 'GET', path: '/api/v1/questoes' };
    const res = { statusCode: 500, json: vi.fn((body: unknown) => body) };
    const next = vi.fn();
    devLogResponseMiddleware(req as never, res as never, next);
    res.json({ error: 'boom' });
    expect(next).toHaveBeenCalledTimes(1);
    expect(listDevLogs().at(-1)?.message).toContain('/api/v1/questoes → 500: boom');

    clearDevLogs();
    const ignored = { method: 'GET', path: '/api/v1/dev/logs' };
    const ignoredRes = { statusCode: 500, json: vi.fn((body: unknown) => body) };
    devLogResponseMiddleware(ignored as never, ignoredRes as never, vi.fn());
    ignoredRes.json({ error: 'loop' });
    expect(listDevLogs()).toHaveLength(0);

    const withSlash = { method: 'POST', path: '/api/v1/dev/logs/' };
    const slashRes = { statusCode: 429, json: vi.fn((body: unknown) => body) };
    devLogResponseMiddleware(withSlash as never, slashRes as never, vi.fn());
    slashRes.json({ error: 'loop com barra' });
    expect(listDevLogs()).toHaveLength(0);
  });

  it('aceita apenas loopback para ingestão de testes e limita a cota', () => {
    expect(isDevLogEnabled()).toBe(true);
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.10')).toBe(false);

    const ip = `203.0.113.${Math.floor(Math.random() * 200)}`;
    for (let index = 0; index < 120; index += 1) expect(consumeIngestQuota(ip)).toBe(true);
    expect(consumeIngestQuota(ip)).toBe(false);
  });

  it('usa .dev-logs/errors.ndjson como destino padrão', () => {
    delete process.env.DEV_LOG_FILE;
    expect(resolveDevLogFile()).toMatch(/\.dev-logs\/errors\.ndjson$/);
  });

  it('persiste warn/error redacionados em NDJSON e ignora info/debug', () => {
    pushDevLog({ source: 'backend', level: 'info', message: 'informativo' });
    pushDevLog({ source: 'backend', level: 'debug', message: 'detalhe' });
    pushDevLog({
      source: 'browser',
      level: 'error',
      message: 'falha segredo-de-criptografia-de-teste',
      context: { apiKey: 'sk-123456' },
    });
    pushDevLog({ source: 'test', level: 'warn', message: 'aviso de teste' });

    const lines = readFileSync(testLogFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ source: 'browser', level: 'error' });
    expect(lines[0].message).not.toContain('segredo-de-criptografia-de-teste');
    expect(JSON.stringify(lines[0])).not.toContain('sk-123456');
    expect(lines[1]).toMatchObject({ source: 'test', level: 'warn', message: 'aviso de teste' });
  });

  it('rotaciona o arquivo quando passa de 2 MB', () => {
    writeFileSync(testLogFile, 'x'.repeat(2 * 1024 * 1024));
    const event = pushDevLog({ source: 'backend', level: 'error', message: 'nova falha' });
    expect(event).not.toBeNull();
    expect(existsSync(`${testLogFile}.1`)).toBe(true);
    expect(readFileSync(`${testLogFile}.1`, 'utf8')).toContain('xxxx');
    expect(JSON.parse(readFileSync(testLogFile, 'utf8').trim()).message).toBe('nova falha');
  });

  it('não grava em disco quando DEV_LOGS=false', () => {
    process.env.DEV_LOGS = 'false';
    pushDevLog({ source: 'backend', level: 'error', message: 'não persistido' });
    expect(existsSync(testLogFile)).toBe(false);
    delete process.env.DEV_LOGS;
  });

  it('reconhece o arquivo de log, saída padrão e rotações como caminhos bloqueados', () => {
    expect(isDevLogRequestPath('/.dev-logs/errors.ndjson')).toBe(true);
    expect(isDevLogRequestPath('%2Edev-logs/errors.ndjson.2')).toBe(true);
    expect(isDevLogRequestPath('/outro/arquivo.txt')).toBe(false);

    process.env.DEV_LOG_FILE = 'logs/erros.ndjson';
    expect(isDevLogRequestPath('/logs/erros.ndjson')).toBe(true);
    expect(isDevLogRequestPath('/logs/erros.ndjson.1')).toBe(true);
    expect(isDevLogRequestPath('/logs/outra-coisa.ndjson')).toBe(false);
  });
});
