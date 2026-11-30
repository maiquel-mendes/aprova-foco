/** Rotas HTTP da Trilha: autenticadas, sem aceitar userId do corpo. */
import { type Response, Router } from 'express';
import { type AuthRequest, requireAuth } from '../../middleware/auth.ts';
import { TRILHA_MESSAGES } from '../../shared/games/trilha.ts';
import {
  answerTrilha,
  errorResponse,
  finishTrilha,
  listTrilhaSubjects,
  startTrilha,
  TrilhaError,
} from '../gamification/trilha-service.ts';
import { gameRunId } from './helpers/game-run-params.ts';

const invalidRunId = (): Error => new TrilhaError('not_found', TRILHA_MESSAGES.notFound);

/** Tradução de erro em um único lugar para as três rotas. */
async function reply(res: Response, action: () => Promise<unknown>) {
  try {
    res.json(await action());
  } catch (error) {
    const { status, body } = errorResponse(error);
    res.status(status).json(body);
  }
}

export function createTrilhaRouter(): Router {
  const router = Router();

  router.get('/subjects', requireAuth, (_req, res) => reply(res, listTrilhaSubjects));
  router.post('/start', requireAuth, (req: AuthRequest, res) =>
    reply(res, () => startTrilha(req.user!.uid, req.body ?? {})),
  );
  router.post('/:runId/answer', requireAuth, (req: AuthRequest, res) =>
    reply(res, () =>
      answerTrilha(req.user!.uid, gameRunId(req.params.runId, invalidRunId), req.body),
    ),
  );
  router.post('/:runId/finish', requireAuth, (req: AuthRequest, res) =>
    reply(res, () => finishTrilha(req.user!.uid, gameRunId(req.params.runId, invalidRunId))),
  );

  return router;
}
