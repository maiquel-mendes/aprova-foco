---
agente: developer
session_id: "ses_d8960f5c7ffeH9smeytFdndSDf"
branch: feature/vercel-neon-deploy
base: main
arquivos_alterados:
  - api/index.ts
  - .env.example
  - docs/PODMAN_LOCAL_DEV.md
  - docs/adr/0024-deploy-vercel-neon-chat-desabilitado.md
  - docs/adr/README.md
  - docs/agents/00-contexto-projeto.md
  - package.json
  - src/components/CommunityView.tsx
  - src/lib/chat-enabled.ts
  - src/server/app.ts
  - src/server/db/client.ts
  - tests/server/admin-providers-routes.test.ts
  - tests/server/arena-p2.test.ts
  - tests/server/card-game-routes.test.ts
  - tests/server/curation-routes.test.ts
  - tests/server/dev-log-routes.test.ts
  - tests/server/gamification-routes.test.ts
  - tests/server/http-ws-security.test.ts
  - tests/server/memory-economy.test.ts
  - tests/server/memory-routes.test.ts
  - tests/server/question-pages-e2e.test.ts
  - tests/server/session-and-ownership.test.ts
  - tests/server/trilha-routes.test.ts
  - tests/server/vercel-neon-deploy.test.ts
  - vercel.json
verificacoes_executadas:
  - npm run typecheck — passou (tsc --noEmit, strict)
  - npm run check — passou (biome check .; 32 infos pré-existentes, 0 erros nos arquivos da entrega)
  - npx vitest run tests/server/vercel-neon-deploy.test.ts — 9/9 passaram
  - npm test — 55/56 suítes passaram; 399/400 testes passaram. Única falha pré-existente de ambiente: tests/server/db-schema-drift.test.ts (ECONNREFUSED localhost:5432; banco local inexistente neste ambiente; não relacionado à entrega).
  - npm run build — passou (vite build → dist/, PWA 15 entries)
  - node scripts/agentic-gate.mjs branch — passou
  - node scripts/agentic-gate.mjs invariants — passou
  - node scripts/agentic-gate.mjs manifesto — passou
  - Revisão independente (1ª rodada): NÃO APROVADO (P1 broadcast WS local quebrado; P2s). Correções aplicadas pós-review: attachChatClient usa Set compartilhado; tipos wsClients/wss anuláveis quando chat desabilitado; bootstrap serverless cacheia Promise; UI só conecta WS quando chatEnabled===true; remoção de console.log do teste; vercel.json sem headers CORS permissivos. Testes existentes ajustados para wss opcional.
  - Revisão independente (2ª rodada, re-revisão integral): APROVADO (P0:0 P1:0 P2:0), veredito por arquivo registrado em REVIEW.md.
  - node scripts/agentic-gate.mjs all — passou
backend_afetado: sim
migracoes: nenhuma
delegado_para_revisao: review
status_entrega: revisao_aprovada_pronto_para_commit
---

# Manifesto — feature/vercel-neon-deploy

## Objetivo

Implementar o MVP de deploy em **Vercel (serverless) + Neon (Postgres serverless)** sem alterar o código da aplicação nem quebrar o desenvolvimento local (`npm run dev`, `scripts/dev-server.sh`, `server.ts`, `compose.yaml`, `Containerfile` intocados). O chat ao vivo (WebSocket `/ws`) fica desabilitado em produção no MVP (opção A): WS só local, Fórum segue funcionando.

## Mudanças

### `api/index.ts` (novo)

Entrypoint serverless da Vercel. Reutiliza o mesmo app HTTP (`createHttpApp` de `src/server/app.ts`), sem WebSocket, sem `listen` e sem Vite. Singleton em módulo para amortizar o cold start; bootstrap do Better Auth idempotente a cada cold start.

### `src/server/app.ts` (modificado)

- Extração de `createHttpApp()`: monta Express + middlewares + rotas (incluindo `/api/health`) sem criar WS nem `listen`. Reutilizável tanto no entrypoint local quanto no serverless.
- `isChatEnabled()`: gate centralizado. Retorna `false` por padrão quando `VERCEL === '1'` ou `AWS_LAMBDA_FUNCTION_NAME` definido; `true` por padrão local. Fica `true` em serverless apenas com `CHAT_ENABLED=true` explícito.
- `/api/health` expõe `chatEnabled`.
- `createAppServer()` mantido para uso local; condiciona o WebSocket a `isChatEnabled()` e retorna `wss`/`wsClients` como `null` (ou set vazio) quando desabilitado.

