import { Router } from 'express';
import { type AuthRequest, requireAuth, requireRole } from '../../middleware/auth.ts';
import type { AiProviderItem } from '../../types.ts';
import { discoverProviderModels, generateWithFallback } from '../ai/router.ts';
import { isGoogleSignInEnabled } from '../auth/index.ts';
import * as arena from '../gamification/card-game-service.ts';
import { PinLimitError } from '../gamification/service.ts';
import { getPostgresServerRepositories } from '../repositories/PostgresRepository.ts';
import {
  pgApproveQuestionAnswer,
  pgDecideDuplicate,
  pgDecideQuestionReview,
  pgListDuplicateCandidates,
  pgListQuestionRevisions,
  pgListReviewQueue,
} from '../repositories/question-curation.ts';
import { withRetry } from '../retry.ts';
import { arenaRunId } from './helpers/arena-params.ts';
import { sessionAuthor } from './helpers/session-author.ts';

const ALLOWED_ROOMS = new Set(['geral', 'tribunais', 'fiscal', 'policial', 'bancos-ti']);

/** Whitelist explícita: ciphertext e qualquer segredo nunca saem da camada servidor. */
function publicProvider(provider: AiProviderItem): AiProviderItem {
  return {
    id: provider.id,
    slug: provider.slug,
    displayName: provider.displayName,
    kind: provider.kind,
    model: provider.model,
    baseUrl: provider.baseUrl,
    preset: provider.preset,
    // Nome de variável legado: não é segredo e habilita "copiar nome da variável" na UI.
    secretRef: provider.secretRef,
    applications: provider.applications,
    keyHint: provider.keyHint,
    tier: provider.tier,
    priority: provider.priority,
    enabled: provider.enabled,
    isRouter: provider.isRouter,
    timeoutMs: provider.timeoutMs,
    maxOutputTokens: provider.maxOutputTokens,
    configured: provider.configured,
    lastTestStatus: provider.lastTestStatus,
    lastTestedAt: provider.lastTestedAt,
    lastTestError: provider.lastTestError,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  };
}

