/**
 * Carga sintética + EXPLAIN ANALYZE para o plano de escala de questões.
 *
 * Uso (contra um banco de DESENVOLVIMENTO, nunca produção):
 *   DATABASE_URL=postgres://... ALLOW_BENCHMARK=1 npx tsx scripts/benchmark-question-scale.ts
 *
 * Opcional: BENCH_QUESTIONS=100000 (padrão), BENCH_CLEANUP=0 para preservar a carga.
 * Nada é enviado a provedores de IA e nenhuma chave/segredo é impresso.
 */
import { Client } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL é obrigatório.');
if (process.env.ALLOW_BENCHMARK !== '1') {
  throw new Error('Defina ALLOW_BENCHMARK=1 para executar contra um banco de desenvolvimento.');
}

const total = Math.max(1, Math.min(500000, Number(process.env.BENCH_QUESTIONS) || 100000));
const cleanup = process.env.BENCH_CLEANUP !== '0';
const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10000 });

async function main() {
  await client.connect();
  console.log(`Carga sintética: ${total.toLocaleString('pt-BR')} questões.`);

  const started = Date.now();
  const inserted = await client.query<{ inserted: string }>(
    `WITH generated AS (
       SELECT
         'BENCH-' || lpad(g::text, 8, '0') AS code,
         (ARRAY['FGV', 'Cebraspe', 'FCC'])[1 + (g % 3)] AS board,
         'Direito' AS career,
         (ARRAY['Direito Constitucional', 'Direito Administrativo', 'Direito Penal'])[1 + (g % 3)] AS subject,
         'Tema ' || (g % 50) AS topic,
         'Banca ' || (g % 10) AS organ,
         2020 + (g % 6) AS year,
         'Média' AS difficulty,
         'Questão sintética sobre direitos fundamentais e controle de constitucionalidade, item ' || g AS statement,
         jsonb_build_array(
           jsonb_build_object('key', 'A', 'text', 'Alternativa A'),
           jsonb_build_object('key', 'B', 'text', 'Alternativa B'),
           jsonb_build_object('key', 'C', 'text', 'Alternativa C'),
           jsonb_build_object('key', 'D', 'text', 'Alternativa D')
         ) AS options_json,
         (ARRAY['A', 'B', 'C', 'D'])[1 + (g % 4)] AS correct_option,
         'Comentário sintético de benchmark para medição de planner.' AS commentary,
         md5('bench-canonical-' || g) AS canonical_key
       FROM generate_series(1, $1::int) AS g
     )
     INSERT INTO questions (
       code, board, career, subject, topic, organ, year, difficulty,
       statement, options_json, correct_option, commentary, source_type,
       origin, source_kind, status, answer_origin, canonical_key
     )
     SELECT
       code, board, career, subject, topic, organ, year, difficulty,
       statement, options_json, correct_option, commentary, 'benchmark',
       'official_exam', 'concurso', 'approved', 'answer_key', canonical_key
     FROM generated
     ON CONFLICT (canonical_key) DO NOTHING
     RETURNING 'ok' AS inserted`,
    [total],
  );
  console.log(`Inseridas: ${inserted.rowCount} em ${Date.now() - started} ms.`);
  await client.query('ANALYZE questions');

  const plans: { name: string; sql: string; params: unknown[] }[] = [
    {
      name: 'feed filtrado com cursor',
      sql: `EXPLAIN (ANALYZE, BUFFERS)
            SELECT id, code, statement, created_at
            FROM questions
            WHERE status = 'approved' AND board = 'FGV' AND career = 'Direito'
              AND subject = 'Direito Constitucional'
              AND (created_at, id) < ($1::timestamptz, $2::uuid)
            ORDER BY created_at DESC, id DESC LIMIT 20`,
      params: [new Date().toISOString(), '00000000-0000-0000-0000-000000000000'],
    },
    {
      name: 'busca full text',
      sql: `EXPLAIN (ANALYZE, BUFFERS)
            SELECT id, code
            FROM questions
            WHERE status = 'approved'
              AND search_vector @@ websearch_to_tsquery('portuguese', $1)
            ORDER BY created_at DESC LIMIT 20`,
      params: ['direitos fundamentais'],
    },
    {
      name: 'contagem com filtros',
      sql: `EXPLAIN (ANALYZE, BUFFERS)
            SELECT count(*) FROM questions WHERE status = 'approved' AND board = 'FGV'`,
      params: [],
    },
  ];

  for (const plan of plans) {
    const result = await client.query(plan.sql, plan.params);
    console.log(`\n=== ${plan.name} ===`);
    for (const row of result.rows) console.log(String(row['QUERY PLAN']));
  }

  if (cleanup) {
    const removed = await client.query("DELETE FROM questions WHERE code LIKE 'BENCH-%'");
    console.log(`\nLimpeza: ${removed.rowCount} linhas removidas.`);
  } else {
    console.log('\nCarga preservada (BENCH_CLEANUP=0).');
  }
}

main()
  .catch((err) => {
    console.error('Falha no benchmark:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(() => client.end());
