/** Disciplinas derivadas do pool aprovado: seletor sem lista duplicada na UI. */
import { sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { questionsTable } from '../db/schema.ts';

export async function pgListGameSubjects(
  executor: Pick<ReturnType<typeof getPgDb>, 'execute'> = getPgDb(),
): Promise<string[]> {
  const result = await executor.execute(sql`
    select distinct ${questionsTable.subject} as subject
    from ${questionsTable}
    where ${questionsTable.status} = 'approved'
      and jsonb_array_length(${questionsTable.optionsJson}) >= 2
    order by subject
  `);
  return (result.rows as Array<{ subject: string }>).map((row) => row.subject);
}
