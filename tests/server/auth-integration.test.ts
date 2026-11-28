import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXPLICIT_BOOTSTRAP_CLAIM_KEY,
  ensureAuthBootstrapState,
  FIRST_SIGNUP_CLAIM_KEY,
} from '../../src/server/auth/bootstrap.ts';
import { authBootstrapClaimsTable, usersTable } from '../../src/server/db/schema.ts';
import { createTestDb } from '../helpers/test-db.ts';

const APP_URL = 'http://localhost:3000';
const testState = vi.hoisted(() => ({ db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => testState.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado em testes');
  },
}));

// AUTH_SECRET é lido quando auth/index.ts é importado.
process.env.AUTH_SECRET = 'test-only-secret-with-at-least-32-characters-1234567890';
process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.DATABASE_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.GEMINI_API_KEY;

const testDb = await createTestDb();
testState.db = testDb.db;

// O adapter do Better Auth captura o db na importação; por isso o banco já existe.
const { auth } = await import('../../src/server/auth/index.ts');

function signUp(email: string) {
  return auth.handler(
    new Request(`${APP_URL}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: APP_URL },
      body: JSON.stringify({ email, password: 'Senha@12345', name: 'Usuário de teste' }),
    }),
  );
}

function signIn(email: string) {
  return auth.handler(
    new Request(`${APP_URL}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: APP_URL },
      body: JSON.stringify({ email, password: 'Senha@12345' }),
    }),
  );
}

function getSession(cookie: string) {
  return auth.handler(
    new Request(`${APP_URL}/api/auth/get-session`, {
      headers: { origin: APP_URL, cookie },
    }),
  );
}

function sessionCookie(response: Response): string {
  return response.headers.get('set-cookie')?.split(';')[0] ?? '';
}

describe('Better Auth — bootstrap claims em banco em memória', () => {
  beforeEach(async () => {
    await testDb.reset();
    delete process.env.BOOTSTRAP_ADMIN_EMAIL;
  });

  afterAll(async () => {
    await testDb.close();
    testState.db = null;
    delete process.env.BOOTSTRAP_ADMIN_EMAIL;
  });

  it('elege o primeiro cadastro e mantém os seguintes como user', async () => {
    const signUpResponse = await signUp('primeiro@example.test');
    expect(signUpResponse.status).toBe(200);

    const rawCookie = signUpResponse.headers.get('set-cookie') ?? '';
    const cookie = sessionCookie(signUpResponse);
    expect(cookie).toMatch(/^better-auth\.session_token=/);
    expect(rawCookie).toContain('HttpOnly');

    const sessionResponse = await getSession(cookie);
    expect(sessionResponse.status).toBe(200);
    const session = await sessionResponse.json();
    expect(session.user.email).toBe('primeiro@example.test');

    const signInResponse = await signIn('primeiro@example.test');
    expect(signInResponse.status).toBe(200);
    expect(sessionCookie(signInResponse)).toMatch(/^better-auth\.session_token=/);

    const [first] = await testDb.db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, 'primeiro@example.test'));
    expect(first!.role).toBe('admin');

    const secondResponse = await signUp('segundo@example.test');
    expect(secondResponse.status).toBe(200);
    const [second] = await testDb.db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, 'segundo@example.test'));
    expect(second!.role).toBe('user');

    const claims = await testDb.db.select().from(authBootstrapClaimsTable);
    expect(claims).toHaveLength(1);
    expect(claims[0]!).toMatchObject({ key: FIRST_SIGNUP_CLAIM_KEY, userId: first!.id });
  });

  it('libera claim órfão de cadastro falho antes de eleger o próximo usuário', async () => {
    const orphanId = randomUUID();
    await testDb.db
      .insert(usersTable)
      .values({ id: orphanId, email: 'orfao@example.test', displayName: 'Órfão' });
    await testDb.db
      .insert(authBootstrapClaimsTable)
      .values({ key: FIRST_SIGNUP_CLAIM_KEY, userId: orphanId });

    const response = await signUp('novo@example.test');
    expect(response.status).toBe(200);

    const [novo] = await testDb.db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, 'novo@example.test'));
    const claims = await testDb.db.select().from(authBootstrapClaimsTable);
    expect(novo!.role).toBe('admin');
    expect(claims).toHaveLength(1);
    expect(claims[0]!).toMatchObject({ key: FIRST_SIGNUP_CLAIM_KEY, userId: novo!.id });
  });

  it('claim explícito desativa a eleição automática de admin', async () => {
    const legacyId = randomUUID();
    await testDb.db
      .insert(usersTable)
      .values({ id: legacyId, email: 'legacy@example.test', displayName: 'Legado' });
    process.env.BOOTSTRAP_ADMIN_EMAIL = '  LEGACY@Example.test  ';

    await ensureAuthBootstrapState();

    const [legacy] = await testDb.db.select().from(usersTable).where(eq(usersTable.id, legacyId));
    expect(legacy!.role).toBe('admin');

    const response = await signUp('posterior@example.test');
    expect(response.status).toBe(200);

    const [posterior] = await testDb.db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, 'posterior@example.test'));
    expect(posterior!.role).toBe('user');

    const claims = await testDb.db.select().from(authBootstrapClaimsTable);
    expect(claims).toHaveLength(1);
    expect(claims[0]!).toMatchObject({ key: EXPLICIT_BOOTSTRAP_CLAIM_KEY, userId: legacyId });
  });

  it('bloqueia banco legado sem decisão explícita e não grava claims', async () => {
    await testDb.db
      .insert(usersTable)
      .values({ id: randomUUID(), email: 'antigo@example.test', displayName: 'Antigo' });

    await expect(ensureAuthBootstrapState()).rejects.toThrow(/Banco com usuários anteriores/);

    const claims = await testDb.db.select().from(authBootstrapClaimsTable);
    expect(claims).toHaveLength(0);
  });
});
