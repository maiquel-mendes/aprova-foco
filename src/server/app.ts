import http from 'node:http';
import { toNodeHandler } from 'better-auth/node';
import express, { type Express, type RequestHandler } from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type AuthPrincipal,
  type AuthRequest,
  requireAuth,
  requireRole,
  resolveSessionPrincipal,
} from '../middleware/auth.ts';
import { auth } from './auth/index.ts';
import { getTrustedOrigins, isCsrfRequestAllowed, isTrustedOrigin } from './auth/origins.ts';
import { devLogResponseMiddleware, isDevLogEnabled, isDevLogRequestPath } from './dev-log.ts';
import { createDevLogRouter, DEV_LOG_PAGE_HTML } from './dev-log-routes.ts';
import {
  extractQuestionsFromPdf,
  generateAdaptiveDiagnosis,
  generateQuestionTutorReply,
} from './gemini.ts';
import { securityHeaders } from './middleware/security-headers.ts';
import { MAX_ANSWER_KEY_URL_BYTES } from './pdf/answer-key-lookup.ts';
import { classifyExam } from './pdf/classify.ts';
import { readPdfLayouts } from './pdf/reader.ts';
import { downloadPdfFromUrl, PdfUrlError } from './pdf/url-download.ts';
import { PdfValidationError, validatePdfBuffer } from './pdf-validation.ts';
import { sanitizePromptData } from './prompt-safety.ts';
import { API_RATE_LIMIT_RULES, createRateLimiter, createSessionRateLimiter } from './rate-limit.ts';
import { createMemoryRouter } from './routes/memory-routes.ts';
import { createTrilhaRouter } from './routes/trilha-routes.ts';
import { createV1Router } from './routes/v1.ts';
import { scrapeMultipleSources, scrapeOfficialPortalQuestions } from './scraper.ts';

/** Nome de arquivo apresentável para um PDF obtido por link. */
function fileNameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const last = parsed.pathname.split('/').filter(Boolean).pop() ?? '';
    const decoded = decodeURIComponent(last).replace(/[^\w.\- ]+/g, '_');
    return decoded.toLowerCase().endsWith('.pdf') ? decoded : `${decoded || 'documento'}.pdf`;
  } catch {
    return 'documento.pdf';
  }
}

