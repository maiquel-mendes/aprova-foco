import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  sessionUserId: null as string | null,
  repos: null as any,
  db: null as any,
}));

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

vi.mock('../../src/server/repositories/PostgresRepository.ts', () => ({
  getPostgresServerRepositories: () => state.repos,
}));

process.env.APP_URL = 'http://localhost:3000';
process.env.CORS_ORIGIN = 'http://localhost:3000';
process.env.AI_PROVIDER_GROQ_API_KEY = 'groq-secret-value-123';
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.DATABASE_URL;

const { createAppServer } = await import('../../src/server/app.ts');

type Bundle = Awaited<ReturnType<typeof createAppServer>>;

let bundle: Bundle;
let baseUrl: string;

function buildDb(userRow: any | null = null) {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          groupBy: () => ({
            orderBy: async () => [],
          }),
          limit: async () => (userRow ? [userRow] : []),
        }),
      }),
    }),
  };
}

function setSession(userId: string | null, role: 'admin' | 'editor' | 'user' = 'user') {
  state.sessionUserId = userId;
  state.db = userId
    ? buildDb({
        id: userId,
        email: `${userId}@example.com`,
        displayName: 'Usuário Teste',
        role,
        level: 1,
      })
    : null;
}

beforeEach(async () => {
  setSession('user-test');
  state.repos = {
    questions: {
      listFilterOptions: vi.fn(),
    },
  } as any;
  bundle = await createAppServer();
  const server = bundle.server.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://localhost:${addr.port}`;
});

afterEach(async () => {
  if (bundle) {
    await bundle.server.close();
  }
});

describe('GET /api/v1/questions/filter-options', () => {
  it('retorna opções dinâmicas do banco para os filtros', async () => {
    const expected: any = {
      boards: ['Cebraspe', 'FGV'],
      careers: ['Tribunais', 'Fiscal'],
      subjects: ['Direito Constitucional'],
      topics: ['Controle de Constitucionalidade'],
      difficulties: ['Fácil', 'Média'],
      sourceTypes: ['curated', 'pdf_import'],
      origins: ['official_exam'],
      sourceKinds: ['concurso'],
      statuses: ['approved'],
      questionTypes: ['multiple_choice'],
      years: [2025],
    };

    vi.mocked(state.repos.questions.listFilterOptions).mockResolvedValue(expected);

    const res = await fetch(`${baseUrl}/api/v1/questions/filter-options`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual(expected);
    expect(state.repos.questions.listFilterOptions).toHaveBeenCalledTimes(1);
  });

  it('exige autenticação', async () => {
    setSession(null);
    const res = await fetch(`${baseUrl}/api/v1/questions/filter-options`);
    expect(res.status).toBe(401);
  });
});
