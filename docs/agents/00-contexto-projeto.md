# Contexto do Projeto — AprovaFoco (fonte de verdade)

Este arquivo é a referência comum a todos os agentes. **Leia-o antes de qualquer tarefa.** Ele consolida fatos observáveis do repositório; quando houver conflito entre este documento e o código, **o código prevalece** e este arquivo deve ser atualizado (com revisão, como qualquer outra alteração).

---

## 1. Identidade

| Item | Valor |
|---|---|
| Produto | AprovaFoco — plataforma de preparação para concursos (questões, simulados, diagnóstico adaptativo, comunidade, PWA offline) |
| Repositório | `https://github.com/maiquel-mendes/aprova-foco.git` |
| Branch padrão | `main`; toda alteração entra por branch e merge `--no-ff`; releases com tags anotadas SemVer (`vX.Y.Z`) |
| Idioma da UI e da documentação | Português do Brasil (pt-BR) |
| Idioma dos commits | Inglês no assunto (`chore: remove firebase dual-driver`) |
| Nome no `package.json` | `aprovafoco` |
| Versão no `package.json` | `0.2.1` (SemVer, fase inicial `0.x`) |
| Gerenciador de lockfile | npm + `package-lock.json` (ADR-0003; `bun.lock` removido) |

---

## 2. Stack e comandos

**Backend único (ADR-0001):** Express 4 + Drizzle ORM + `pg` + PostgreSQL. API REST em `/api/v1/*`; autenticação pelo Better Auth em `/api/auth/*` (e-mail/senha e Google opcional), com sessão em cookie HttpOnly. Não existe Firebase, Firestore, `DATA_DRIVER` nem `VITE_DATA_DRIVER`.

**Runtime/build:** React 19, ReactDOM 19, Vite 8, `@vitejs/plugin-react` 6, TypeScript 7, Tailwind CSS 4 (`@tailwindcss/vite`), `vite-plugin-pwa` 2.

**Servidor:** Express 4, `tsx`, `ws`, `multer`, `dotenv`, Drizzle ORM 0.45 + drizzle-kit 0.31 + `pg`.

**Integrações:** `@google/genai` 3.6, `pdf-parse` 2.4.5 (texto por página), `cheerio` 1.2, `lucide-react`, `motion`.

**Qualidade:** Biome 2.6.9 (`check`/`format`, lint com regras ruidosas desligadas até limpeza incremental) + `tsc --noEmit`; Vitest 5.1.2 (scraper, extração de PDF, auth puro, claims do Better Auth em PGlite, roteador de IA, repositório e rotas admin de providers, cifragem de chaves, descoberta de modelos, rate limit e HTTP/WS); CI em GitHub Actions (ADR-0002, ADR-0003).

