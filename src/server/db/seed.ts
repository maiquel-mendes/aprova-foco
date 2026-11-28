import { sql } from 'drizzle-orm';
import { SEED_QUESTIONS } from '../../lib/seedQuestions.ts';
import { getPgDb } from './client.ts';
import { questionsTable, scrapeJobsTable, scrapeSourcesTable } from './schema.ts';

const OFFICIAL_SEED_SOURCES = [
  {
    sourceName: 'Portal Oficial Cebraspe — Provas Aplicadas',
    sourceUrl: 'https://www.cebraspe.org.br/concursos',
    board: 'Cebraspe',
    career: 'Tribunais',
    description: 'Provas aplicadas pela banca Cebraspe (CESPE/UnB).',
  },
  {
    sourceName: 'FGV Conhecimento — Cadernos Públicos',
    sourceUrl: 'https://conhecimento.fgv.br/concursos',
    board: 'FGV',
    career: 'Fiscal',
    description: 'Cadernos de provas oficiais da Fundação Getulio Vargas.',
  },
  {
    sourceName: 'FCC — Concursos e Seleções',
    sourceUrl: 'https://concursosfcc.com.br',
    board: 'FCC',
    career: 'Tribunais',
    description: 'Provas oficiais da Fundação Carlos Chagas.',
  },
  {
    sourceName: 'Vunesp — Concursos Públicos',
    sourceUrl: 'https://www.vunesp.com.br',
    board: 'Vunesp',
    career: 'Tribunais',
    description: 'Provas oficiais da Fundação para o Vestibular da Universidade Estadual Paulista.',
  },
  {
    sourceName: 'Cesgranrio — Concursos',
    sourceUrl: 'https://www.cesgranrio.org.br',
    board: 'Cesgranrio',
    career: 'Tribunais',
    description: 'Provas oficiais do Centro Cesgranrio.',
  },
];

let seeded = false;

export async function ensurePostgresSeeded(adminUserId?: string): Promise<void> {
  if (seeded) return;
  const db = getPgDb();

  const [{ count } = { count: 0 }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(questionsTable);

  if (count === 0) {
    await db.insert(questionsTable).values(
      SEED_QUESTIONS.map((q) => ({
        code: q.code,
        board: q.board,
        career: q.career,
        subject: q.subject,
        topic: q.topic,
        organ: q.organ,
        year: q.year,
        difficulty: q.difficulty,
        questionType: q.questionType,
        statement: q.statement,
        optionsJson: q.optionsJson,
        correctOption: q.correctOption,
        commentary: q.commentary,
        sourceType: 'curated',
        createdByUserId: adminUserId || null,
      })),
    );

    if (adminUserId) {
      const [{ jobsCount } = { jobsCount: 0 }] = await db
        .select({ jobsCount: sql<number>`count(*)::int` })
        .from(scrapeJobsTable);
      if (jobsCount === 0) {
        await db.insert(scrapeJobsTable).values([
          {
            userId: adminUserId,
            sourceName: 'Portal Oficial Cebraspe — Provas Aplicadas',
            sourceUrl: 'https://www.cebraspe.org.br/concursos',
            board: 'Cebraspe',
            career: 'Tribunais',
            questionsImported: 8,
            status: 'completed',
            summary:
              'Sincronização inicial concluída com validação automática de gabarito e comentários.',
          },
          {
            userId: adminUserId,
            sourceName: 'FGV Conhecimento — Cadernos Públicos',
            sourceUrl: 'https://conhecimento.fgv.br/concursos',
            board: 'FGV',
            career: 'Fiscal',
            questionsImported: 6,
            status: 'completed',
            summary:
              'Acervo de Direito Tributário e Português atualizado a partir do portal oficial.',
          },
        ]);
      }

      // Popula fontes oficiais no banco (substitui presets hardcoded removidos do runtime).
      const [{ sourcesCount } = { sourcesCount: 0 }] = await db
        .select({ sourcesCount: sql<number>`count(*)::int` })
        .from(scrapeSourcesTable);
      if (sourcesCount === 0) {
        await db.insert(scrapeSourcesTable).values(
          OFFICIAL_SEED_SOURCES.map((s) => ({
            userId: adminUserId,
            sourceName: s.sourceName,
            sourceUrl: s.sourceUrl,
            board: s.board,
            career: s.career,
            description: s.description,
            isCustom: false,
          })),
        );
      }
    }
  }

  seeded = true;
}
