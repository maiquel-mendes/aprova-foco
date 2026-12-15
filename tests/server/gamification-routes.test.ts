import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OTHER_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const BADGE_KEYS = ['streak_3', 'first_question', 'pdf_creator'];

const state = vi.hoisted(() => ({ sessionUserId: null as string | null, db: null as any }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado neste teste');
  },
}));

vi.mock('../../src/server/auth/index.ts', () => ({
  auth: {
    api: {
      getSession: async () => (state.sessionUserId ? { user: { id: state.sessionUserId } } : null),
    },
    handler: async () => new Response('{}', { status: 200 }),
  },
  isGoogleSignInEnabled: false,
}));

process.env.APP_URL = APP_URL;
process.env.CORS_ORIGIN = APP_URL;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const testDb = await import('../helpers/test-db.ts').then((helper) => helper.createTestDb());
state.db = testDb.db;
const schema = await import('../../src/server/db/schema.ts');
const { createAppServer } = await import('../../src/server/app.ts');

const headers = {
  origin: APP_URL,
  cookie: 'better-auth.session_token=test-only',
  'content-type': 'application/json',
};

async function setSession(userId: string | null) {
  state.sessionUserId = userId;
}

describe('rotas de gamificação', () => {
  let bundle: Awaited<ReturnType<typeof createAppServer>>;
  let baseUrl: string;

  beforeEach(async () => {
    await testDb.reset();
    await testDb.db.insert(schema.usersTable).values([
      { id: USER_ID, email: 'sessao@example.test', role: 'user' },
      { id: OTHER_USER_ID, email: 'outro@example.test', role: 'user' },
    ]);
    for (const badgeKey of [...BADGE_KEYS, 'simulado_finisher']) {
      await testDb.db.insert(schema.achievementsTable).values({
        userId: USER_ID,
        badgeKey,
        title: badgeKey,
        description: badgeKey,
      });
    }
    bundle = createAppServer();
    await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(bundle.server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    bundle.wss?.close();
    bundle.server.closeAllConnections?.();
    await new Promise<void>((resolve) => bundle.server.close(() => resolve()));
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('exige sessão para listar medalhas', async () => {
    await setSession(null);
    const anonymous = await fetch(`${baseUrl}/api/v1/gamification/achievements`, { headers });
    expect(anonymous.status).toBe(401);

    await setSession(USER_ID);
    const response = await fetch(`${baseUrl}/api/v1/gamification/achievements`, { headers });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { achievements: { badgeKey: string }[] };
    expect(payload.achievements).toHaveLength(12);
  });

  it('fixa no máximo 3 medalhas com 409 em pt-BR', async () => {
    await setSession(USER_ID);

    const denied = await fetch(`${baseUrl}/api/v1/gamification/achievements/pinned`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ badgeKeys: [...BADGE_KEYS, 'simulado_finisher'] }),
    });
    expect(denied.status).toBe(409);
    const error = (await denied.json()) as { error: string };
    expect(error.error).toBe('Você pode fixar no máximo 3 medalhas.');

    const accepted = await fetch(`${baseUrl}/api/v1/gamification/achievements/pinned`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ badgeKeys: BADGE_KEYS }),
    });
    expect(accepted.status).toBe(200);
    const payload = (await accepted.json()) as {
      achievements: { badgeKey: string; pinned: boolean }[];
    };
    expect(payload.achievements.filter((badge) => badge.pinned)).toHaveLength(3);
  });

  it('ignora userId do corpo e rejeita payload inválido', async () => {
    await setSession(USER_ID);

    const invalid = await fetch(`${baseUrl}/api/v1/gamification/achievements/pinned`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ badgeKeys: 'streak_3' }),
    });
    expect(invalid.status).toBe(400);

    const accepted = await fetch(`${baseUrl}/api/v1/gamification/achievements/pinned`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ badgeKeys: BADGE_KEYS.slice(0, 1), userId: OTHER_USER_ID }),
    });
    expect(accepted.status).toBe(200);

    const sessionRows = await testDb.db
      .select({ pinned: schema.achievementsTable.pinned })
      .from(schema.achievementsTable)
      .where(eq(schema.achievementsTable.userId, USER_ID));
    const otherRows = await testDb.db
      .select({ pinned: schema.achievementsTable.pinned })
      .from(schema.achievementsTable)
      .where(eq(schema.achievementsTable.userId, OTHER_USER_ID));
    expect(sessionRows.filter((row) => row.pinned)).toHaveLength(1);
    expect(otherRows).toHaveLength(0);
  });
});