/** Aborta o trabalho em andamento quando o cliente fecha a requisição. */
function requestAbortController(res: import('express').Response): AbortController {
  const controller = new AbortController();
  res.once('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller;
}

/**
 * Chat desabilitado em produção serverless (Vercel/Neon) por padrão.
 * Habilita apenas quando CHAT_ENABLED=true é declarado explicitamente.
 * Em desenvolvimento local o padrão é ON.
 */
export function isChatEnabled(): boolean {
  if (process.env.VERCEL === '1' || process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined) {
    return process.env.CHAT_ENABLED === 'true';
  }
  return process.env.CHAT_ENABLED !== 'false';
}

export interface ChatClientMeta {
  ws: WebSocket;
  room: string;
  uid: string;
  displayName: string;
  level: number;
}

export interface AppServerBundle {
  app: Express;
  server: http.Server;
  /** null quando o chat está desabilitado (serverless/prod por padrão). */
  wss: WebSocketServer | null;
  /** null quando o chat está desabilitado (serverless/prod por padrão). */
  wsClients: Set<ChatClientMeta> | null;
}

/**
 * Monta apenas o app HTTP (Express + middlewares + rotas, incluindo /api/health)
 * sem criar WebSocket nem listen. Reutilizável tanto no entrypoint local
 * (server.ts) quanto no entrypoint serverless (api/index.ts).
 */
export function createHttpApp(): Express {
  const app = express();
  app.use(securityHeaders);

  // O Vite em middleware mode serve arquivos da raiz do projeto. Bloqueie o
  // NDJSON antes de qualquer middleware: o painel continua restrito a admin.
  app.use((req, res, next) => {
    if (isDevLogRequestPath(req.path)) return res.status(404).end();
    return next();
  });

  // Dev-only: espelha respostas 4xx/5xx para o buffer. Vem primeiro para cobrir
  // também CSRF, rate limit e erros de auth, sem depender de body parser.
  app.use(devLogResponseMiddleware);

  // Somente confia em X-Forwarded-For quando o operador declara a quantidade
  // de proxies à frente do app (ex.: 1 no Cloud Run). Padrão: não confiar.
  const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || '0', 10);
  if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }

  const allowedCorsOrigin = (process.env.CORS_ORIGIN || '').trim();
  if (allowedCorsOrigin && allowedCorsOrigin !== '*') {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && origin === allowedCorsOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
      if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
      }
      return next();
    });
  }

  // Antes do body parser e do Better Auth: evita desserializar até 4 MB de uma
  // requisição que será rejeitada por 429, e limita também login/registro.
  app.use(createRateLimiter(API_RATE_LIMIT_RULES));

  // O handler do Better Auth precisa da stream original: mountar antes do body parser.
  app.use('/api/auth', toNodeHandler(auth));
  app.use(express.json({ limit: '4mb' }));

  // Rotas próprias com cookie HttpOnly precisam de defesa CSRF explícita:
  // o middleware de CORS não impede submissões cross-site de formulários.
  const trustedOrigins = getTrustedOrigins();
  app.use((req, res, next) => {
    if (
      !isCsrfRequestAllowed(
        req.method,
        req.headers.origin,
        req.headers['sec-fetch-site'],
        trustedOrigins,
      )
    ) {
      return res.status(403).json({ error: 'Origem não autorizada.' });
    }
    return next();
  });

  // Depois do CSRF: separa as cotas por sessão validada, sem confiar no valor
  // bruto do cookie (que qualquer cliente pode rotacionar para burlar o limite).
  app.use(createSessionRateLimiter(API_RATE_LIMIT_RULES));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
        cb(null, true);
      } else {
        cb(new Error('Apenas arquivos PDF são suportados.'));
      }
    },
  });

  const uploadPdf: RequestHandler = (req, res, next) => {
    upload.fields([
      { name: 'file', maxCount: 1 },
      { name: 'answerKeyFile', maxCount: 1 },
    ])(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        res.status(status).json({
          error:
            status === 413
              ? 'PDF excede o limite de 15 MB.'
              : 'Não foi possível receber o arquivo enviado.',
        });
        return;
      }
      if (error instanceof Error) {
        res.status(400).json({ error: error.message });
        return;
      }
      next(error);
    });
  };

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'aprovafoco-api',
      driver: 'postgres',
      chatEnabled: isChatEnabled(),
    });
  });

  if (isDevLogEnabled()) {
    app.get('/dev/logs', requireAuth, requireRole('admin'), (_req, res) => {
      res.type('html').send(DEV_LOG_PAGE_HTML);
    });
    app.use('/api/v1/dev/logs', createDevLogRouter());
  }

  // Trilha montada antes do router legado: v1.ts permanece intocável (937/937).
  app.use('/api/v1/gamification/memory', createMemoryRouter());
  app.use('/api/v1/gamification/trilha', createTrilhaRouter());
  app.use('/api/v1', createV1Router());

  app.post(
    '/api/pdfs/extract',
    requireAuth,
    requireRole('admin', 'editor'),
    uploadPdf,
    async (req: AuthRequest, res): Promise<void> => {
      const abortController = requestAbortController(res);
      try {
        const uploaded = req.files as Record<string, Express.Multer.File[]> | undefined;
        const file = uploaded?.file?.[0];
        const sourceUrl = String(req.body?.sourceUrl || '').trim();

        // Upload e link produzem o mesmo `file`, para o resto da rota não ter
        // dois caminhos: o PDF baixado é tratado exatamente como o enviado.
        let pdfFile = file;
        if (!pdfFile && sourceUrl) {
          const downloaded = await downloadPdfFromUrl(sourceUrl, abortController.signal);
          pdfFile = {
            originalname: fileNameFromUrl(downloaded.finalUrl),
            mimetype: 'application/pdf',
            buffer: downloaded.buffer,
            size: downloaded.buffer.length,
          } as Express.Multer.File;
        }

        if (!pdfFile) {
          res.status(400).json({ error: 'Selecione um arquivo PDF ou informe o link do arquivo.' });
          return;
        }

        validatePdfBuffer(pdfFile.buffer);
        const answerKeyFile = uploaded?.answerKeyFile?.[0];
        if (answerKeyFile) validatePdfBuffer(answerKeyFile.buffer);

        const answerKeyUrl = String(req.body?.answerKeyUrl || '').trim();
        // O gabarito por URL vira o mesmo buffer do upload: não existe caminho
        // paralelo de leitura nem de aplicação.
        const answerKeyDownload =
          !answerKeyFile && answerKeyUrl
            ? await downloadPdfFromUrl(answerKeyUrl, abortController.signal, {
                maxBytes: MAX_ANSWER_KEY_URL_BYTES,
              })
            : null;
        const answerKeyBuffer = answerKeyFile?.buffer ?? answerKeyDownload?.buffer;
        if (answerKeyBuffer) validatePdfBuffer(answerKeyBuffer);

        const title = sanitizePromptData(
          String(req.body?.title || '').trim() || pdfFile.originalname.replace(/\.pdf$/i, ''),
          300,
        );
        const board = sanitizePromptData(String(req.body?.board || 'FGV'), 100);
        const career = sanitizePromptData(String(req.body?.career || 'Tribunais'), 100);
        const subject = sanitizePromptData(String(req.body?.subject || ''), 120);
        const topic = sanitizePromptData(String(req.body?.topic || ''), 120);
        const yearValue = Number(req.body?.year);
        const year =
          Number.isFinite(yearValue) && yearValue >= 1990 && yearValue <= 2035
            ? Math.trunc(yearValue)
            : new Date().getFullYear();

        const result = await extractQuestionsFromPdf(
          pdfFile.buffer,
          {
            title,
            board,
            career,
            year,
            subject,
            topic,
            answerKeyText: sanitizePromptData(String(req.body?.answerKeyText || ''), 8000),
            answerKeyBuffer,
            answerKeyLookup: !answerKeyBuffer,
          },
          abortController.signal,
        );

        res.json({
          fileName: pdfFile.originalname,
          answerKeyFileName:
            answerKeyFile?.originalname ||
            (answerKeyDownload ? fileNameFromUrl(answerKeyDownload.finalUrl) : null),
          title,
          board,
          career,
          year,
          ...result,
          extracted: result.questions,
        });
      } catch (error: unknown) {
        if (abortController.signal.aborted) {
          res.status(400).json({ error: 'Extração cancelada pelo usuário.' });
          return;
        }
        if (error instanceof PdfValidationError || error instanceof PdfUrlError) {
          res.status(400).json({ error: error.message });
          return;
        }
        console.error('PDF extraction failed:', error);
        res.status(500).json({
          error: 'Falha ao processar o PDF com IA. Verifique o arquivo e tente novamente.',
        });
      }
    },
  );

  /**
   * Extração a partir de um link: baixa o PDF e devolve a análise do conteúdo.
   *
   * A classificação de conteúdo substitui a antiga allowlist de domínio: o
   * porteiro passou a ser "isto é uma prova?", não "este domínio é oficial?".
   * As travas de rede continuam no download (IP resolvido, redirect
   * revalidado, teto de tamanho e magic bytes).
   */
  app.post(
    '/api/pdfs/inspect-url',
    requireAuth,
    requireRole('admin', 'editor'),
    async (req: AuthRequest, res): Promise<void> => {
      const abortController = requestAbortController(res);
      try {
        const url = String(req.body?.url || '').trim();
        if (!url) {
          res.status(400).json({ error: 'Informe o link do PDF.' });
          return;
        }

        const downloaded = await downloadPdfFromUrl(url, abortController.signal);
        const layouts = await readPdfLayouts(downloaded.buffer).catch(() => []);
        const classification = classifyExam(layouts);

        res.json({
          finalUrl: downloaded.finalUrl,
          sizeBytes: downloaded.buffer.length,
          contentType: downloaded.contentType,
          pages: layouts.length,
          classification,
        });
      } catch (error: unknown) {
        if (abortController.signal.aborted) {
          res.status(400).json({ error: 'Download cancelado pelo usuário.' });
          return;
        }
        if (error instanceof PdfUrlError || error instanceof PdfValidationError) {
          res.status(400).json({ error: error.message });
          return;
        }
        console.error('pdf url inspection failed:', error);
        res.status(500).json({ error: 'Não foi possível analisar o link informado.' });
      }
    },
  );

  app.post(
    '/api/scraper/run',
    requireAuth,
    requireRole('admin'),
    async (req: AuthRequest, res): Promise<void> => {
      const abortController = requestAbortController(res);
      try {
        const body = req.body ?? {};

        // Suporte a múltiplas fontes em paralelo (formato novo) ou fonte única (formato antigo).
        const sources = body.sources
          ? Array.isArray(body.sources)
            ? body.sources
            : [body.sources]
          : null;

        if (sources && sources.length > 0) {
          const srcs = sources as Array<{
            sourceName?: unknown;
            sourceUrl?: unknown;
            board?: unknown;
            career?: unknown;
            quantity?: unknown;
          }>;
          const paramsList = srcs.map((s) => ({
            sourceName: String(s.sourceName || 'Portal Oficial'),
            sourceUrl: String(s.sourceUrl || ''),
            board: String(s.board || ''),
            career: String(s.career || ''),
            quantity: s.quantity as number | undefined,
          }));

          if (paramsList.some((p) => !p.sourceUrl || !p.board || !p.career)) {
            res.status(400).json({ error: 'Cada fonte precisa de URL, banca e carreira.' });
            return;
          }

          const result = await scrapeMultipleSources(paramsList, fetch, abortController.signal);
          res.json({
            mode: 'multiple',
            totalQuestions: result.totalQuestions,
            results: result.results,
            cancelled: abortController.signal.aborted,
          });
          return;
        }

        // Formato antigo: fonte única
        const { sourceName, sourceUrl, board, career } = body;
        if (!sourceUrl || !board || !career) {
          res.status(400).json({ error: 'Informe URL oficial, banca e carreira.' });
          return;
        }

        const scrapeResult = await scrapeOfficialPortalQuestions(
          {
            sourceName: String(sourceName || 'Portal Oficial'),
            sourceUrl: String(sourceUrl),
            board: String(board),
            career: String(career),
            quantity: typeof body.quantity === 'number' && body.quantity > 0 ? body.quantity : 4,
          },
          fetch,
          abortController.signal,
        );

        res.json({
          cancelled: abortController.signal.aborted,
          mode: 'single',
          sourceName: String(sourceName || 'Portal Oficial'),
          sourceUrl: String(sourceUrl),
          board: String(board),
          career: String(career),
          summary: scrapeResult.summary,
          questions: scrapeResult.questions,
          metrics: scrapeResult.metrics,
        });
      } catch (error: any) {
        if (abortController.signal.aborted) {
          res.status(400).json({ error: 'Coleta cancelada pelo usuário.' });
          return;
        }
        console.error('Scrape job failed:', error);
        res.status(400).json({
          error: error?.message || 'Não foi possível concluir a coleta oficial.',
        });
      }
    },
  );

  app.post(
    '/api/ai/adaptive-plan',
    requireAuth,
    requireRole('user', 'editor', 'admin'),
    async (req: AuthRequest, res): Promise<void> => {
      try {
        const {
          profileName = 'Preparação Geral',
          career = 'Tribunais',
          targetBoard = 'FGV',
          subjectStats = [],
          recentErrors = [],
        } = req.body ?? {};

        const diagnosis = await generateAdaptiveDiagnosis({
          profileName: String(profileName),
          career: String(career),
          targetBoard: String(targetBoard),
          subjectStats: Array.isArray(subjectStats) ? subjectStats : [],
          recentErrors: Array.isArray(recentErrors) ? recentErrors : [],
        });

        res.json({ diagnosis });
      } catch (error: any) {
        console.error('Adaptive AI failed:', error);
        res.status(500).json({
          error: error?.message || 'Erro ao gerar diagnóstico adaptativo com IA.',
        });
      }
    },
  );

  app.post(
    '/api/ai/explain-question',
    requireAuth,
    requireRole('user', 'editor', 'admin'),
    async (req: AuthRequest, res): Promise<void> => {
      try {
        const { statement, board, subject, correctOption, commentary, userQuestion } =
          req.body ?? {};

        if (!statement || !correctOption) {
          res.status(400).json({ error: 'Dados da questão ausentes.' });
          return;
        }

        const reply = await generateQuestionTutorReply({
          statement: String(statement),
          board: String(board || 'FGV'),
          subject: String(subject || 'Geral'),
          correctOption: String(correctOption),
          commentary: String(commentary || ''),
          userQuestion: String(userQuestion || 'Explique os detalhes deste gabarito.'),
        });
        res.json({ reply });
      } catch (error: any) {
        console.error('Tutor AI failed:', error);
        res.status(500).json({ error: error?.message || 'Erro ao consultar tutor IA.' });
      }
    },
  );

  return app;
}

