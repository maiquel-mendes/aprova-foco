import { eq, sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { accountsTable, authBootstrapClaimsTable, usersTable } from '../db/schema.ts';

/** Claim automático: primeiro cadastro bem-sucedido em banco novo. */
export const FIRST_SIGNUP_CLAIM_KEY = 'first-signup';
/** Claim explícito: e-mail configurado em BOOTSTRAP_ADMIN_EMAIL, inclusive em banco legado. */
export const EXPLICIT_BOOTSTRAP_CLAIM_KEY = 'explicit-bootstrap';

export type BootstrapAction = 'ok' | 'claim-existing' | 'error';

export interface BootstrapDecisionInput {
  firstSignupClaimExists: boolean;
  explicitBootstrapClaimExists: boolean;
  userCount: number;
  bootstrapEmail: string;
  bootstrapUserId: string | null;
}

/**
 * Decisão pura do bootstrap. Um banco com usuários anteriores ao Better Auth
 * não pode eleger silenciosamente o primeiro cadastro novo como admin.
 */
export function decideBootstrapAction({
  firstSignupClaimExists,
  explicitBootstrapClaimExists,
  userCount,
  bootstrapEmail,
  bootstrapUserId,
}: BootstrapDecisionInput): BootstrapAction {
  if (explicitBootstrapClaimExists || firstSignupClaimExists) return 'ok';
  if (userCount === 0) return 'ok';
  if (bootstrapEmail && bootstrapUserId) return 'claim-existing';
  return 'error';
}

function configuredBootstrapEmail(): string {
  return (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
}

async function findClaim(key: string): Promise<{ userId: string } | undefined> {
  const [claim] = await getPgDb()
    .select({ userId: authBootstrapClaimsTable.userId })
    .from(authBootstrapClaimsTable)
    .where(eq(authBootstrapClaimsTable.key, key))
    .limit(1);
  return claim;
}

/** Um bootstrap explícito desativa a eleição automática do primeiro cadastro. */
export async function hasExplicitBootstrapClaim(): Promise<boolean> {
  return Boolean(await findClaim(EXPLICIT_BOOTSTRAP_CLAIM_KEY));
}

/**
 * Remove apenas o claim automático órfão (cadastro que falhou antes de gravar
 * a credencial). O claim explícito nunca é removido: ele representa uma decisão
 * do operador, mesmo que o usuário legado ainda não tenha conta Better Auth.
 */
export async function releaseUnusableFirstSignupClaim(): Promise<void> {
  const claim = await findClaim(FIRST_SIGNUP_CLAIM_KEY);
  if (!claim?.userId) return;

  const [account] = await getPgDb()
    .select({ id: accountsTable.id })
    .from(accountsTable)
    .where(eq(accountsTable.userId, claim.userId))
    .limit(1);
  if (!account) {
    await getPgDb()
      .delete(authBootstrapClaimsTable)
      .where(eq(authBootstrapClaimsTable.key, FIRST_SIGNUP_CLAIM_KEY));
  }
}

/**
 * Executada no start. Bloqueia bancos legados sem decisão explícita.
 * A Branch B não converte hashes scrypt antigos (parâmetros diferentes) para
 * o formato do Better Auth: credenciais precisam ser recriadas.
 */
export async function ensureAuthBootstrapState(): Promise<void> {
  await releaseUnusableFirstSignupClaim();

  const db = getPgDb();
  const bootstrapEmail = configuredBootstrapEmail();
  const firstSignupClaim = await findClaim(FIRST_SIGNUP_CLAIM_KEY);
  const explicitBootstrapClaim = await findClaim(EXPLICIT_BOOTSTRAP_CLAIM_KEY);
  const [{ userCount } = { userCount: 0 }] = await db
    .select({ userCount: sql<number>`count(*)::int` })
    .from(usersTable);

  const [bootstrapUser] = bootstrapEmail
    ? await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(sql`lower(${usersTable.email}) = ${bootstrapEmail}`)
        .limit(1)
    : [];

  const action = decideBootstrapAction({
    firstSignupClaimExists: Boolean(firstSignupClaim),
    explicitBootstrapClaimExists: Boolean(explicitBootstrapClaim),
    userCount,
    bootstrapEmail,
    bootstrapUserId: bootstrapUser?.id ?? null,
  });

  if (action === 'error') {
    throw new Error(
      'Banco com usuários anteriores ao Better Auth detectado sem bootstrap configurado. ' +
        'A Branch B não migra hashes de senha legados. Use um banco novo ou defina ' +
        'BOOTSTRAP_ADMIN_EMAIL com um usuário existente e recrie as credenciais dele.',
    );
  }

  if (explicitBootstrapClaim && firstSignupClaim) {
    await db
      .delete(authBootstrapClaimsTable)
      .where(eq(authBootstrapClaimsTable.key, FIRST_SIGNUP_CLAIM_KEY));
  }

  if (action === 'claim-existing' && bootstrapUser) {
    await db
      .insert(authBootstrapClaimsTable)
      .values({ key: EXPLICIT_BOOTSTRAP_CLAIM_KEY, userId: bootstrapUser.id })
      .onConflictDoNothing();
    await db.update(usersTable).set({ role: 'admin' }).where(eq(usersTable.id, bootstrapUser.id));
  }
}
