/**
 * Normalização canônica de valores de domínio gravados no banco.
 *
 * Centraliza aqui a limpeza de `board`, `career`, `subject`, `topic`, `difficulty`
 * e `questionType` para que valores grafados de forma diferente caiam no mesmo
 * filtro dinâmico (`SELECT DISTINCT`) e na curadoria/detecção de duplicatas.
 *
 * Regras:
 * - Trim + colapso de espaços internos.
 * - Title case consistente para exibição nos <select>.
 * - Nenhum dicionário hardcoded de bancas/carreiras/disciplinas: a extração e
 *   criação de questões é muito dinâmica (dezenas de bancas no Brasil) e esses
 *   valores devem vir do banco, não de constantes no código.
 * - Disciplina semântica: remove prefixos genéricos ("noções de", "introdução à",
 *   etc.) porque o que diferencia a questão é o nível de dificuldade, não o nome
 *   da disciplina.
 * - `difficulty` e `questionType` mantêm dicionários mínimos porque são valores
 *   canônicos fixos do sistema (Fácil/Média/Difícil e multiple_choice/true_false),
 *   não dados externos que crescem com o tempo.
 *
 * Todas as escritas no servidor devem passar por estas funções antes de
 * gravar em `questionsTable`. Os filtros continuam lendo `SELECT DISTINCT`
 * sobre valores já limpos.
 */

const DIFICULDADE_ALIASES: Record<string, string> = {
  'muito facil': 'Muito Fácil',
  'muito fácil': 'Muito Fácil',
  facil: 'Fácil',
  fácil: 'Fácil',
  medio: 'Média',
  média: 'Média',
  media: 'Média',
  dificil: 'Difícil',
  difícil: 'Difícil',
  'muito dificil': 'Muito Difícil',
  'muito difícil': 'Muito Difícil',
};

const QUESTION_TYPE_ALIASES: Record<string, string> = {
  multiple_choice: 'multiple_choice',
  múltipla_escolha: 'multiple_choice',
  multipla_escolha: 'multiple_choice',
  true_false: 'true_false',
  certo_errado: 'true_false',
  certo_ou_errado: 'true_false',
};

export function collapseSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function toTitleCase(value: string): string {
  return value
    .split(' ')
    .map((word) => {
      if (!word) return word;
      const lower = word.toLowerCase();
      // Mantém preposições/artigos minúsculos no meio, exceto a primeira palavra.
      const artigos = ['de', 'da', 'do', 'das', 'dos', 'e', 'à', 'ao', 'a', 'o'];
      if (artigos.includes(lower)) return lower;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Canonização leve de `board` (banca organizadora).
 *
 * Sem dicionário hardcoded: apenas normaliza grafia (trim, espaços, title case)
 * para que variações de formatação caiam no mesmo valor. O valor canônico real
 * vem do banco via `SELECT DISTINCT`.
 */
export function normalizeBoard(value: unknown): string {
  const cleaned = collapseSpaces(String(value ?? ''));
  if (!cleaned) return '';
  return toTitleCase(cleaned);
}

/**
 * Canonização leve de `career` (carreira).
 *
 * Sem dicionário hardcoded: apenas normaliza grafia. O valor canônico real
 * vem do banco via `SELECT DISTINCT`.
 */
export function normalizeCareer(value: unknown): string {
  const cleaned = collapseSpaces(String(value ?? ''));
  if (!cleaned) return '';
  return toTitleCase(cleaned);
}

/**
 * Canonização de `subject` (disciplina).
 *
 * Remove prefixos genéricos que não diferenciam a disciplina (ex.:
 * "noções de direito constitucional" → "direito constitucional") porque o que
 * diferencia a questão é o nível de dificuldade, não o nome da disciplina.
 *
 * Sem dicionário de disciplinas: apenas remove prefixos e aplica title case.
 * O valor canônico real vem do banco via `SELECT DISTINCT`.
 */
export function normalizeSubject(value: unknown): string {
  let cleaned = collapseSpaces(String(value ?? '')).toLowerCase();
  if (!cleaned) return '';

  const DISCIPLINA_PREFIXOS = [
    'noções de ',
    'noção de ',
    'introdução à ',
    'introdução ao ',
    'fundamentos de ',
    'princípios de ',
    'elementos de ',
  ];

  for (const prefixo of DISCIPLINA_PREFIXOS) {
    if (cleaned.startsWith(prefixo)) {
      cleaned = cleaned.slice(prefixo.length);
    }
  }

  return toTitleCase(cleaned);
}

/**
 * Normalização de `difficulty`. Valores canônicos fixos do sistema
 * (Fácil / Média / Difícil), não dados externos que crescem.
 */
export function normalizeDifficulty(value: unknown): string {
  const cleaned = collapseSpaces(String(value ?? '')).toLowerCase();
  if (!cleaned) return 'Média';
  return DIFICULDADE_ALIASES[cleaned] ?? 'Média';
}

/**
 * Normalização de `questionType`. Valores canônicos fixos do sistema
 * (multiple_choice / true_false), não dados externos que crescem.
 */
export function normalizeQuestionType(value: unknown): string {
  const cleaned = collapseSpaces(String(value ?? ''))
    .toLowerCase()
    .replace(/[/\s]/g, '_');
  if (!cleaned) return 'multiple_choice';
  return QUESTION_TYPE_ALIASES[cleaned] ?? 'multiple_choice';
}

/**
 * Aplica normalização aos campos de domínio de uma questão, retornando um
 * objeto pronto para `insert`/`update` em `questionsTable`.
 *
 * Não importa `clampStr` para não criar dependência circular com o arquivo
 * de repositórios; aqui só normaliza, e o chamador ainda aplica `clampStr`
 * nos limites de tamanho quando desejar.
 */
export function normalizeQuestionFields(payload: {
  board?: unknown;
  career?: unknown;
  subject?: unknown;
  topic?: unknown;
  organ?: unknown;
  difficulty?: unknown;
  questionType?: unknown;
}): {
  board: string;
  career: string;
  subject: string;
  topic: string;
  organ: string;
  difficulty: string;
  questionType: string;
} {
  return {
    board: normalizeBoard(payload.board),
    career: normalizeCareer(payload.career),
    subject: normalizeSubject(payload.subject),
    topic: collapseSpaces(String(payload.topic ?? '')),
    organ: collapseSpaces(String(payload.organ ?? '')),
    difficulty: normalizeDifficulty(payload.difficulty),
    questionType: normalizeQuestionType(payload.questionType),
  };
}