### `src/server/db/client.ts` (modificado)

Pool pg ajustado para serverless: detecta `VERCEL=1` e monta pool com `max` de `PG_POOL_MAX` (default `1`), `idleTimeoutMillis` de 10 s e `allowExitOnIdle: true`. Local continua `max 15` sem `allowExitOnIdle`. `DATABASE_URL` obrigatória; `sslmode` respeita a URL (Neon exige `sslmode=require` no pooled).

### `src/components/CommunityView.tsx` + `src/lib/chat-enabled.ts` (modificado/novo)

- `src/lib/chat-enabled.ts`: `fetchChatEnabled()` consulta `GET /api/health` e retorna `false` como fallback seguro em caso de falha de rede ou payload inesperado.
- `CommunityView.tsx`: não conecta WebSocket quando `chatEnabled` é falso; desabilita o botão "Chat Ao Vivo" e mostra aviso em pt-BR ("Chat ao vivo indisponível no MVP."); o Fórum segue funcionando normalmente.

### `vercel.json` (novo)

Build `npm run build`, output `dist`, reescreve `/api/*` para a função serverless `api/index.ts` e SPA fallback (filesystem-first) para `dist/index.html`.

### `package.json` (modificado)

Adicionado script `db:migrate = drizzle-kit migrate`.

### `.env.example` (modificado)

Adicionadas `CHAT_ENABLED` e notas de Neon/Vercel (`sslmode=require` pooled, `TRUST_PROXY_HOPS=1`, `APP_URL`/`CORS_ORIGIN` domínio Vercel). Mantidas as variáveis `COMPOSE_*` usadas apenas pelo `compose.yaml`.

### `docs/PODMAN_LOCAL_DEV.md` e `docs/agents/00-contexto-projeto.md` (modificados)

Documentam o deploy MVP Vercel + Neon: o que muda, variáveis obrigatórias, roteamento, preservação do dev local e boas práticas Neon. Seção 11 do contexto do projeto adicionada (numeração das seções seguintes ajustada).

### `docs/adr/0024-deploy-vercel-neon-chat-desabilitado.md` + índice (novo)

ADR-0024 registra contexto, decisão, alternativas consideradas, consequências e estado de implementação. Indexado em `docs/adr/README.md`.

### Testes

- `tests/server/vercel-neon-deploy.test.ts` (novo): testes determinísticos sem rede, sem segredos reais e sem banco real. Valida `isChatEnabled()` nos cenários local/Vercel/Lambda com e sem `CHAT_ENABLED`, valor inválido, e o payload `chatEnabled` do `/api/health`. Mocka `db/client.ts`, `auth/bootstrap.ts` e `dev-log.ts`.

## Decisões de projeto

1. **`api/index.ts` reutiliza `createHttpApp`**: nenhum código novo de rota ou middleware; o app HTTP é idêntico ao local, sem WS/listen/Vite.
2. **Chat desabilitado por padrão em serverless**: decisão do operador (opção A). Só se reativa com `CHAT_ENABLED=true` explícito nas variáveis da Vercel.
3. **Pool pequeno (`max 1` default) em serverless**: evita exaurir conexões Neon entre invocações simultâneas. Ajustável via `PG_POOL_MAX`.
4. **`server.ts` intocado em comportamento**: continua usando `createAppServer()`; o gate de chat já é interno ao `app.ts`.
5. **Nenhuma migração nova**: deploy usa as mesmas migrações versionadas já existentes (`0000`–`0009`).

## Limitações declaradas

- `/api/health` não conecta ao banco (não dispara query); `chatEnabled` vem apenas de variáveis de ambiente. É um discovery de capacidade, não um health de conexão.
- O pool pequeno pode limitar concorrência entre requisições serverless simultâneas; aumentar `PG_POOL_MAX` se a pressão exigir.
- Reativar o chat no Vercel requer `CHAT_ENABLED=true` e infra compatível com WebSocket (o runtime serverless padrão do Vercel não mantém conexões WS abertas entre invocações).

## Próximos passos (após revisão aprovada)

- O operador executa merge `--no-ff` na `main` e push (não feito pelo agente).
- Não criar tag (`v0.2.2` etc.) sem autorização explícita.
