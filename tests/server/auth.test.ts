import { describe, expect, it } from 'vitest';
import { decideBootstrapAction } from '../../src/server/auth/bootstrap.ts';
import { toHeaders } from '../../src/server/auth/headers.ts';
import {
  getTrustedOrigins,
  isCsrfRequestAllowed,
  isTrustedOrigin,
} from '../../src/server/auth/origins.ts';
import { chooseInitialRole } from '../../src/server/auth/roles.ts';

describe('chooseInitialRole', () => {
  it('promove apenas o e-mail configurado explicitamente como bootstrap', () => {
    expect(
      chooseInitialRole({
        email: '  ADMIN@Example.COM ',
        bootstrapEmail: 'admin@example.com',
      }),
    ).toBe('admin');
  });

  it('mantém user quando não há bootstrap configurado', () => {
    expect(chooseInitialRole({ email: 'primeiro@example.com' })).toBe('user');
  });

  it('não compara com e-mail fixo quando BOOTSTRAP_ADMIN_EMAIL está vazio', () => {
    expect(
      chooseInitialRole({
        email: 'maiquelbsb@gmail.com',
        bootstrapEmail: '',
      }),
    ).toBe('user');
  });
});

describe('decideBootstrapAction', () => {
  const base = {
    firstSignupClaimExists: false,
    explicitBootstrapClaimExists: false,
    userCount: 0,
    bootstrapEmail: '',
    bootstrapUserId: null,
  };

  it('permite banco novo e instalações com qualquer claim registrado', () => {
    expect(decideBootstrapAction(base)).toBe('ok');
    expect(decideBootstrapAction({ ...base, userCount: 5, firstSignupClaimExists: true })).toBe(
      'ok',
    );
    // Claim explícito de usuário legado permanece válido mesmo sem conta Better Auth.
    expect(
      decideBootstrapAction({ ...base, userCount: 5, explicitBootstrapClaimExists: true }),
    ).toBe('ok');
  });

  it('rejeita banco legado sem bootstrap explícito', () => {
    expect(decideBootstrapAction({ ...base, userCount: 3 })).toBe('error');
    expect(
      decideBootstrapAction({
        ...base,
        userCount: 3,
        bootstrapEmail: 'admin@example.com',
      }),
    ).toBe('error');
  });

  it('reivindica o claim explícito para um usuário existente configurado', () => {
    expect(
      decideBootstrapAction({
        ...base,
        userCount: 3,
        bootstrapEmail: 'admin@example.com',
        bootstrapUserId: 'user-1',
      }),
    ).toBe('claim-existing');
  });
});

describe('toHeaders', () => {
  it('converte headers simples e preserva cookie', () => {
    const headers = toHeaders({ cookie: 'better-auth.session_token=abc', host: 'localhost' });
    expect(headers.get('cookie')).toBe('better-auth.session_token=abc');
    expect(headers.get('host')).toBe('localhost');
  });

  it('ignora valores undefined e repete valores em array', () => {
    const headers = toHeaders({ 'x-test': ['a', 'b'], 'x-empty': undefined });
    expect(headers.get('x-test')).toBe('a, b');
    expect(headers.has('x-empty')).toBe(false);
  });
});

describe('origens confiáveis', () => {
  const trusted = ['http://localhost:3000', 'https://aprovafoco.example'];

  it('aceita origem exata e rejeita origem desconhecida', () => {
    expect(isTrustedOrigin('http://localhost:3000', trusted)).toBe(true);
    expect(isTrustedOrigin('https://evil.example', trusted)).toBe(false);
  });

  it('rejeita porta e protocolo diferentes', () => {
    expect(isTrustedOrigin('http://localhost:3100', trusted)).toBe(false);
    expect(isTrustedOrigin('https://localhost:3000', trusted)).toBe(false);
  });

  it('exige Origin ou same-origin em métodos que mutam estado', () => {
    expect(isCsrfRequestAllowed('POST', undefined, undefined, trusted)).toBe(false);
    expect(isCsrfRequestAllowed('POST', 'https://evil.example', undefined, trusted)).toBe(false);
    expect(isCsrfRequestAllowed('POST', 'http://localhost:3000', undefined, trusted)).toBe(true);
    expect(isCsrfRequestAllowed('POST', undefined, 'same-origin', trusted)).toBe(true);
    expect(isCsrfRequestAllowed('GET', undefined, undefined, trusted)).toBe(true);
  });

  it('inclui um padrão seguro quando APP_URL e CORS_ORIGIN estão vazios', () => {
    const previousAppUrl = process.env.APP_URL;
    const previousCorsOrigin = process.env.CORS_ORIGIN;
    delete process.env.APP_URL;
    delete process.env.CORS_ORIGIN;
    try {
      expect(getTrustedOrigins()).toEqual(['http://localhost:3000']);
    } finally {
      if (previousAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = previousAppUrl;
      if (previousCorsOrigin === undefined) delete process.env.CORS_ORIGIN;
      else process.env.CORS_ORIGIN = previousCorsOrigin;
    }
  });
});
