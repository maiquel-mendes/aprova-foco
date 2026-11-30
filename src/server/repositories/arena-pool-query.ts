/** Amostragem e hidratação do pool da Arena: só 5 cartas saem do banco. */
import { inArray, sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { questionsTable } from '../db/schema.ts';
import { HAND_SIZE } from '../gamification/card-game.ts';

type QueryExecutor = Pick<ReturnType<typeof getPgDb>, 'select' | 'execute'>;

export type ArenaQuestion = {
  id: string;
  code: string;
  subject: string;
  topic: string;
  difficulty: string;
  statement: string;
  options: { key: string; text: string }[];
  correctOption: string;
};

/** Pool aprovado, deduplicado por chave canônica, com gabarito válido. */
export async function pgDrawArenaQuestionIds(
  seed: string,
  executor: QueryExecutor = getPgDb(),
): Promise<string[]> {
  const result = await executor.execute(sql`
    select id from (
      select distinct on (coalesce(${questionsTable.canonicalKey}, ${questionsTable.id}::text)) id
      from ${questionsTable}
      where ${questionsTable.status} = 'approved'
        and jsonb_array_length(${questionsTable.optionsJson}) >= 2
        and exists (
          select 1 from jsonb_array_elements(${questionsTable.optionsJson}) as option
          where option ->> 'key' = ${questionsTable.correctOption}
        )
      order by coalesce(${questionsTable.canonicalKey}, ${questionsTable.id}::text), ${questionsTable.id}
    ) as pool
    order by md5(id::text || ${seed})
    limit ${HAND_SIZE}
  `);
  return (result.rows as Array<{ id: string }>).map((row) => row.id);
}

/** Hidrata só as cartas sorteadas, mantendo a ordem da mão gravada na run. */
export async function pgHydrateArenaCards(
  questionIds: string[],
  executor: QueryExecutor = getPgDb(),
): Promise<ArenaQuestion[]> {
  if (questionIds.length === 0) return [];
  const rows = (await executor
    .select({
      id: questionsTable.id,
      code: questionsTable.code,
      subject: questionsTable.subject,
      topic: questionsTable.topic,
      difficulty: questionsTable.difficulty,
      statement: questionsTable.statement,
      options: questionsTable.optionsJson,
      correctOption: questionsTable.correctOption,
    })
    .from(questionsTable)
    .where(inArray(questionsTable.id, questionIds))) as ArenaQuestion[];
  const byId = new Map(rows.map((row) => [row.id, row] as const));
  return questionIds.map((id) => byId.get(id)).filter((card): card is ArenaQuestion => !!card);
}
