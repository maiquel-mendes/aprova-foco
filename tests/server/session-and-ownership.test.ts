import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const APP_URL = 'http://localhost:3000';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OTHER_USER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const QUESTION_ID = '10000000-0000-4000-8000-000000000001';

const state = vi.hoisted(() => ({ db: null as any, sessionUserId: null as string | null }));

vi.mock('../../src/server/db/client.ts', () => ({
  getPgDb: () => state.db,
  getPgPool: () => {
    throw new Error('getPgPool não deve ser usado nestes testes');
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
const { pgSubmitAttempt } = await import('../../src/server/repositories/postgres.ts');
const { createAppServer } = await import('../../src/server/app.ts');

let baseUrl = '';
let bundle: Awaited<ReturnType<typeof createAppServer>>;

async function seed() {
  await testDb.reset();
  await testDb.db.insert(schema.usersTable).values([
    {
      id: USER_ID,
      email: 'sessao@example.test',
      displayName: 'Nome da Sessão',
      role: 'user',
      level: 7,
    },
    { id: OTHER_USER_ID, email: 'outro@example.test', role: 'user' },
  ]);
  await testDb.db.insert(schema.questionsTable).values({
    id: QUESTION_ID,
    code: 'Q1',
    board: 'FGV',
    career: 'Tribunais',
    subject: 'Direito Constitucional',
    topic: 'Direitos fundamentais',
    organ: 'FGV',
    year: 2025,
    difficulty: 'medio',
    statement: 'Enunciado',
    optionsJson: [
      { key: 'A', text: 'A' },
      { key: 'B', text: 'B' },
    ],
    correctOption: 'A',
    commentary: 'Comentário',
    status: 'approved',
  });
  const [profile] = await testDb.db
    .insert(schema.studyProfilesTable)
    .values({ userId: USER_ID, name: 'Meu perfil', career: 'Tribunais', targetBoard: 'FGV' })
    .returning();
  return profile!.id;
}

function post(path: string, body: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { origin: APP_URL, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('identidade da sessão e posse de perfil', () => {
  beforeEach(async () => {
    await seed();
    state.sessionUserId = USER_ID;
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

  it('ignora authorName e authorLevel forjados no fórum e no chat', async () => {
    expect(
      (
        await post('/api/v1/forum', {
          title: 'Dúvida real',
          body: 'Conteúdo da dúvida',
          subject: 'Direito Constitucional',
          authorName: 'Forged',
          authorLevel: 999,
        })
      ).status,
    ).toBe(201);

    const chat = await post('/api/v1/chat/geral', {
      room: 'geral',
      message: 'Mensagem real',
      authorName: 'Forged',
      authorLevel: 999,
    });
    expect(chat.status).toBe(201);

    const [forumPost] = await testDb.db.select().from(schema.forumPostsTable);
    expect(forumPost!.authorName).toBe('Nome da Sessão');
    const [message] = await testDb.db.select().from(schema.chatMessagesTable);
    expect(message!.authorName).toBe('Nome da Sessão');
    expect(message!.authorLevel).toBe(7);
  });

  it('ignora planTier enviado pelo cliente no PATCH de preferências', async () => {
    const response = await fetch(`${baseUrl}/api/v1/me/preferences`, {
      method: 'PATCH',
      headers: { origin: APP_URL, 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Nome Atualizado', planTier: 'free' }),
    });
    expect(response.status).toBe(200);

    const [user] = await testDb.db
      .select()
      .from(schema.usersTable)
      .where(eq(schema.usersTable.id, USER_ID));
    expect(user!.displayName).toBe('Nome Atualizado');
    expect(user!.planTier).toBe('premium_trial');
  });

  it('rejeita profileId de outro usuário antes de gravar a tentativa', async () => {
    const [foreign] = await testDb.db
      .insert(schema.studyProfilesTable)
      .values({
        userId: OTHER_USER_ID,
        name: 'Perfil alheio',
        career: 'Tribunais',
        targetBoard: 'FGV',
      })
      .returning();

    await expect(
      pgSubmitAttempt(USER_ID, {
        questionId: QUESTION_ID,
        selectedOption: 'A',
        profileId: foreign!.id,
      }),
    ).rejects.toThrow('Perfil de estudo não encontrado para este usuário.');
    expect(await testDb.db.select().from(schema.questionAttemptsTable)).toHaveLength(0);
  });
});
