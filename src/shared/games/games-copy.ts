/** Textos pt-BR do hub e da Trilha: fonte única, sem repetir literals nos componentes. */

export const GAMES_COPY = {
  eyebrow: 'Modo lúdico',
  title: 'Jogos',
  subtitle: 'Treine com partidas curtas. Escolha a disciplina ou jogue no aleatório.',
  loading: 'Carregando disciplinas…',
  error: 'Não foi possível carregar as disciplinas. Tente novamente.',
  retry: 'Tentar novamente',
  select: 'Escolha um jogo',
  arena: { label: 'Arena de Cartas', hint: '5 cartas · até 60 XP' },
  trilha: { label: 'Trilha do Concurso', hint: 'Cobras e escadas' },
  memoria: { label: 'Jogo da Memória', hint: 'Pares pergunta → resposta · até 30 XP' },
  bingo: { label: 'Bingo de Conceitos', hint: 'Em breve — Entrega C' },
  pickerLabel: 'Matéria / disciplina',
  random: 'Aleatório — todas as disciplinas',
} as const;

export const TRILHA_UI_COPY = {
  eyebrow: 'Modo lúdico · Cobras e escadas',
  preparing: 'Preparando trilha…',
  finish: 'Encerrar trilha',
  correct: (position: number) => `Acertou! Você está na casa ${position}.`,
  wrong: (position: number) => `Errou. Voltou para a casa ${position}.`,
  summary: (correct: number, wrong: number, combo: number) =>
    `Respondidas: ${correct + wrong} · Acertos: ${correct} · Maior sequência: ${combo}`,
  score: (score: number, xp: number, remaining: number) =>
    `Pontuação: ${score} · XP: ${xp} · XP restante hoje: ${remaining}`,
} as const;

export const MEMORY_UI_COPY = {
  eyebrow: 'Modo lúdico · Pares pergunta → resposta',
  preparing: 'Preparando cartas…',
  finish: 'Encerrar partida',
  matched: (pairs: number) => `Pares encontrados: ${pairs}/8`,
  flips: (flips: number) => `Tentativas: ${flips}`,
  score: (score: number, xp: number, remaining: number) =>
    `Pontuação: ${score} · XP: ${xp} · XP restante hoje: ${remaining}`,
} as const;