const ALLOWED_CHAT_ROOMS = new Set(['geral', 'tribunais', 'fiscal', 'policial', 'bancos-ti']);

function broadcastWsEvent(
  wsClients: Set<ChatClientMeta>,
  type: string,
  payload: unknown,
  room?: string,
) {
  const frame = JSON.stringify({ type, payload });
  for (const client of wsClients) {
    if (client.ws.readyState === WebSocket.OPEN && (!room || client.room === room)) {
      client.ws.send(frame);
    }
  }
}

function broadcastPresence(wsClients: Set<ChatClientMeta>, room: string) {
  const onlineInRoom = Array.from(wsClients)
    .filter((c) => c.room === room)
    .map((c) => ({ name: c.displayName, level: c.level }));
  broadcastWsEvent(wsClients, 'presence:update', { room, users: onlineInRoom }, room);
}

function attachChatClient(
  ws: WebSocket,
  requestUrl: string,
  principal: AuthPrincipal,
  wsClients: Set<ChatClientMeta>,
) {
  const url = new URL(requestUrl || '/ws', 'http://localhost:3000');
  const room = url.searchParams.get('room') || 'geral';
  if (!ALLOWED_CHAT_ROOMS.has(room)) {
    ws.close(1008, 'Sala inválida.');
    return;
  }

  const meta: ChatClientMeta = {
    ws,
    room,
    uid: principal.uid,
    displayName: (principal.name || principal.email?.split('@')[0] || 'Estudante').slice(0, 60),
    level: Math.max(1, Math.min(1000, principal.level || 1)),
  };

  wsClients.add(meta);
  broadcastPresence(wsClients, meta.room);

  ws.on('message', (raw) => {
    try {
      const parsed = JSON.parse(raw.toString());
      if (parsed.type === 'room:switch' && typeof parsed.room === 'string') {
        if (!ALLOWED_CHAT_ROOMS.has(parsed.room)) return;
        const oldRoom = meta.room;
        meta.room = parsed.room;
        broadcastPresence(wsClients, oldRoom);
        broadcastPresence(wsClients, meta.room);
        return;
      }

      if (parsed.type === 'chat:send' && parsed.message) {
        const cleanMsg = String(parsed.message).trim().slice(0, 800);
        if (!cleanMsg) return;

        // Identidade e nível vêm da sessão, nunca do frame do cliente.
        const payload = {
          id: String(parsed.id || `${Date.now()}`),
          room: meta.room,
          authorName: meta.displayName,
          authorLevel: meta.level,
          message: cleanMsg,
          createdAt: String(parsed.createdAt || new Date().toISOString()),
        };

        broadcastWsEvent(wsClients, 'chat:new', payload, meta.room);
      }
    } catch (err) {
      console.error('WebSocket message error:', err);
    }
  });

  ws.on('close', () => {
    wsClients.delete(meta);
    broadcastPresence(wsClients, meta.room);
  });
}

