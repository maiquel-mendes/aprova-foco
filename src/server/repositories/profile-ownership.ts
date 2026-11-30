import { and, eq } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { studyProfilesTable } from '../db/schema.ts';

type QueryExecutor = Pick<ReturnType<typeof getPgDb>, 'select'>;

/** Perfil informado no corpo precisa pertencer ao usuário da sessão. */
export async function assertOwnedStudyProfile(
  profileId: string | null | undefined,
  userId: string,
  executor: QueryExecutor = getPgDb(),
): Promise<void> {
  if (!profileId) return;
  const rows = await executor
    .select({ id: studyProfilesTable.id })
    .from(studyProfilesTable)
    .where(and(eq(studyProfilesTable.id, profileId), eq(studyProfilesTable.userId, userId)))
    .limit(1);
  if (rows.length === 0) throw new Error('Perfil de estudo não encontrado para este usuário.');
}