export function createV1Router(): Router {
  const router = Router();
  const repos = getPostgresServerRepositories();

  // Login/registro/saída são endpoints do Better Auth em /api/auth/*.
  router.get('/auth/providers', (_req, res) => {
    res.json({ google: isGoogleSignInEnabled });
  });

  // --- Workspace & Profile ---
  router.get('/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const targetUid =
        req.user!.role === 'admin' && req.query.uid ? String(req.query.uid) : req.user!.uid;
      const user = await repos.users.findById(targetUid);
      res.json({ user });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao carregar usuário.' });
    }
  });

  router.post('/workspace/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const data = await repos.users.syncWorkspace({
        uid: req.user!.uid,
        email: req.user!.email || '',
        displayName: req.user!.name || null,
        photoURL: null,
      });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao sincronizar.' });
    }
  });

  // --- Gamificação (medalhas) ---
  router.get('/gamification/achievements', requireAuth, async (req: AuthRequest, res) => {
    try {
      const achievements = await repos.gamification.listAchievements(req.user!.uid);
      res.json({ achievements });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao carregar medalhas.' });
    }
  });

  router.put('/gamification/achievements/pinned', requireAuth, async (req: AuthRequest, res) => {
    try {
      const keys: unknown = req.body?.badgeKeys;
      if (!Array.isArray(keys) || keys.some((key) => typeof key !== 'string')) {
        res.status(400).json({ error: 'Informe uma lista válida de medalhas.' });
        return;
      }
      const achievements = await repos.gamification.setPinnedAchievements(req.user!.uid, {
        badgeKeys: keys,
      });
      res.json({ achievements });
    } catch (err: any) {
      if (err instanceof PinLimitError) {
        res.status(409).json({ error: err.message });
        return;
      }
      res.status(400).json({ error: err?.message || 'Erro ao fixar medalhas.' });
    }
  });

  router.post('/gamification/card-game/start', requireAuth, async (req: AuthRequest, res) => {
    try {
      res.json(await arena.startCardGame(req.user!.uid));
    } catch (err) {
      const { status, body } = arena.errorResponse(err);
      res.status(status).json(body);
    }
  });
  router.post(
    '/gamification/card-game/:runId/finish',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        res.json(await arena.finishCardGame(req.user!.uid, arenaRunId(req.params.runId), req.body));
      } catch (err) {
        const { status, body } = arena.errorResponse(err);
        res.status(status).json(body);
      }
    },
  );

  router.patch('/me/preferences', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await repos.users.update(req.user!.uid, req.body || {});
      res.json({ user });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao atualizar.' });
    }
  });

  router.post('/me/profiles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const profile = await repos.users.createStudyProfile(req.user!.uid, req.body || {});
      res.status(201).json({ profile });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao criar perfil.' });
    }
  });

  router.post('/me/profiles/:profileId/activate', requireAuth, async (req: AuthRequest, res) => {
    try {
      await repos.users.activateStudyProfile(req.user!.uid, String(req.params.profileId));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao ativar perfil.' });
    }
  });

  // --- Admin User & RBAC Management ---
  router.get('/admin/users', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const users = await repos.users.findAll();
      res.json({ users });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao listar usuários.' });
    }
  });

  router.patch('/admin/users/:userId/role', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const nextRole = req.body?.role;
      if (nextRole !== 'admin' && nextRole !== 'editor' && nextRole !== 'user') {
        return res.status(400).json({ error: 'Permissão inválida.' });
      }
      const user = await repos.users.updateUserRole(String(req.params.userId), nextRole);
      return res.json({ user });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Erro ao alterar perfil.' });
    }
  });

  // --- Admin AI Providers ---
  router.get('/admin/providers/presets', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      res.json(await repos.aiProviders.presets());
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao carregar predefinições.' });
    }
  });

  router.get('/admin/providers', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const providers = await repos.aiProviders.list();
      res.json({ providers: providers.map(publicProvider) });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao listar provedores de IA.' });
    }
  });

  router.get('/admin/providers/:id', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const provider = await repos.aiProviders.findById(String(req.params.id));
      if (!provider) return res.status(404).json({ error: 'Provedor não encontrado.' });
      return res.json({ provider: publicProvider(provider) });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erro ao carregar provedor.' });
    }
  });

  router.post(
    '/admin/providers/models/discover',
    requireAuth,
    requireRole('admin'),
    async (req, res) => {
      // Sem nova rota: `providerId` é um parâmetro opcional do corpo. Com ele,
      // a chave cifrada é resolvida no servidor e nada do cliente a substitui.
      try {
        res.json(await discoverProviderModels(req.body || {}));
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao buscar modelos.' });
      }
    },
  );

  router.post('/admin/providers', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const provider = await repos.aiProviders.create(req.body || {});
      res.status(201).json({ provider: publicProvider(provider) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao criar provedor.' });
    }
  });

  router.patch('/admin/providers/:id', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const provider = await repos.aiProviders.update(String(req.params.id), req.body || {});
      res.json({ provider: publicProvider(provider) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao atualizar provedor.' });
    }
  });

  router.delete('/admin/providers/:id', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      await repos.aiProviders.delete(String(req.params.id));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao excluir provedor.' });
    }
  });

  router.post('/admin/providers/reorder', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const providers = await repos.aiProviders.reorder(req.body?.ids || []);
      res.json({ providers: providers.map(publicProvider) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao reordenar provedores.' });
    }
  });

  router.post('/admin/providers/:id/test', requireAuth, requireRole('admin'), async (req, res) => {
    try {
      const result = await repos.aiProviders.test(String(req.params.id));
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao testar provedor.' });
    }
  });

  // --- Question Bank ---
  router.get('/questions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const filters: Record<string, string | number | boolean> = {};
      if (req.query.board) filters.board = String(req.query.board);
      if (req.query.career) filters.career = String(req.query.career);
      if (req.query.subject) filters.subject = String(req.query.subject);
      if (req.query.difficulty) filters.difficulty = String(req.query.difficulty);
      if (req.query.sourceType) filters.sourceType = String(req.query.sourceType);
      if (req.query.status) filters.status = String(req.query.status);
      if (req.query.reviewStatus) filters.reviewStatus = String(req.query.reviewStatus);
      if (req.query.origin) filters.origin = String(req.query.origin);
      if (req.query.sourceKind) filters.sourceKind = String(req.query.sourceKind);
      if (req.query.search) filters.search = String(req.query.search);
      if (req.query.limit) filters.limitCount = Number(req.query.limit);
      if (req.query.cursor) filters.cursor = String(req.query.cursor);
      if (req.query.orderBy) filters.orderBy = String(req.query.orderBy);
      filters.includeTotal = req.query.includeTotal !== '0';
      if (req.user!.role) filters.viewerRole = req.user!.role;

      const result = await repos.questions.findAll(
        filters as Parameters<typeof repos.questions.findAll>[0],
        { uid: req.user!.uid },
      );
      res.json(result);
    } catch (err: any) {
      const message = err?.message || 'Erro ao buscar questões.';
      res.status(message === 'Cursor inválido.' ? 400 : 500).json({ error: message });
    }
  });

  router.get('/questions/offline-pack', requireAuth, async (_req, res) => {
    try {
      const questions = await repos.questions.fetchOfflinePack();
      res.json({ questions });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no pacote offline.' });
    }
  });

  router.get('/questions/filter-options', requireAuth, async (_req, res) => {
    try {
      const options = await repos.questions.listFilterOptions();
      res.json(options);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao carregar opções de filtro.' });
    }
  });

  router.get(
    '/questions/review-queue',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req, res) => {
      try {
        const items = await pgListReviewQueue(req.query.limit ? Number(req.query.limit) : 50);
        res.json({ items });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Erro na fila de curadoria.' });
      }
    },
  );

  router.get(
    '/questions/duplicates',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req, res) => {
      try {
        const items = await pgListDuplicateCandidates(
          req.query.limit ? Number(req.query.limit) : 50,
        );
        res.json({ items });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Erro nas duplicatas.' });
      }
    },
  );

  router.post(
    '/questions/duplicates/:id/decide',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const decision = req.body?.decision === 'merge' ? 'merge' : 'keep_both';
        await pgDecideDuplicate(String(req.params.id), req.user!.uid, decision);
        res.json({ ok: true });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao decidir duplicata.' });
      }
    },
  );

  router.put('/questions/:id/bookmark', requireAuth, async (req: AuthRequest, res) => {
    try {
      const context: { uid: string; role?: string } = { uid: req.user!.uid };
      if (req.user!.role) context.role = req.user!.role;
      await repos.questions.setBookmark(
        String(req.params.id),
        req.body?.isBookmarked === true,
        context,
      );
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao salvar favorito.' });
    }
  });

  router.get('/questions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const context: { uid: string; role?: string } = { uid: req.user!.uid };
      if (req.user!.role) context.role = req.user!.role;
      const question = await repos.questions.findById(String(req.params.id), context);
      if (!question) {
        return res.status(404).json({ error: 'Questão não encontrada.' });
      }
      return res.json({ question });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erro ao buscar questão.' });
    }
  });

  router.get(
    '/questions/:id/revisions',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req, res) => {
      try {
        const items = await pgListQuestionRevisions(String(req.params.id));
        res.json({ items });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Erro no histórico de revisões.' });
      }
    },
  );

  router.post(
    '/questions/:id/approve-answer',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const result = await pgApproveQuestionAnswer(
          String(req.params.id),
          req.user!.uid,
          req.body?.note ? String(req.body.note) : undefined,
        );
        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao aprovar resposta.' });
      }
    },
  );

  router.post(
    '/questions/:id/review',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const allowed = ['approved', 'rejected', 'in_review'];
        const decision = allowed.includes(String(req.body?.decision))
          ? (String(req.body.decision) as 'approved' | 'rejected' | 'in_review')
          : 'in_review';
        const result = await pgDecideQuestionReview(
          String(req.params.id),
          req.user!.uid,
          decision,
          req.body?.note ? String(req.body.note) : undefined,
        );
        res.json(result);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro na revisão.' });
      }
    },
  );

  router.post(
    '/questions/review/batch',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const { questionIds, decision, note } = req.body || {};
        if (!Array.isArray(questionIds) || questionIds.length === 0) {
          res.status(400).json({ error: 'Informe ao menos uma questão.' });
          return;
        }
        if (questionIds.length > 50) {
          res.status(400).json({ error: 'Máximo de 50 questões por lote.' });
          return;
        }
        const allowed = ['approved', 'rejected', 'in_review'];
        const dec = allowed.includes(String(decision))
          ? (String(decision) as 'approved' | 'rejected' | 'in_review')
          : 'approved';
        const results: Array<
          { id: string; status: string; version: number } | { id: string; error: string }
        > = [];
        for (const id of questionIds) {
          try {
            const result = await pgDecideQuestionReview(
              String(id),
              req.user!.uid,
              dec,
              note ? String(note) : undefined,
            );
            results.push({ id, status: result.status, version: result.version });
          } catch (err: any) {
            // Se aprovou diretamente e a resposta inferida ainda não foi aprovada,
            // aprova primeiro a resposta e depois aprova a questão.
            if (
              dec === 'approved' &&
              err?.message?.includes('Resposta inferida precisa ser aprovada')
            ) {
              try {
                await pgApproveQuestionAnswer(
                  String(id),
                  req.user!.uid,
                  note ? String(note) : undefined,
                );
                const second = await pgDecideQuestionReview(
                  String(id),
                  req.user!.uid,
                  dec,
                  note ? String(note) : undefined,
                );
                results.push({ id, status: second.status, version: second.version });
              } catch (err2: any) {
                results.push({ id, error: err2?.message || 'Erro na revisão.' });
              }
            } else {
              results.push({ id, error: err?.message || 'Erro na revisão.' });
            }
          }
        }
        res.json({ results, processed: results.length });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Erro na revisão em lote.' });
      }
    },
  );

  router.post(
    '/questions',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const question = await repos.questions.create(req.body || {}, {
          uid: req.user!.uid,
        });
        res.status(201).json({ question });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao criar questão.' });
      }
    },
  );

  router.put(
    '/questions/:id',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const question = await repos.questions.update(String(req.params.id), req.body || {}, {
          uid: req.user!.uid,
        });
        res.json({ question });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao editar questão.' });
      }
    },
  );

  router.delete(
    '/questions/:id',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        await repos.questions.delete(String(req.params.id), { uid: req.user!.uid });
        res.json({ ok: true });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao excluir.' });
      }
    },
  );

  router.post('/questions/:id/attempt', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await repos.questions.submitAttempt(
        req.user!.uid,
        {
          questionId: String(req.params.id),
          selectedOption: String(req.body?.selectedOption || ''),
          timeSpentSec: req.body?.timeSpentSec,
          profileId: req.body?.profileId || null,
          ...(typeof req.body?.isBookmarked === 'boolean'
            ? { isBookmarked: req.body.isBookmarked }
            : {}),
        },
        req.user!.role,
      );
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao registrar.' });
    }
  });

  router.post('/questions/:id/reset-answer', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await repos.questions.resetAnswer(
        req.user!.uid,
        String(req.params.id),
        req.user!.role,
      );
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao apagar a resposta.' });
    }
  });

  // --- PDF Imports ---
  router.get('/pdfs/history', requireAuth, requireRole('admin', 'editor'), async (_req, res) => {
    try {
      const imports = await repos.pdfImports.findAll();
      res.json({ imports });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no histórico.' });
    }
  });

  router.get('/pdfs/:id', requireAuth, requireRole('admin', 'editor'), async (req, res) => {
    try {
      const pdfImport = await repos.pdfImports.findById(String(req.params.id));
      res.json({ pdfImport });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao buscar PDF.' });
    }
  });

  router.post(
    '/pdfs/commit',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res) => {
      try {
        const result = await repos.pdfImports.create(req.body || {}, {
          uid: req.user!.uid,
        });
        const user = await repos.users.findById(req.user!.uid);
        res.status(201).json({
          insertedCount: result.extractedCount,
          user,
        });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao gravar PDF.' });
      }
    },
  );

  router.delete('/pdfs/:id', requireAuth, requireRole('admin', 'editor'), async (req, res) => {
    try {
      await repos.pdfImports.delete(String(req.params.id));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao excluir PDF.' });
    }
  });

  // --- Scraper History ---
  router.get('/scraper/history', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const jobs = await repos.scraper.listHistory();
      res.json({ jobs });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro nas coletas.' });
    }
  });

  router.post(
    '/scraper/commit',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const result = await repos.scraper.saveScraped(req.user!.uid, req.body || {});
        res.status(201).json(result);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao salvar coleta.' });
      }
    },
  );

  router.get('/scraper/sources', requireAuth, requireRole('admin'), async (_req, res) => {
    try {
      const sources = await repos.scraper.listSources();
      res.json({ sources });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao listar fontes.' });
    }
  });

  router.post(
    '/scraper/sources',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        const source = await repos.scraper.createSource(req.user!.uid, req.body || {});
        res.status(201).json(source);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao cadastrar fonte.' });
      }
    },
  );

  router.delete(
    '/scraper/sources/:id',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      try {
        await repos.scraper.deleteSource(String(req.params.id));
        res.json({ ok: true });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Erro ao excluir fonte.' });
      }
    },
  );

  router.post(
    '/scraper/search-sources',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res) => {
      const controller = new AbortController();
      res.once('close', () => {
        if (!res.writableEnded) controller.abort();
      });
      try {
        const { query, board, career } = req.body || {};
        if (!query || typeof query !== 'string') {
          res.status(400).json({ error: 'Informe o termo de busca.' });
          return;
        }
        const result = await withRetry(
          () =>
            generateWithFallback({
              prompt: JSON.stringify({
                query,
                board: board || 'Cebraspe',
                career: career || 'Tribunais',
              }),
              systemInstruction:
                'Você é um especialista em portais oficiais de concursos públicos no Brasil. ' +
                'Dado um termo de busca, retorne APENAS um array JSON válido com até 5 fontes oficiais ' +
                'reais de provas de concursos. Cada item: { name, url, board, career, reason }. ' +
                'Não invente URLs que não existam. Priorize portais oficiais (cebraspe.org.br, ' +
                'conhecimento.fgv.br, concursosfcc.com.br, vunesp.com.br, cesgranrio.org.br, gov.br). ' +
                'Retorne apenas o array JSON, sem texto adicional.',
              application: 'scraper',
              maxOutputTokens: 2048,
              timeoutMs: 15_000,
              signal: controller.signal,
            }),
          { attempts: 2, baseMs: 300, maxMs: 1500, signal: controller.signal },
        );
        const text = result.text;
        let sources: Array<{
          name: string;
          url: string;
          board: string;
          career: string;
          reason: string;
        }> = [];
        try {
          const parsed = JSON.parse(text);
          sources = Array.isArray(parsed) ? parsed : [];
        } catch {
          sources = [];
        }
        res.json({ sources });
      } catch (err: any) {
        if (controller.signal.aborted) {
          res.status(400).json({ error: 'Busca cancelada pelo usuário.' });
          return;
        }
        res.status(500).json({ error: err?.message || 'Erro ao buscar fontes com IA.' });
      }
    },
  );

  // --- Mock Exams & Rankings ---
  router.get('/mock-exams', requireAuth, async (req: AuthRequest, res) => {
    try {
      const data = await repos.mockExams.findAll(undefined, {
        uid: req.user!.uid,
      });
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro nos simulados.' });
    }
  });

  router.get('/mock-exams/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const exam = await repos.mockExams.findById(String(req.params.id), {
        uid: req.user!.uid,
      });
      res.json({ exam });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro ao buscar simulado.' });
    }
  });

  router.post('/mock-exams/submit', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await repos.mockExams.submit(req.user!.uid, {
        title: String(req.body?.title || 'Simulado'),
        board: String(req.body?.board || 'Todas'),
        career: String(req.body?.career || 'Todas'),
        durationMinutes: Number(req.body?.durationMinutes) || 20,
        elapsedSeconds: Number(req.body?.elapsedSeconds) || 0,
        cebraspePenalty: Boolean(req.body?.cebraspePenalty),
        questionIds: Array.isArray(req.body?.questionIds) ? req.body.questionIds.map(String) : [],
        answers: req.body?.answers || {},
      });
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro no simulado.' });
    }
  });

  // --- Analytics, Schedules & Backup ---
  router.get('/analytics', requireAuth, async (req: AuthRequest, res) => {
    try {
      const data = await repos.dashboard.getAnalytics(req.user!.uid);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro nos dados.' });
    }
  });

  router.get('/schedules', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schedules = await repos.dashboard.listSchedules(req.user!.uid);
      res.json({ schedules });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no cronograma.' });
    }
  });

  router.post('/schedules', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schedule = await repos.dashboard.createSchedule(req.user!.uid, req.body || {});
      res.status(201).json({ schedule });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao agendar.' });
    }
  });

  router.patch('/schedules/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const schedule = await repos.dashboard.updateSchedule(
        req.user!.uid,
        String(req.params.id),
        req.body || {},
      );
      res.json({ schedule });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao atualizar.' });
    }
  });

  router.delete('/schedules/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await repos.dashboard.deleteSchedule(req.user!.uid, String(req.params.id));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao remover.' });
    }
  });

  router.get('/backup/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const backup = await repos.dashboard.exportBackup(req.user!.uid);
      res.json(backup);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no backup.' });
    }
  });

  // --- Community Forum & Chat ---
  router.get('/forum', requireAuth, async (_req, res) => {
    try {
      const posts = await repos.community.listForumPosts();
      res.json({ posts });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Erro no fórum.' });
    }
  });

  router.post('/forum', requireAuth, async (req: AuthRequest, res) => {
    try {
      const author = sessionAuthor(req);
      const post = await repos.community.createForumPost(author.uid, author.name, req.body || {});
      res.status(201).json({ post });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao publicar.' });
    }
  });

  router.post('/forum/:postId/reply', requireAuth, async (req: AuthRequest, res) => {
    try {
      const post = await repos.community.replyForumPost(
        String(req.params.postId),
        sessionAuthor(req).name,
        String(req.body?.text || ''),
      );
      res.json({ post });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao responder.' });
    }
  });

  router.post('/forum/:postId/upvote', requireAuth, async (req, res) => {
    try {
      const post = await repos.community.upvoteForumPost(String(req.params.postId));
      res.json({ post });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Erro ao curtir.' });
    }
  });

  router.get('/chat/:room', requireAuth, async (req, res) => {
    const room = String(req.params.room || 'geral');
    if (!ALLOWED_ROOMS.has(room)) {
      return res.status(400).json({ error: 'Sala inválida.' });
    }
    try {
      const messages = await repos.community.listChatMessages(room);
      return res.json({ messages });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erro no chat.' });
    }
  });

  router.post('/chat/:room', requireAuth, async (req: AuthRequest, res) => {
    const room = String(req.params.room || 'geral');
    if (!ALLOWED_ROOMS.has(room)) {
      return res.status(400).json({ error: 'Sala inválida.' });
    }
    try {
      const author = sessionAuthor(req);
      const message = await repos.community.saveChatMessage(
        author.uid,
        author.name,
        author.level,
        room,
        String(req.body?.message || ''),
      );
      return res.status(201).json({ message });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Erro ao enviar.' });
    }
  });

  return router;
}