| Comando | O que faz de fato |
|---|---|
| `npm run dev` | `bash scripts/dev-server.sh` (libera a porta 3000 e executa `tsx server.ts`) — Express + Vite em middleware mode + WebSocket |
| `npm run build` | `vite build` |
| `npm run start` | `bash scripts/dev-server.sh` (executa `tsx server.ts`; produção serve `dist/`) |
| `npm run preview` | `vite preview` |
| `npm run clean` | remove `dist` e `server.js` |
| `npm run lint` | **`tsc --noEmit`** — é typecheck, não lint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run check` | `biome check .` (lint + format) |
| `npm test` | `vitest run` |
| `npm run agent:check` | valida invariantes das specs, manifesto e parecer do revisor |
| `npx drizzle-kit migrate` | aplica as migrações versionadas em `drizzle/` |
| `npm run db:migrate` | mesmo que `drizzle-kit migrate` (script do package.json) |
| `npx drizzle-kit push` | sincroniza o schema diretamente; usar apenas em dev local |
| `scripts/lane.sh` | lanes de trabalho paralelas: worktree + branch + porta + banco + `.env` isolados (ADR-0023) |

---

## 3. Mapa de diretórios

```
src/
├── App.tsx                 # AppShell, sessão, navegação, ErrorBoundary
├── main.tsx / index.css / types.ts
├── assets/images/          # imagens copiadas para dist por plugin do Vite
├── components/             # componentes (*View, *Modal, *Button, *Dialog, *Screen, *Indicator)
│   ├── arena/              # Arena de Cartas (Fase 2)
│   └── games/              # Hub de Jogos, Trilha do Concurso e Jogo da Memória
├── hooks/                  # useOnlineStatus.ts, usePWAInstall.ts, useDialogA11y.ts
├── lib/                    # api.ts, offlineDb.ts, seedQuestions.ts, dev-logs.ts, achievement-filters.ts
├── middleware/auth.ts      # requireAuth, requireRole (sempre efetivos)
├── repositories/           # contracts.ts, contracts/games.ts, BaseRepository.ts, index.ts (singletons)
│   ├── postgres/           # PostgresRepository + PostgresRepositoryAdapter (cliente HTTP)
│   └── api/                # HttpApiRepositories, BetterAuthApiAdapter
├── server/                 # ai/, auth/, db/, gamification/, pdf/, questions/, repositories/, routes/
│   ├── routes/             # v1.ts, memory-routes.ts, trilha-routes.ts, helpers/
│   ├── gamification/       # card-game, memory, trilha, economy, evaluator, service
│   ├── pdf/                # layout, reader, answer-key, classify, url-download, answer-key-lookup
│   └── middleware/         # security-headers.ts
├── server/app.ts           # factory createAppServer(): Express + /api/* + /ws
└── shared/                 # regras compartilhadas cliente/servidor (games/, gamification/)
server.ts                   # entrypoint: bootstrap, Vite/static e listen
.devcontainer/              # Codespace: Node 22 + Postgres 16 via overlay do compose.yaml
docs/PODMAN_LOCAL_DEV.md    # guia de desenvolvimento local (Podman e Codespace)
docs/adr/                   # decisões arquiteturais (ADR-0001 a 0022; 0004, 0006 e 0009 supersetados)
docs/deliveries/            # manifesto e parecer de cada entrega, por branch (slug com hifens)
docs/agents/                # especificações canônicas dos agentes
docs/refactor/              # planos de decomposição de arquivos grandes
specs/                      # especificações de features versionadas
reports/                    # relatórios de revisão versionados
plans/                      # planos locais de trabalho (gitignored, não versionados)
AGENTS.md                   # ponto de entrada automático para qualquer harness
CLAUDE.md                   # ponte para Claude Code e outros harnesses
opencode.jsonc              # instruções adicionais do OpenCode
```

**Arquivos de maior acoplamento (cuidado em refactoring):** `src/server/repositories/postgres.ts`, `src/components/PdfAndScraperView.tsx`, `src/components/QuestionBankView.tsx`, `src/components/DashboardView.tsx`, `src/server/routes/v1.ts`.

---

## 4. Fronteira de dados — o contrato é sagrado

**Arquivos de verdade:** `src/repositories/contracts.ts`, `src/repositories/contracts/games.ts`, `src/repositories/BaseRepository.ts`, `src/repositories/index.ts`, `src/types.ts`.

`contracts.ts` define `IAuthProvider`, nove repositórios (`IUserRepository`, `IQuestionRepository`, `IPdfImportRepository`, `IScraperRepository`, `IAiProvidersRepository`, `IMockExamRepository`, `IDashboardRepository`, `ICommunityRepository`, `IGamificationRepository`) e `IAppRepositories`. `contracts/games.ts` acrescenta `ITrilhaRepository` e `IMemoryRepository`, importados por `contracts.ts` e expostos em `IAppRepositories` como `trilha` e `memory` (não há reexport nominal: consumidores importam de `contracts/games.ts`). `BaseRepository<TEntity, TCreateInput, TUpdateInput, TFilter, TListResult>` padroniza `findById/findAll/create/update/delete`.

Modelos de domínio em `src/types.ts`: `QuestionItem`, `UserProfile`, `UserRole`, `StudyGoalProfile`, `AchievementBadge`, `PdfImportHistory`, `ScrapeJobHistory`, `MockExamRecord`, `RankingEntry`, `SubjectStat`, `AdaptiveDiagnosis`, `StudyScheduleItem`, `ForumPostItem`, `ChatMessageItem`. Os contratos de jogos usam tipos em `src/shared/games/` (`trilha`, `memory`) e `src/shared/gamification/` (arena e catálogo de medalhas), compartilhados entre cliente e servidor.

### Camadas de uma feature

Uma mudança de contrato exige, no mínimo, alteração coerente em:

| Camada | Arquivo |
|---|---|
| Contrato | `src/repositories/contracts.ts` (+ `contracts/games.ts` para jogos; `src/types.ts` se houver novo modelo) |
| Cliente | `src/repositories/postgres/PostgresRepository.ts` (`apiFetch('/api/v1/...')`) |
| Servidor | `src/server/routes/v1.ts`, `src/server/repositories/PostgresRepository.ts`, `src/server/repositories/postgres.ts` (`pg*`), `src/server/db/schema.ts` |
| Auth | `src/repositories/api/BetterAuthApiAdapter.ts`, `src/server/auth/**`, `src/middleware/auth.ts` |

Não existe mais implementação paralela: contrato, rota e adaptador Postgres são as únicas peças.

### Divergências já conhecidas (não são "bugs novos", são dívida conhecida)

1. `ICommunityRepository.createForumPost(user: UserProfile, ...)` e `saveChatMessage(user: UserProfile, ...)` no cliente, mas o adaptador do servidor recebe `userId`/`uid` e `authorName` separados (adaptador em `PostgresRepository.ts`, rotas em `routes/v1.ts`).
2. `MockExamSubmitPayload.questions[]` no cliente vs `questionIds[]` no servidor.
3. `WorkspaceSyncResult` e `syncWorkspace` são **hidratação da conta de estudo**, não integração com Google Workspace — não confundir com a feature removida (Calendar/Drive).

---

## 5. Autenticação

- `getAuthProvider()` e `getRepositories()` são singletons em `src/repositories/index.ts`; nunca instancie novos adaptadores dentro de componentes.
- **Único provedor:** `BetterAuthApiAdapter` (`mode: 'better-auth'`). A sessão é um cookie HttpOnly do Better Auth; `apiFetch` usa `credentials: 'include'`. Não há token em memória, `localStorage` ou query string.
- `src/server/auth/index.ts`: Better Auth + adaptador Drizzle `pg`, tabelas `sessions`/`accounts`/`verifications`, e-mail/senha (scrypt próprio), Google OAuth condicional, plugin `admin` (papel `admin`) e `AUTH_SECRET` obrigatório (≥32 caracteres, sem fallback efêmero). `editor` é um papel de domínio aplicado por `requireRole`, não uma regra nativa do plugin.
- `resolveSessionPrincipal()` em `src/middleware/auth.ts` é a fonte única de identidade: valida a sessão e lê o papel no Postgres. `requireAuth` a usa nas rotas HTTP; `requireRole(...)` vale para **todas** as rotas que o aplicam.
- Login/registro por e-mail e senha; Google aparece na UI apenas quando `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` estão definidos. Apple adiado (US$ 99/ano); verificação de e-mail desligada no MVP por ausência de SMTP (ADR-0001).

---

## 6. API HTTP, WebSocket e PWA

**`src/server/app.ts` (montado por `server.ts`):** `GET /api/health`, `app.use('/api/auth', toNodeHandler(auth))` **antes** do `express.json()`, `app.use('/api/v1', createV1Router())`, `POST /api/pdfs/extract` (`requireAuth` + `requireRole('admin','editor')`, multer memory 15 MB por arquivo — até um PDF de prova e um PDF de gabarito —, filtro MIME/extensão e validação de magic bytes/trailer com 400/413; aceita `answerKeyText` e `answerKeyUrl`, este último baixado com teto de 15 MB), rotas do scraper em `/api/v1/scraper/*` (`requireAuth` + `requireRole('admin')`), `POST /api/ai/adaptive-plan` e `POST /api/ai/explain-question` (`requireAuth` + `requireRole('user','editor','admin')`), WebSocket em `/ws`. CORS com `Allow-Credentials` só é emitido quando `CORS_ORIGIN` está definido e diferente de `*`. Middleware de CSRF exige `Origin` confiável ou `Sec-Fetch-Site: same-origin` em métodos que mutam estado; o `upgrade` de `/ws` valida `Origin` na mesma allowlist antes da sessão.

**`src/server/routes/v1.ts`:** capacidade de login (`/auth/providers`), perfil (`/me`, `/me/preferences`, `/me/profiles`, `/workspace/sync`), admin (`/admin/users`, CRUD de `/admin/providers`, `/admin/providers/presets`, `/admin/providers/reorder`, `/admin/providers/models/discover` — admin-only, 6/min — e `/admin/providers/:id/test`), questões (CRUD + `/offline-pack` + `/attempt`), PDFs, scraper, simulados, analytics/schedules/backup, comunidade (`/forum`, `/chat/:room`). Login/registro/saída são endpoints do Better Auth em `/api/auth/*`. A antiga rota `/workspace/sync` continua existindo como hidratação de conta.

**Jogos:** conquistas, fixação e Arena de Cartas ficam em `/api/v1/gamification/*` dentro de `v1.ts`; Trilha (`/api/v1/gamification/trilha/*`) e Memória (`/api/v1/gamification/memory/*`) têm routers próprios (`trilha-routes.ts`, `memory-routes.ts`) montados antes do `v1.ts`. Todas exigem `requireAuth` e resolvem `uid` da sessão, nunca do cliente.

**WebSocket:** apenas `room` na query string; sala padrão `geral`; o `upgrade` valida a sessão por cookie com `auth.api.getSession`, sem sessão ⇒ 401; nome e nível vêm do Postgres, não do cliente; eventos `room:switch` (sala validada), `chat:send` (800 chars), `chat:new`, `presence:update`. Cliente em `CommunityView.tsx`.

**PWA/offline:** `vite.config.ts` com `registerType: 'autoUpdate'`, Workbox, plugin `copy-unbundled-src-assets`; `src/lib/offlineDb.ts` IndexedDB v2 com stores `questions` e `pending_attempts`; sincronização ao voltar online em `App.tsx`.

---

## 7. Provedores de IA, Gemini e scraper

- `src/server/dev-log.ts` + `src/server/dev-log-routes.ts` (ADR-0007): canal dev-only de observabilidade com buffer em memória (400 eventos), captura de `console.error/warn`, de respostas `4xx/5xx` e de exceções de processo; SSE e leitura/limpeza exigem admin. `warn`/`error` também são persistidos em `.dev-logs/errors.ndjson` (gitignored, NDJSON, rotação 3x2 MB) para agentes de IA lerem o histórico; `DEV_LOG_FILE` altera o caminho. Rotas e gravação ausentes em produção ou com `DEV_LOGS=false`.
- `src/lib/dev-logs.ts`: captura global no browser (`error`, `unhandledrejection`, `console.error/warn`, falhas de `apiFetch` e `ErrorBoundary`) com lote de 300 ms; eliminado do build por `import.meta.env.DEV`. Visualizador em `/dev/logs` (HTML autocontido, sem novo bundle). Vitest encaminha erros quando `DEV_LOG_INGEST_URL` está definido.
- `src/server/ai/provider-config.ts`: slug automático derivado do nome exibido (normalização Unicode, minúsculas, hífen, sufixo numérico em colisão), `baseUrl` digitado em campo de texto e revalidado no servidor (HTTPS público em `/v1`, `/api/v1`, `/api`, `/openai/v1` ou presets explícitos, inclusive Ollama local; bloqueio de IP privado, userinfo, query/fragment e portas não-443 em origens públicas). Loopback (`localhost`, `127.0.0.1`, `::1`) é aceito em qualquer porta desde que o caminho seja `/v1`, `/api/v1`, `/api` ou `/openai/v1`, com ou sem `AI_PROVIDER_LOCAL_BASE_URLS`: essa variável é uma lista exata opcional (até 20 entradas) exibida como dica no formulário; normalização de payloads, redação de segredos em mensagens, cache de 15 s invalidado por escrita e tetos (`MAX_PROVIDERS=30`, `MAX_FALLBACK_ATTEMPTS=6`). Ver ADR-0013.
- `src/server/ai/provider-key.ts`: cifragem AES-256-GCM com IV aleatório e tag (`api_key_ciphertext`), chave mestra derivada por SHA-256 de `AI_PROVIDER_ENCRYPTION_SECRET` (obrigatório, ≥32 caracteres, sem fallback), dica `keyHint` (`•••• A1B2`) e `configured` calculado na leitura. Trocar o secret exige recolagem das chaves.
- `src/server/ai/router.ts`: roteador único, ordenação gratuito → paid → prioridade → slug, timeout por provedor e fallback sequencial sem retry interno (ADR-0004). O `timeoutMs` declarado pela chamada interna (ex.: extração de PDF em lote) prevalece sobre o timeout padrão do provedor, limitado a `MAX_PROVIDER_TIMEOUT_MS` (120 s); sem declaração, vale o timeout do provedor. Circuit breaker (ADR-0022): falha transitória quarentena o provedor por `PROVIDER_UNHEALTHY_FOR_MS`, erro permanente não; sucesso limpa a quarentena, e com todos doentes há no máximo uma sonda half-open após `PROVIDER_HALF_OPEN_AFTER_MS`. `AiGenerationResult.attemptLog` e `AiRouterError.attemptLog` expõem tentativas (`ok`, `failed`, `skipped_unhealthy`) sem chave; `baseUrl` é revalidado na chamada. O log de falha total inclui `application`, `timeoutChamada`, latência/classificação por tentativa e o motivo de cada provedor ficar fora da tentativa (desabilitado, sem chave, sem PDF inline, aplicações incompatíveis). Também implementa `discoverProviderModels` (Gemini `v1beta/models` com `x-goog-api-key` ou `${baseUrl}/models` com `Bearer`), sem gravar/devolver/logar a chave.
- `src/server/gemini.ts`: funções `extractQuestionsFromPdf`, `generateAdaptiveDiagnosis`, `generateQuestionTutorReply` (máx. 180 palavras) usam o roteador; `GEMINI_API_KEY` segue apenas como fallback legado do provedor sintético `gemini-env`.
- Painel `Administração > Providers`: CRUD de provedores, ordenação manual, slug gerado no servidor (não editável pelo usuário), campo de chave write-only, indicador `configured`/`keyHint`, descoberta de modelos (`POST /api/v1/admin/providers/models/discover`, admin-only, 6/min) com digitação manual como fallback, status do último teste e teste de conexão mascarado. A chave trafega uma vez no request, é gravada como ciphertext e não volta em nenhuma resposta; cadastrar/atualizar não exige restart. Ver ADR-0005.
- `src/server/pdf-extraction.ts`: separa blocos nos itens numerados, agrupa trechos de até 24 mil caracteres (máx. 20 trechos), deduplica enunciados e mescla metadados detectados com os valores informados no formulário. O gabarito é lido preferencialmente por `readAnswerKeyFromPdf`, que usa coordenadas; o parser textual (`1-C`, `02) E`) fica como reserva para gabarito digitado ou PDF sem camada legível.
- `src/server/pdf/`: leitura e classificação de PDF por geometria, não por texto achatado. `layout.ts` reconstrói linhas a partir dos glifos, detecta a calha central, particiona os itens por coluna **antes** de agrupar em linhas e escolhe a ordem de leitura que produz a numeração mais coerente (`scoreNumberingOrder`); expõe também `fullRows` (a faixa vertical inteira, sem respeitar a calha), que é o que uma tabela de gabarito exige. `reader.ts` liga isso ao `pdfjs-dist` (declarado dependência direta). `answer-key.ts` pareia as células por posição horizontal com tolerância, funde glifos partidos, trata `0` como célula vazia de grade, marca `X` como anulada e recusa tabela com buraco na numeração em vez de aplicar gabarito parcial; também rejeita células sem largura, que colapsariam todos os centros no mesmo ponto. `classify.ts` decide se o conteúdo é prova por dois caminhos — blocos completos A→E (múltipla escolha) ou comandos de julgamento somados a sequência longa (Certo/Errado) —, sem olhar aparência. `url-download.ts` baixa por link sem allowlist de domínio, mantendo as travas de rede: protocolo, credenciais, DNS resolvido, redirect revalidado a cada salto, teto configurável (30 MB para prova, 15 MB para gabarito), `content-type` e magic bytes; IPv4 mapeado em IPv6 (inclusive a forma hexadecimal normalizada pelo `URL`) é bloqueado; `HEAD` nunca é usado porque bancas como a UEPG respondem erro de protocolo a ele. `answer-key-lookup.ts` busca gabarito público quando nenhum foi enviado: a IA sugere até três URLs, o servidor baixa e valida cada PDF e só aceita chave contígua que cubra a numeração esperada.
- Extração de PDF: com camada de texto, cada trecho vira uma chamada Gemini (até 12 itens por chamada, teto de 200 no total); sem camada de texto, o PDF completo vai como `inlineData` (teto de 200). O teto da chamada de extração é `MAX_PROVIDER_TIMEOUT_MS` (120 s): o `timeoutMs` declarado pela extração prevalece sobre o timeout padrão do provedor, nunca um valor fixo menor — provedores gratuitos levam ~50 s por trecho e um teto de 45 s abortava toda a extração. Cada trecho registra índice, duração, caracteres e a causa da falha; o resumo final informa trechos ok/falhos, retries e questões. O texto enviado à IA vem da ordem de leitura reconstruída por coordenadas (com o texto achatado do `pdf-parse` como reserva), o que impede entregar questões cortadas em cadernos de duas colunas. O gabarito pode vir em segundo PDF, por URL ou como texto digitado, é delimitado como dado não confiável na prompt e aplicado por número original do item (com deslocamento entre trechos); quando há gabarito em PDF, a IA recebe os pares `número-letra` já normalizados a partir da tabela lida por coordenadas, de modo que ela veja a mesma associação que será aplicada. Questão anulada (`X`) não recebe resposta e é contada em `annulledCount`. Sem gabarito externo, a extração tenta localizar um gabarito público (`answerKeySource: 'lookup'`) e, se não encontrar ou se a chave não casar, a IA infere (`'inferred'`). O campo reflete o que foi efetivamente aplicado, nunca apenas o que foi enviado; gabarito localizado automaticamente entra como `answerKeyLookup` e é tratado como inferência na curadoria. Resposta estruturada com `detectedMetadata` (título, disciplina, assunto, banca, carreira, órgão, ano) e validação de tamanho/limites.
- Entrada por link: `POST /api/pdfs/inspect-url` baixa e classifica sem extrair (útil para conferir antes), e `POST /api/pdfs/extract` aceita `sourceUrl` como alternativa ao upload — o PDF baixado vira o mesmo `file` do resto da rota. O gabarito também pode chegar por `answerKeyUrl`, baixado com teto de 15 MB e convertido no mesmo `answerKeyBuffer` do upload. Não há allowlist de domínio; o porteiro é a classificação de conteúdo, e os 400 de `PdfUrlError` explicam o motivo em vez de devolver erro genérico. `/api/pdfs/*` está sob a cota `ai-heavy` (20/min), incluindo a inspeção.
- Cliente (`PdfAndScraperView.tsx`): fila de provas em que **cada prova tem o próprio gabarito opcional** (nenhum, PDF, URL ou sequência digitada) — o gabarito nunca é compartilhado entre provas da fila; uma prévia consolidada com progresso, campos detectados auto-preenchidos (edição manual prevalece) e edição de **todos** os campos de cada questão via `QuestionFormModal` em modo rascunho; o banco só é alterado no commit final. A extração habilita com arquivo **ou** link, sem exigir anexo.
- `src/server/scraper.ts`: a allowlist abaixo vale para a **coleta de portais** (`ALLOWED_SCRAPE_HOSTS`), não para a importação de PDF por link, que aceita qualquer domínio público. Allowlist de hosts oficiais (Cebraspe, FGV, FCC, PCI, Cesgranrio, Vunesp e `www.gov.br` — `ALLOWED_SCRAPE_HOSTS`), bloqueio de localhost/IPs privados/`.local`/`.internal`, timeout de 8 s com `AbortController`, extração com Cheerio. Geração em lotes de até 5 questões (teto de 20) por fonte, concorrência configurável (`SCRAPER_CONCURRENCY`, padrão 2) e **um** fallback por lote, sem retry da varredura (ADR-0022). Falha transitória vira `metrics.partial`; `metrics.circuitBreaks` conta interrupções por quarentena, `metrics.partialReason` (`quarantine`/`configuration`/`transient`) distingue a causa sem expor mensagem crua e a UI reporta coleta parcial em vez de sucesso.
- Testes: 55 suítes em `tests/` (`client/`, `server/`, `shared/`, `tooling/`; utilitários em `helpers/`), cobrindo scraper, PDF (layout, gabarito, classificação, URL e busca de gabarito), auth e claims do Better Auth, roteador/cifragem/descoberta de provedores, rotas admin, rate limit, HTTP/WS, curadoria, questões e escala, gamificação/jogos (Arena, Trilha, Memória), logs de dev e os adaptadores OpenCode/lanes. PGlite aplica todas as migrações do journal (`0000`–`0009`), sem rede nem segredos reais.

---

## 8. Convenções de código

- **Imports:** código de servidor usa extensão `.ts` (`server.ts`); código de browser não usa extensão (`App.tsx`).
- **Componentes:** `export const NomeView: React.FC<NomeViewProps> = ({ ... }) => { ... }` com `interface NomeViewProps` acima. Arquivos PascalCase com sufixo semântico (`*View`, `*Modal`, `*Button`, `*Indicator`, `*Dialog`, `*Screen`). `ErrorBoundary` é a única classe.
- **Estilos:** Tailwind 4, dark mode (`@custom-variant dark` em `index.css`), fontes via CSS vars (`--font-display`, `--font-sans`, `--font-mono`), `prefers-reduced-motion`, ícones `lucide-react` com `w-4 h-4`, textos pt-BR.
- **Navegação:** `ActiveSection` em `App.tsx`; topbar com 3 zonas no desktop e bottom nav com altura ≤15% no mobile.
- **HTTP:** use `apiFetch<T>` de `src/lib/api.ts`; nunca monte `fetch` com Authorization na mão.
- **Validação:** use `clampStr` e limites numéricos em funções `pg*`; erros HTTP como `res.status(4xx/5xx).json({ error: mensagem })`; `console.error` com prefixo descritivo.
- **Gamificação:** XP +25 acerto / +10 erro; nível `floor(xp/250)+1`; streak e badges (`first_question`, `streak_3`) nas camadas de dados.

---

## 9. Estado atual de qualidade

| Item | Situação |
|---|---|
| Testes | Vitest 5.1.2 com `vitest.config.ts` + `tests/setup.ts` (ingest opcional de `console.error/warn` via `DEV_LOG_INGEST_URL`) e script `test:watch`; suítes cobrem scraper, extração de PDF, auth puro, claims do Better Auth em PGlite, roteador de IA, cifragem de chaves, descoberta de modelos, repositório e rotas admin de providers, rate limit, HTTP/WS, buffer de logs de dev e adaptadores OpenCode/lanes. PGlite aplica todas as migrações do journal (`0000`–`0009`) com `AI_PROVIDER_ENCRYPTION_SECRET` determinístico de teste; sem servidor Postgres, rede externa ou segredos reais. Hoje são 55 suítes em `tests/` (utilitários em `tests/helpers/`) |
| Typecheck | `tsc --noEmit` (scripts `lint` e `typecheck`) com `strict` ativo em `tsconfig.json` (`strictNullChecks`, `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `forceConsistentCasingInFileNames`) |
| Biome | `biome.json` substitui ESLint/Prettier; `src/**` passa a ser lintado. Regras `noExplicitAny`, `noNonNullAssertion`, `useImportType`, `noLabelWithoutControl` etc. estão desligadas até limpeza incremental |
| CI/CD | `.github/workflows/ci.yml`: `npm ci` → `biome check` → typecheck → `vitest run` → `vite build` → `git diff --check` → gates agentic |
| Git hooks | Husky 9 instalado via `prepare`; `pre-commit` roda `lint-staged` + typecheck + guarda de branch + invariantes, `commit-msg` valida Conventional Commits e `pre-push` roda check/typecheck/test/build + gates. Config em `.husky/`, `.lintstagedrc.json` e `commitlint.config.js` |
| Cobertura | `.gitignore` já ignora `coverage/`, mas não há ferramenta |
| Migrações | SQL versionados em `drizzle/` com entradas em `drizzle/meta/_journal.json` e snapshots correspondentes; `drizzle-kit migrate` aplica, `drizzle-kit push` fica restrito ao dev local. `npm run agent:check` rejeita SQL órfão |
| Documentação | `AGENTS.md`, `CLAUDE.md`, `opencode.jsonc`, `docs/agents/` (specs), `docs/adr/` (decisões), `docs/PODMAN_LOCAL_DEV.md`, `docs/refactor/` (planos de decomposição), `specs/` e `reports/` (versionados), `metadata.json`, `.env.example` |
| `.env.example` | Lista `AUTH_SECRET`, `AI_PROVIDER_ENCRYPTION_SECRET` (obrigatório para o painel, ≥32 caracteres), `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `DATABASE_URL`, `GEMINI_API_KEY` (fallback legado opcional), `TRUST_PROXY_HOPS` e as variáveis `COMPOSE_*`, incluindo `COMPOSE_AI_PROVIDER_ENCRYPTION_SECRET`; os placeholders `COMPOSE_*` evitam a autorreferência do `podman-compose` 1.3.0 e não há fallback fraco de segredo |

---

## 10. Segurança — base existente e lacunas

**Base implementada:** `requireAuth`/`requireRole` no middleware Express com sessão do Better Auth; RBAC nas rotas que aplicam `requireRole`; scrypt gerenciado pelo Better Auth e senha forte obrigatória; queries parametrizadas via Drizzle; validação de e-mail/senha e de host no scraper; CORS restritivo com credenciais quando configurado; CSRF explícito em toda mutação própria; rate limit em duas camadas (`src/server/rate-limit.ts`): teto agregado por IP antes do parser e do Better Auth, depois cota por sessão **validada** após o CSRF (cookie rotacionado cai no bucket anônimo do IP e não renova a cota); 240 req/min global, 4 req/min em `POST /api/scraper/run` (12 por IP), 20 req/min em PDF/chat, 30 req/min em escrita de providers, 8 req/min em teste de conexão e 6 req/min em descoberta de modelos; evicão LRU sem zerar bloqueios de terceiros, casamento de caminho em minúsculas e `X-Forwarded-For` aceito somente com `TRUST_PROXY_HOPS > 0`; `upgrade` do WebSocket autenticado; chaves de provedores cadastrados como ciphertext AES-256-GCM no Postgres, com `AI_PROVIDER_ENCRYPTION_SECRET` obrigatório e `GEMINI_API_KEY` restrito ao fallback legado `gemini-env`, com redação em logs e respostas.

**Lacunas a tratar pelas specs (detalhes em `05-security.md`):**
1. ~~`/api/ai/*` sem `requireRole`~~ resolvido: declaram `requireRole('user','editor','admin')`.
2. ~~Bootstrap admin por e-mail fixo~~ resolvido: primeiro usuário via claim `first-signup` em `auth_bootstrap_claims`, ou claim `explicit-bootstrap` para `BOOTSTRAP_ADMIN_EMAIL`; sem e-mail no código. O claim automático órfão de cadastro falho é liberado; o explícito nunca é e desativa a eleição automática de admin em cadastros posteriores. `ensureAuthBootstrapState()` falha no start se o banco tiver usuários anteriores ao Better Auth e não houver `BOOTSTRAP_ADMIN_EMAIL` válido: hashes legados não são convertidos (parâmetros scrypt diferentes), então use banco novo ou recrie as credenciais com o Better Auth.
3. ~~`AUTH_SECRET` com fallback silencioso~~ resolvido: obrigatório, sem fallback, documentado no `.env.example`.
4. ~~WebSocket com token na query string e identidade spoofável~~ resolvido: sessão no handshake, sala validada e identidade lida do Postgres.
5. ~~PDF: filtro por MIME/extensão sem verificação de magic bytes; até 15 MB em memória~~ resolvido: `src/server/pdf-validation.ts` exige `%PDF-x.y` e `%%EOF`, retorna 400 para arquivo inválido e 413 para acima de 15 MB; o limite de memória segue aceito no MVP.
6. ~~Scraper: `fetch` segue redirects e o allowlist valida apenas a URL original (SSRF); HTML/PDF interpolados em prompt Gemini (prompt injection)~~ resolvido: redirects manuais revalidados na allowlist (sem userinfo/portas incomuns), limites de saltos/tamanho, URL final e demais textos externos delimitados como não confiáveis em `src/server/prompt-safety.ts`, PDF binário marcado como não confiável em `systemInstruction` antes do `inlineData`, e respostas de IA com limite e validação.
7. ~~`correctOption`/`commentary` enviados ao cliente em `GET /api/v1/questions`~~ decisão de produto registrada: gabarito e comentário ficam visíveis a usuários autenticados porque o estudo offline e o tutor IA dependem deles; rotas de leitura exigem `requireAuth` e a escrita editorial exige `requireRole('admin','editor')`.
8. ~~Provedores de IA com `baseUrl` arbitrária e credenciais apenas em env (SSRF e vazamento)~~ resolvido (ADR-0004, ADR-0005 e ADR-0013): `baseUrl` digitado revalidado no servidor e na chamada; loopback aceito com caminho de API seguro, com ou sem `AI_PROVIDER_LOCAL_BASE_URLS` (lista exata opcional, sem curinga); chave colada no painel e salva como ciphertext AES-256-GCM, `AI_PROVIDER_ENCRYPTION_SECRET` obrigatório, snapshot sem chave/ciphertext (somente `configured` e `keyHint`), descoberta admin-only com cota própria, limites de provedores e de tentativas, redator de segredos em mensagens.
9. Rate limit em memória é por instância: em múltiplas réplicas cada processo tem sua própria janela. Para produção com balanceador, migrar para contador compartilhado (ex.: Redis) se a pressão exigir.
10. `strict` ligado em `tsconfig.json`; Biome já cobre `src/**`, mas algumas regras seguem desligadas até limpeza incremental.

---

## 11. Deploy MVP Vercel + Neon (serverless)

O AprovaFoco suporta deploy em **Vercel + Neon** sem alterar o código da aplicação nem quebrar o desenvolvimento local (`npm run dev`, `scripts/dev-server.sh`, `server.ts`, `compose.yaml`, `Containerfile` intocados).

### O que muda no deploy

- **Entrypoint serverless:** `api/index.ts` reutiliza o mesmo app HTTP (`createHttpApp`) do entrypoint local, sem WebSocket, sem `listen` e sem Vite. É um singleton em módulo; o bootstrap do Better Auth é idempotente e seguro a cada cold start.
- **Pool de banco pequeno:** `src/server/db/client.ts` detecta `VERCEL=1` e monta um pool pg com `max` de `PG_POOL_MAX` (default `1`), `idleTimeoutMillis` de 10 s e `allowExitOnIdle: true` para não exaurir conexões do Neon entre invocações serverless. Em desenvolvimento local o default continua `max 15` e sem `allowExitOnIdle`. `DATABASE_URL` continua obrigatória; `sslmode` respeita o informado na URL (Neon exige `sslmode=require` no pooled).
- **Chat ao vivo desabilitado em produção:** o WebSocket `/ws` é anexado apenas quando `isChatEnabled()` é verdadeiro, que por padrão é `false` quando `VERCEL=1`. O Fórum de Dúvidas segue funcionando normalmente. Para reativar no Vercel, defina `CHAT_ENABLED=true` nas variáveis de ambiente do projeto.
- **`/api/health`:** expõe `chatEnabled` para que o cliente descubra se o chat está disponível (consulte `src/lib/chat-enabled.ts`).

### Variáveis de ambiente obrigatórias no Vercel

| Variável | Valor sugerido | Obrigatória |
|---|---|---|
| `DATABASE_URL` | String pooled do Neon com `sslmode=require` | Sim |
| `AUTH_SECRET` | `openssl rand -hex 32` (≥ 32 chars) | Sim |
| `AI_PROVIDER_ENCRYPTION_SECRET` | `openssl rand -hex 32` (≥ 32 chars) | Sim (painel de provedores) |
| `APP_URL` | `https://SEU-PROJETO.vercel.app` | Sim (OAuth/callbacks) |
| `CORS_ORIGIN` | `https://SEU-PROJETO.vercel.app` | Sim (CORS com credenciais) |
| `TRUST_PROXY_HOPS` | `1` | Recomendado em Vercel |
| `CHAT_ENABLED` | `true` apenas se quiser reativar o WS no Vercel | Opcional, default `false` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth do Google | Opcional |

> **Atenção:** não versão valores reais. `.env*` está no `.gitignore`. Use o painel da Vercel para injetar os secrets.

### Como funciona o roteamento

`vercel.json` redireciona:

- `/api/*` → função serverless `api/index.ts` (Node.js runtime da Vercel)
- Qualquer outra rota (SPA) → `dist/index.html` (filesystem first; assets servidos normalmente)

O build é `npm run build` (`vite build`) e o output é `dist`.

### Preservação do dev local

Nada do fluxo local muda: `npm run dev` (via `scripts/dev-server.sh` → `tsx server.ts`) continua subindo Express + Vite middleware + WebSocket local na porta 3000, com `compose.yaml` e `Containerfile` intocados. O chat está ON por padrão localmente.

### Boas práticas Neon

- Use o endpoint **pooled** do Neon para não exaurir conexões serverless.
- `PG_POOL_MAX=1` é suficiente para a maioria das cargas do MVP; aumente só se houver concorrência real entre invocações simultâneas.
- A rotação de `AI_PROVIDER_ENCRYPTION_SECRET` exige recolher as chaves no painel Admin > Providers (a chave mestra é derivada com SHA-256 desse secret).

---

## 12. Histórico Git e fluxo de branch

- Convenção: Conventional Commits em inglês no assunto, corpo em pt-BR quando necessário.
- Toda alteração entra em `main` por **merge `--no-ff` de branch**; nunca commit direto na `main`.
- Gate de merge: CI verde **e** parecer `APROVADO` do revisor independente cobrindo 100% do diff `main..HEAD`. Um não substitui o outro.
- Nenhum push sem autorização explícita do operador. Histórico local pode estar à frente de `origin/main`.
- `.kilo/` segue fora do versionamento.

---

## 12. Engenharia agentic — descoberta e enforcement

- `AGENTS.md` na raiz é o ponto de entrada automático para qualquer harness; `CLAUDE.md` é a ponte para Claude Code e `opencode.jsonc` carrega este arquivo como instrução adicional no OpenCode.
- `docs/agents/*.md` continua sendo a **única** fonte de verdade. Adaptadores de harness apontam para as specs e não repetem regras.
- `scripts/agentic-gate.mjs` implementa os gates: `branch` (bloqueia commit direto na `main`, no `pre-commit`), `invariants` (specs, versão, ADRs, journal/snapshot do Drizzle e proibição de artefato na raiz), `manifesto` (inventário vs `git diff`) e `review` (parecer `APROVADO`, veredito por arquivo, autor ≠ revisor). `npm run agent:check` roda invariantes, manifesto e parecer.
- Manifesto e parecer ficam em `docs/deliveries/<slug>/MANIFESTO.md` e `docs/deliveries/<slug>/REVIEW.md`, com `slug` igual à branch com `/` substituído por `-`. Os artefatos são imutáveis após o merge, ficam fora do inventário de arquivos alterados e não podem existir na raiz.
- Os gates executam em hooks e no CI: a conformidade não depende da boa vontade do agente. Instruções são descoberta; gate é garantia. No CI, o alvo dos artefatos vem de `GITHUB_HEAD_REF`/`GITHUB_REF_NAME`; somente em push na `main` o gate exige merge commit e dispensa manifesto/parecer (artefatos da branch já validados no PR) — PR de fork com head `main` falha fechado. O guardião de commit direto usa o branch local do git. Checkout com `fetch-depth: 0` garante o `base` do manifesto no histórico.
- **Paralelismo por lanes (ADR-0023).** Uma lane é `git worktree` + branch + porta + banco Postgres + `.env` próprios, criada por `scripts/lane.sh new <slug>` fora do checkout canônico (`../aprova-foco-worktrees/<slug>`, ver `worktree.directory` em `opencode.jsonc`). `scripts/lane.sh dev <slug>` sobe o servidor da lane na porta dela; `run <slug> --agent <papel> "<instrução>"` despacha um agente com `opencode run --auto` dentro do worktree (recusa `build`, remove agente SSH/helper de credencial do filho e desliga prompt de senha). Os sete papéis são `mode: all` (aparecem no seletor da TUI) e negam, mesmo sob `--auto`, `git push` (inclusive `git -C <dir> push`), `git merge` (inclusive `git -C <dir> merge`), `git reset --hard`, `git clean`, `git worktree remove`, `scripts/lane.sh rm`, `dropdb` e `rm -rf`; `git tag` fica restrita ao papel `versionamento`. Regras de convivência, donos dos arquivos globais e fila de merge em [`../runbooks/paralelismo-lanes.md`](../runbooks/paralelismo-lanes.md).

---

## 13. Checklist de invariantes (todo agente valida antes de entregar)

- [ ] Contratos em `contracts.ts` mantidos como única fronteira de dados?
- [ ] Contrato, rota `/api/v1/*`, adaptador Postgres e schema alinhados?
- [ ] Nenhuma variável de seleção de driver reintroduzida (`DATA_DRIVER`/`VITE_DATA_DRIVER`)?
- [ ] Token local nunca persistido em storage?
- [ ] Toda rota sensível com `requireAuth` + `requireRole` adequado?
- [ ] Validação de entrada e limites aplicados em novas funções `pg*`?
- [ ] UI em pt-BR, dark mode, responsiva, com estados de loading/erro/vazio?
- [ ] Testes cobrindo a mudança, sem rede e sem secrets (PGlite + secret determinístico de teste)?
- [ ] `AI_PROVIDER_ENCRYPTION_SECRET` obrigatório, sem fallback, e rotação documentada (recolagem de chaves)?
- [ ] Nenhuma chave ou ciphertext em resposta da API, log, snapshot ou storage; `baseUrl` revalidado no servidor?
- [ ] Manifesto emitido e revisão delegada (nunca auto-revisão)?
- [ ] `npm run agent:check` passou (invariantes, manifesto e parecer do revisor)?
