import { ARENA_MESSAGES } from '../../../shared/gamification/arena.ts';
import { ArenaError } from '../../gamification/card-game-service.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valida na fronteira: runId inválido é 404 pt-BR e nunca chega ao banco. */
export function arenaRunId(value: unknown): string {
  const id = String(value ?? '');
  if (!UUID.test(id)) throw new ArenaError('not_found', ARENA_MESSAGES.notFound);
  return id;
}
