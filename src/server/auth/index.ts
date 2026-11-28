import { randomUUID } from 'node:crypto';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import {
  accountsTable,
  authBootstrapClaimsTable,
  sessionsTable,
  usersTable,
  verificationsTable,
} from '../db/schema.ts';
import {
  FIRST_SIGNUP_CLAIM_KEY,
  hasExplicitBootstrapClaim,
  releaseUnusableFirstSignupClaim,
} from './bootstrap.ts';
import { getTrustedOrigins } from './origins.ts';
import { chooseInitialRole } from './roles.ts';

const DAY_IN_SECONDS = 60 * 60 * 24;

export function getAuthSecret(): string {
  const secret = (process.env.AUTH_SECRET || '').trim();
  if (secret.length < 32) {
    throw new Error(
      'AUTH_SECRET é obrigatório e deve ter pelo menos 32 caracteres. Gere com: openssl rand -hex 32',
    );
  }
  return secret;
}

function resolveBaseUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').trim().replace(/\/$/, '');
}

const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
export const isGoogleSignInEnabled = Boolean(googleClientId && googleClientSecret);

export const auth = betterAuth({
  secret: getAuthSecret(),
  baseURL: resolveBaseUrl(),
  trustedOrigins: getTrustedOrigins(),
  database: drizzleAdapter(getPgDb(), {
    provider: 'pg',
    schema: {
      user: usersTable,
      session: sessionsTable,
      account: accountsTable,
      verification: verificationsTable,
    },
  }),
  user: {
    modelName: 'user',
    fields: {
      name: 'displayName',
      image: 'avatarUrl',
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    autoSignIn: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  ...(isGoogleSignInEnabled
    ? {
        socialProviders: {
          google: { clientId: googleClientId, clientSecret: googleClientSecret },
        },
      }
    : {}),
  session: {
    expiresIn: DAY_IN_SECONDS * 7,
    updateAge: DAY_IN_SECONDS,
  },
  plugins: [admin({ defaultRole: 'user', adminRoles: ['admin'] })],
  // UUIDs reais para as colunas uuid do Drizzle. A opção `database.generateId: 'uuid'`
  // do Better Auth omite o id no insert (o driver pg "suporta" UUID) e quebra as
  // tabelas com primary key uuid; a função explícita evita isso.
  advanced: { database: { generateId: () => randomUUID() } },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          await releaseUnusableFirstSignupClaim();
          const role = chooseInitialRole({
            email: user.email,
            bootstrapEmail: process.env.BOOTSTRAP_ADMIN_EMAIL ?? null,
          });
          return { data: { ...user, role } };
        },
        after: async (user) => {
          // Bootstrap explícito desativa a eleição automática: um cadastro novo
          // nunca pode herdar admin só porque o claim automático está livre.
          if (await hasExplicitBootstrapClaim()) return;

          // `INSERT ... ON CONFLICT DO NOTHING` é atômico: apenas um cadastro
          // concorrente consegue reivindicar o papel de primeiro admin.
          const db = getPgDb();
          const [claim] = await db
            .insert(authBootstrapClaimsTable)
            .values({ key: FIRST_SIGNUP_CLAIM_KEY, userId: user.id })
            .onConflictDoNothing()
            .returning({ userId: authBootstrapClaimsTable.userId });
          if (claim?.userId === user.id) {
            await db.update(usersTable).set({ role: 'admin' }).where(eq(usersTable.id, user.id));
          }
        },
      },
    },
  },
});
