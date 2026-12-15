---
resultado: APROVADO
revisor: ses_d886c95d4ffezq1KoNHOWTr59u (subagente review, independente; não é o autor)
autor: developer (ses_d8960f5c7ffeH9smeytFdndSDf)
branch: feature/vercel-neon-deploy
base: main
data: 2026-12-14
veredito_por_arquivo:
  - "api/index.ts: APROVADO"
  - ".env.example: APROVADO"
  - "docs/PODMAN_LOCAL_DEV.md: APROVADO"
  - "docs/adr/0024-deploy-vercel-neon-chat-desabilitado.md: APROVADO"
  - "docs/adr/README.md: APROVADO"
  - "docs/agents/00-contexto-projeto.md: APROVADO"
  - "package.json: APROVADO"
  - "src/components/CommunityView.tsx: APROVADO"
  - "src/lib/chat-enabled.ts: APROVADO"
  - "src/server/app.ts: APROVADO"
  - "src/server/db/client.ts: APROVADO"
  - "tests/server/admin-providers-routes.test.ts: APROVADO"
  - "tests/server/arena-p2.test.ts: APROVADO"
  - "tests/server/card-game-routes.test.ts: APROVADO"
  - "tests/server/curation-routes.test.ts: APROVADO"
  - "tests/server/dev-log-routes.test.ts: APROVADO"
  - "tests/server/gamification-routes.test.ts: APROVADO"
  - "tests/server/http-ws-security.test.ts: APROVADO"
  - "tests/server/memory-economy.test.ts: APROVADO"
  - "tests/server/memory-routes.test.ts: APROVADO"
  - "tests/server/question-pages-e2e.test.ts: APROVADO"
  - "tests/server/session-and-ownership.test.ts: APROVADO"
  - "tests/server/trilha-routes.test.ts: APROVADO"
  - "tests/server/vercel-neon-deploy.test.ts: APROVADO"
  - "vercel.json: APROVADO"
---

# Parecer do revisor — feature/vercel-neon-deploy

- Manifesto recebido: `docs/deliveries/feature-vercel-neon-deploy/MANIFESTO.md` — autor `developer` (session `ses_d8960f5c7ffeH9smeytFdndSDf`)
- Inventário git: 26 paths no working tree (20 modificados + 6 untracked; `docs/deliveries/feature-vercel-neon-deploy/` é artefato canônico fora do inventário) | Manifesto: 25 arquivos | Divergência: não
- Revisor impedido? não (declaro que não participei da autoria)
- Base da re-revisão: working tree (sem commit), branch `feature/vercel-neon-deploy`, base `main` (`git status --short`/`git diff --stat`/`git diff --name-status`)
- Custo da revisão: 12 leituras (4 do diff/estado git, 8 de apoio) em 8 rodadas de ferramenta

## Confirmações solicitadas

