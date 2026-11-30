import { ARENA_MESSAGES } from '../../../shared/gamification/arena.ts';
import { ArenaError } from '../../gamification/card-game-service.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validação UUID compartilhada; quem chama escolhe o erro do seu domínio. */
export function gameRunId(value: unknown, invalid: () => Error): string {
  const id = String(value ?? '');
  if (!UUID.test(id)) throw invalid();
  return id;
}

/** Compatibilidade da Arena: tipo e mensagem de erro permanecem idênticos. */
export function arenaRunId(value: unknown): string {
  return gameRunId(value, () => new ArenaError('not_found', ARENA_MESSAGES.notFound));
}