/**
 * Monta HTTP + WebSocket sem efeitos de inicialização (bootstrap, Vite, listen).
 * O entrypoint `server.ts` chama esta factory depois de validar o bootstrap.
 * Quando o chat está desabilitado (produção serverless por padrão), o WS não é
 * anexado e `wss`/`wsClients` vêm como `null`.
 */
export function createAppServer(): AppServerBundle {
  const app = createHttpApp();
  const server = http.createServer(app);

  let wss: WebSocketServer | null = null;
  let wsClients: Set<ChatClientMeta> | null = null;

  if (isChatEnabled()) {
    wsClients = new Set<ChatClientMeta>();
    wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', async (request, socket, head) => {
      try {
        const pathname = new URL(request.url || '/', 'http://localhost:3000').pathname;
        if (pathname !== '/ws') return;

        // Websocket com cookie exige allowlist de Origin no handshake.
        const trustedOrigins = getTrustedOrigins();
        if (!isTrustedOrigin(request.headers.origin, trustedOrigins)) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        // O handshake do WebSocket carrega os cookies da sessão do Better Auth.
        const principal = await resolveSessionPrincipal(request.headers);
        if (!principal) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        wss!.handleUpgrade(request, socket, head, (ws) => {
          attachChatClient(ws, request.url || '/ws', principal, wsClients!);
        });
      } catch {
        socket.destroy();
      }
    });
  }

  // Quando o chat está desabilitado (serverless por padrão), wss e wsClients
  // ficam null. Os consumidores locais (server.ts) rodam com chat habilitado.
  return { app, server, wss, wsClients };
}
