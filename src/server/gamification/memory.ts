/**
 * Regras puras do Jogo da Memória: sem banco, rotas, Express ou React.
 * O tabuleiro deriva da seed e o par é decidido só aqui — no servidor.
 */
import type { MemoryCard } from '../../shared/games/memory.ts';
import type { GameQuestion } from '../repositories/game-pool-query.ts';
import { scoreRun, shuffleBySeed } from './card-game.ts';

export const MEMORY_POOL_SIZE = 8;

/** Fonte formatada a partir do registro da questão; nula quando não há dado real. */
export interface MemorySource {
  title?: string | null;
  board?: string | null;
  year?: number | null;
  sourceKind?: string | null;
}

/** Sem nenhum campo preenchido a linha é omitida: nada é inventado no cliente. */
export function formatSource(source: MemorySource | null | undefined): string | undefined {
  if (!source) return undefined;
  const parts = [
    source.title?.trim(),
    source.board?.trim(),
    source.year ? String(source.year) : undefined,
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) return undefined;
  return parts.join(' · ');
}

export interface MemoryQuestionInput extends Pick<GameQuestion, 'id' | 'subject' | 'topic'> {
  statement: string;
  answer: string;
  source?: string | undefined;
}

/** A posição na ordem embaralhada é o id: o par nunca é inferível pela ordem. */
export function cardIdFor(seed: string, index: number): string {
  return `${seed}:${index}`;
}

interface MemoryPairCard {
  questionId: string;
  side: 'statement' | 'answer';
  card: Omit<MemoryCard, 'cardId'>;
}

/** 16 cartas (8 pares) na ordem embaralhada pela seed; gabarito fica fora do payload. */
export function buildMemoryCards(
  questions: readonly MemoryQuestionInput[],
  seed: string,
): MemoryCard[] {
  return buildMemoryPairCards(questions, seed).map(({ card }, index) => ({
    ...card,
    cardId: cardIdFor(seed, index),
  }));
}

function buildMemoryPairCards(
  questions: readonly MemoryQuestionInput[],
  seed: string,
): MemoryPairCard[] {
  const cards: MemoryPairCard[] = [];
  for (const question of questions) {
    const base = { subject: question.subject, topic: question.topic };
    cards.push({
      questionId: question.id,
      side: 'statement',
      card: { side: 'statement', text: question.statement, ...base },
    });
    cards.push({
      questionId: question.id,
      side: 'answer',
      card: {
        side: 'answer',
        text: question.answer,
        ...base,
        ...(question.source ? { source: question.source } : {}),
      },
    });
  }
  return shuffleBySeed(cards, seed);
}

/** Mapa determinístico cardId -> par, usado só no servidor para validar viradas. */
export function buildMemoryPairMap(
  questions: readonly MemoryQuestionInput[],
  seed: string,
): Map<string, { questionId: string; side: 'statement' | 'answer' }> {
  const pairMap = new Map<string, { questionId: string; side: 'statement' | 'answer' }>();
  buildMemoryPairCards(questions, seed).forEach((entry, index) => {
    pairMap.set(cardIdFor(seed, index), { questionId: entry.questionId, side: entry.side });
  });
  return pairMap;
}

/** Duas cartas: uma de cada lado da mesma questão, ainda não resolvidas. */
export function isMatchingPair(
  pairs: ReadonlyMap<string, { questionId: string; side: 'statement' | 'answer' }>,
  first: string,
  second: string,
): boolean {
  if (first === second) return false;
  const a = pairs.get(first);
  const b = pairs.get(second);
  if (!a || !b) return false;
  return a.questionId === b.questionId && a.side !== b.side;
}

/** Mesma escada de combo da Arena; o XP da Memória é fixo e vive no finish. */
export function scoreMemory(correctFlags: readonly boolean[]): ReturnType<typeof scoreRun> {
  return scoreRun(correctFlags);
}