- **P1 corrigido (WS broadcast/presença):** `attachChatClient` agora recebe `wsClients: Set<ChatClientMeta>` e o usa para registrar/remover cliente e emitir presença/mensagens (`src/server/app.ts:559-619`); `broadcastWsEvent`/`broadcastPresence` também recebem o Set compartilhado (`src/server/app.ts:527-549`). `createAppServer()` cria um único `wsClients` e o passa no upgrade (`src/server/app.ts:627-659`). Não há mais `Set` local.
- **P2 race bootstrap serverless:** `api/index.ts` cacheia `bootstrapPromise` e `appPromise`, com reset no `catch` (`api/index.ts:22-54`), evitando bootstrap/app duplicado em cold start concorrente.
- **P2 tipos WS quando chat desabilitado:** `AppServerBundle` declara `wss: WebSocketServer | null` e `wsClients: Set<ChatClientMeta> | null` (`src/server/app.ts:76-83`); `createAppServer()` só cria/anexa WS quando `isChatEnabled()` (`src/server/app.ts:627-661`).
- **P2 UI não conecta WS antes do health:** `CommunityView` busca `fetchChatEnabled()` no mount (`src/components/CommunityView.tsx:72-77`) e o efeito do WS retorna cedo enquanto `chatEnabled !== true` (`src/components/CommunityView.tsx:89-98`); botão "Chat Ao Vivo" fica desabilitado e há aviso em pt-BR quando indisponível (`src/components/CommunityView.tsx:264-304,437-450`). Fórum permanece na aba padrão e funcional.
- **P2 console.log no teste:** ausência confirmada em `tests/server/vercel-neon-deploy.test.ts` (`grep console.log` sem ocorrências).
- **P2 manifesto desatualizado:** manifesto lista os 25 arquivos alterados e registra as correções da 1ª rodada + pendência de nova revisão independente (`MANIFESTO.md:6-47,41-46`); compatível com o diff real.
- **`vercel.json` sem CORS permissivo/credenciais amplas:** contém apenas `buildCommand`, `outputDirectory`, `framework`, `rewrites` e `cleanUrls` (`vercel.json:1-13`), sem bloco `headers`.
- **Dev local preservado:** `server.ts` sem alteração no diff e continua usando `createAppServer()` + Vite middleware/listen (`server.ts:1-45`).
- **Chat off por padrão em Vercel, on local:** `isChatEnabled()` retorna `false` em `VERCEL=1`/Lambda salvo `CHAT_ENABLED==='true'`; local retorna `CHAT_ENABLED !== 'false'` (`src/server/app.ts:54-65`). `/api/health` expõe `chatEnabled` (`src/server/app.ts:193-201`). Teste cobre matriz de env e health (`tests/server/vercel-neon-deploy.test.ts:60-135`).
- **Fórum preservado:** carregamento/render do fórum não depende do WS; apenas a aba/efeito do chat é condicionado (`src/components/CommunityView.tsx:57-77,264-450`).

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `api/index.ts` | APROVADO | Entrypoint serverless reutiliza `createHttpApp()`; cache de Promise evita corrida de cold start; sem WS/listen. |
| `.env.example` | APROVADO | Documenta `CHAT_ENABLED`, `APP_URL`/`CORS_ORIGIN`/`TRUST_PROXY_HOPS` e Neon pooled; sem segredos reais. |
| `docs/PODMAN_LOCAL_DEV.md` | APROVADO | Seção de deploy Vercel+Neon coerente com o código (pool pequeno, chat off por padrão, health). |
| `docs/adr/0024-deploy-vercel-neon-chat-desabilitado.md` | APROVADO | ADR registra contexto/decisão/alternativas/consequências/estado; coerente com implementação. |
| `docs/adr/README.md` | APROVADO | Índice inclui ADR-0024. |
| `docs/agents/00-contexto-projeto.md` | APROVADO | Seção 11 documenta deploy/chat/pool/roteamento; comandos incluem `db:migrate`; renumeração preserva fluxo. |
| `package.json` | APROVADO | Script `db:migrate` adicionado, sem mudança de dependências/runtime. |
| `src/components/CommunityView.tsx` | APROVADO | Gate de chat por health, sem conexão WS antes da confirmação, aviso pt-BR; Fórum intacto. |
| `src/lib/chat-enabled.ts` | APROVADO | Fallback seguro (`false`) em erro/payload inesperado; usa `apiFetch` existente. |
| `src/server/app.ts` | APROVADO | P1/P2 corrigidos: WS usa Set compartilhado; tipos anuláveis; `createHttpApp`/`isChatEnabled` isolam serverless; `/api/health` expõe `chatEnabled`. |
| `src/server/db/client.ts` | APROVADO | Pool pequeno em serverless (`PG_POOL_MAX` default 1, idle 10s, `allowExitOnIdle`); local preserva default 15/30s; `sslmode` respeitado pela URL. |
| `tests/server/admin-providers-routes.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/arena-p2.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/card-game-routes.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/curation-routes.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/dev-log-routes.test.ts` | APROVADO | Guarda `wss` antes de fechar em ambos os caminhos do teste. |
| `tests/server/gamification-routes.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/http-ws-security.test.ts` | APROVADO | Guarda `wss` antes de fechar; testes WS continuam válidos no default local (chat habilitado). |
| `tests/server/memory-economy.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/memory-routes.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/question-pages-e2e.test.ts` | APROVADO | Guarda `wss` antes de fechar. |
| `tests/server/session-and-ownership.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/trilha-routes.test.ts` | APROVADO | Ajuste de nulidade `bundle.wss?.close()` compatível com WS opcional. |
| `tests/server/vercel-neon-deploy.test.ts` | APROVADO | Cobertura determinística do gate de chat/health sem rede, segredos reais ou DB real; sem `console.log`. |
| `vercel.json` | APROVADO | Rewrites mínimos para `/api/*` e SPA fallback; sem headers CORS permissivos. |

## Achados

- Nenhum P0.
- Nenhum P1.
- Nenhum P2.

## Resumo

- P0: 0 | P1: 0 | P2: 0
- Resultado: **APROVADO**
- Observação de escopo: não rodei gates pesados; considerei as verificações registradas no manifesto (typecheck/check/test/build/agent:check parcial e teste novo 9/9). A falha pré-existente citada (`tests/server/db-schema-drift.test.ts` sem banco local) não faz parte do diff.
- Próximo passo: operador/autor pode seguir o fluxo de entrega (commit/parecer da revisão independente conforme processo do projeto) e solicitar merge após gates/parecer final registrados. Não apliquei correções nem escrevi arquivos.
