/**
 * Pool compartilhado dos jogos: amostragem no SQL e hidratação limitada.
 * `DISTINCT ON` por chave canônica e gabarito válido preservam a regra da Arena.
 */
import { inArray, sql } from 'drizzle-orm';
import { getPgDb } from '../db/client.ts';
import { questionsTable } from '../db/schema.ts';
import { HAND_SIZE } from '../gamification/card-game.ts';

type QueryExecutor = Pick<ReturnType<typeof getPgDb>, 'select' | 'execute'>;

export type GameQuestion = {
  id: string;
  code: string;
  subject: string;
  topic: string;
  difficulty: string;
  statement: string;
  options: { key: string; text: string }[];
  correctOption: string;
};

export interface DrawGameOptions {
  /** Disciplina escolhida no seletor; ausente/null = aleatório. */
  subject?: string | null;
  /** Diferencia casas da Trilha com a mesma seed (índice da casa). */
  salt?: string;
  /** Tamanho da mão; a Arena usa 5, a Trilha pede 1 por casa. */
  size?: number;
}

/** Filtro único do pool aprovado: nenhuma regra é repetida entre consultas. */
function approvedPool(subject: string | null) {
  return sql`
    from ${questionsTable}
    where ${questionsTable.status} = 'approved'
      and jsonb_array_length(${questionsTable.optionsJson}) >= 2
      and exists (
        select 1 from jsonb_array_elements(${questionsTable.optionsJson}) as option
        where option ->> 'key' = ${questionsTable.correctOption}
      )
      ${subject ? sql`and ${questionsTable.subject} = ${subject}` : sql``}
  `;
}

const poolOrder = sql`order by coalesce(${questionsTable.canonicalKey}, ${questionsTable.id}::text), ${questionsTable.id}`;

/** Sorteia só os ids necessários; um `salt` fixo torna cada casa determinística. */
export async function pgDrawGameQuestionIds(
  seed: string,
  options: DrawGameOptions = {},
  executor: QueryExecutor = getPgDb(),
): Promise<string[]> {
  const { subject = null, salt = '', size = HAND_SIZE } = options;
  const result = await executor.execute(sql`
    select id from (
      select distinct on (coalesce(${questionsTable.canonicalKey}, ${questionsTable.id}::text)) id
      ${approvedPool(subject)}
      ${poolOrder}
    ) as pool
    order by md5(id::text || ${seed} || ${salt})
    limit ${size}
  `);
  return (result.rows as Array<{ id: string }>).map((row) => row.id);
}

/** Hidrata só as cartas sorteadas, mantendo a ordem gravada na run. */
export async function pgHydrateGameCards(
  questionIds: string[],
  executor: QueryExecutor = getPgDb(),
): Promise<GameQuestion[]> {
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
    .where(inArray(questionsTable.id, questionIds))) as GameQuestion[];
  const byId = new Map(rows.map((row) => [row.id, row] as const));
  return questionIds.map((id) => byId.get(id)).filter((card): card is GameQuestion => !!card);
}

/** Pool mínimo por disciplina: estado vazio honesto antes de iniciar a partida. */
export async function pgCountGamePool(
  subject: string | null = null,
  executor: Pick<ReturnType<typeof getPgDb>, 'execute'> = getPgDb(),
): Promise<number> {
  const result = await executor.execute(sql`
    select count(*)::int as total from (
      select distinct on (coalesce(${questionsTable.canonicalKey}, ${questionsTable.id}::text)) id
      ${approvedPool(subject)}
      ${poolOrder}
    ) as pool
  `);
  return Number((result.rows as Array<{ total: number }>)[0]?.total ?? 0);
}
