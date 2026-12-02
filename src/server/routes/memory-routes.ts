/** Rotas HTTP da Memória: autenticadas, sem aceitar userId do corpo. */
import { type Response, Router } from 'express';
import { type AuthRequest, requireAuth } from '../../middleware/auth.ts';
import { MEMORY_MESSAGES } from '../../shared/games/memory.ts';
import {
  errorResponse,
  finishMemory,
  flipMemory,
  listMemorySubjects,
  MemoryError,
  startMemory,
} from '../gamification/memory-service.ts';
import { gameRunId } from './helpers/game-run-params.ts';

const invalidRunId = (): Error => new MemoryError('not_found', MEMORY_MESSAGES.notFound);

async function reply(res: Response, action: () => Promise<unknown>) {
  try {
    res.json(await action());
  } catch (error) {
    const { status, body } = errorResponse(error);
    res.status(status).json(body);
  }
}

export function createMemoryRouter(): Router {
  const router = Router();

  router.get('/subjects', requireAuth, (_req, res) => reply(res, listMemorySubjects));
  router.post('/start', requireAuth, (req: AuthRequest, res) =>
    reply(res, () => startMemory(req.user!.uid, req.body ?? {})),
  );
  router.post('/:runId/flip', requireAuth, (req: AuthRequest, res) =>
    reply(res, () =>
      flipMemory(req.user!.uid, gameRunId(req.params.runId, invalidRunId), req.body),
    ),
  );
  router.post('/:runId/finish', requireAuth, (req: AuthRequest, res) =>
    reply(res, () => finishMemory(req.user!.uid, gameRunId(req.params.runId, invalidRunId))),
  );

  return router;
}
