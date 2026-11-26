import { eq, sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { accountsTable, authBootstrapClaimsTable, usersTable } from '../db/schema.ts';

export const BOOTSTRAP_CLAIM_KEY = 'bootstrap';

export type BootstrapAction = 'ok' | 'claim-existing' | 'error';

export interface BootstrapDecisionInput {
  claimExists: boolean;
  userCount: number;
  bootstrapEmail: string;
  bootstrapUserId: string | null;
}

/**
 * Decisão pura do bootstrap. Um banco com usuários anteriores ao Better Auth
 * não pode eleger silenciosamente o primeiro cadastro novo como admin.
 */
export function decideBootstrapAction({
  claimExists,
  userCount,
  bootstrapEmail,
  bootstrapUserId,
}: BootstrapDecisionInput): BootstrapAction {
  if (claimExists) return 'ok';
  if (userCount === 0) return 'ok';
  if (bootstrapEmail && bootstrapUserId) return 'claim-existing';
  return 'error';
}

function configuredBootstrapEmail(): string {
  return (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
}

/**
 * Remove um claim órfão (usuário criado em um cadastro que falhou antes de
 * gravar a credencial). Assim o próximo cadastro válido pode virar admin.
 */
export async function releaseUnusableBootstrapClaim(): Promise<void> {
  const db = getPgDb();
  const [claim] = await db
    .select({ userId: authBootstrapClaimsTable.userId })
    .from(authBootstrapClaimsTable)
    .where(eq(authBootstrapClaimsTable.key, BOOTSTRAP_CLAIM_KEY))
    .limit(1);
  if (!claim?.userId) return;

  const [account] = await db
    .select({ id: accountsTable.id })
    .from(accountsTable)
    .where(eq(accountsTable.userId, claim.userId))
    .limit(1);
  if (!account) {
    await db
      .delete(authBootstrapClaimsTable)
      .where(eq(authBootstrapClaimsTable.key, BOOTSTRAP_CLAIM_KEY));
  }
}

/**
 * Executada no start. Bloqueia bancos legados sem decisão explícita.
 * A Branch B não converte hashes scrypt antigos (parâmetros diferentes) para
 * o formato do Better Auth: credenciais precisam ser recriadas.
 */
export async function ensureAuthBootstrapState(): Promise<void> {
  const db = getPgDb();
  const bootstrapEmail = configuredBootstrapEmail();

  const [claim] = await db
    .select({ userId: authBootstrapClaimsTable.userId })
    .from(authBootstrapClaimsTable)
    .where(eq(authBootstrapClaimsTable.key, BOOTSTRAP_CLAIM_KEY))
    .limit(1);
  const [{ userCount }] = await db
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
    claimExists: Boolean(claim),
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

  if (action === 'claim-existing' && bootstrapUser) {
    await db
      .insert(authBootstrapClaimsTable)
      .values({ key: BOOTSTRAP_CLAIM_KEY, userId: bootstrapUser.id })
      .onConflictDoNothing();
    await db.update(usersTable).set({ role: 'admin' }).where(eq(usersTable.id, bootstrapUser.id));
  }
}
