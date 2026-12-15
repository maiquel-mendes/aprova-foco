# ADR-0024: Deploy MVP Vercel + Neon com chat desabilitado em produção

## Contexto

O AprovaFoco tem um único backend (Express + Drizzle + Postgres + Better Auth, ADR-0001) rodando localmente via `npm run dev` → `scripts/dev-server.sh` → `tsx server.ts`. O objetivo do MVP é implantar em **Vercel (serverless) + Neon (Postgres serverless)** sem alterar o código da aplicação nem quebrar o desenvolvimento local (`compose.yaml`, `Containerfile`, `server.ts` intocados).

Vercel serverless funciona como funções curtas de vida: não há processo longo, não há `listen` e não há WebSocket nativo (salvo configurações específicas de infra). Neon é Postgres serverless com conexões limitadas; pools grandes entre invocações simultâneas exaurem conexões.

O chat ao vivo usa WebSocket (`/ws`) no entrypoint local. Em produção serverless não há como manter conexões WebSocket abertas entre invocações. Além disso, o operador decidiu que o chat fica desabilitado no MVP em produção (opção A): WS só local; Fórum segue.

## Decisão

1. **Entrypoint serverless em `api/index.ts`**: reutiliza o mesmo app HTTP (`createHttpApp` de `src/server/app.ts`), sem WebSocket, sem `listen` e sem Vite. Singleton em módulo para amortizar o cold start; bootstrap do Better Auth idempotente a cada cold start.

2. **`src/server/app.ts` extrai `createHttpApp()`**: monta Express + middlewares + rotas (incluindo `/api/health`) sem criar WS nem `listen`. `createAppServer()` continua existindo para uso local e condiciona o WebSocket ao `isChatEnabled()`.

3. **Gate de chat por `CHAT_ENABLED`**: `isChatEnabled()` retorna `false` por padrão quando `VERCEL === '1'` (ou `AWS_LAMBDA_FUNCTION_NAME` definido), e `true` por padrão localmente. Só fica `true` em serverless se `CHAT_ENABLED=true` for declarado explicitamente. `/api/health` expõe `chatEnabled`.

4. **Pool pequeno em serverless:** `src/server/db/client.ts` detecta `VERCEL=1` e monta pool com `max` de `PG_POOL_MAX` (default `1`), `idleTimeoutMillis` de 10 s, `allowExitOnIdle: true`. Local continua `max 15` sem `allowExitOnIdle`. `DATABASE_URL` obrigatória; `sslmode` respeita a URL (Neon exige `sslmode=require` no pooled).

5. **Roteamento Vercel via `vercel.json`**: `/api/*` → função serverless `api/index.ts`; SPA fallback para `dist/index.html` (filesystem first). Build `npm run build`, output `dist`.

6. **Variáveis no Vercel:** `DATABASE_URL` (Neon pooled + `sslmode=require`), `AUTH_SECRET`, `AI_PROVIDER_ENCRYPTION_SECRET`, `APP_URL`, `CORS_ORIGIN`, `TRUST_PROXY_HOPS=1`, `CHAT_ENABLED` (opcional, default `false`), `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (opcional).

7. **UI condicionada:** `src/components/CommunityView.tsx` busca `/api/health` e, quando `chatEnabled` é falso, não conecta WebSocket e mostra "Chat ao vivo indisponível no MVP." O Fórum segue funcionando.

## Alternativas consideradas

- **Manter WS no Vercel via funções serverful:** inviável no plano serverless padrão do Vercel (não mantém conexões abertas entre invocações). Exigiria infra externa (ex.: Cloud Run + WebSocket), fora do escopo do MVP.
- **Chat via polling HTTP em vez de WS:** possível, mas adiciona complexidade de polling no cliente e não estava no escopo da decisão do operador (chat desabilitado no MVP).
- **Habilitar chat por padrão no Vercel:** rejeitado pelo operador; o MVP foca no Fórum e o WS `/ws` fica só local.

## Consequências

- Em produção Vercel (MVP), não há chat ao vivo. O cliente descobre isso via `/api/health` e exibe aviso em pt-BR; o Fórum de Dúvidas funciona normalmente.
- Desenvolvimento local inalterado: `npm run dev` sobe Express + Vite middleware + WS local na porta 3000 com chat ON por padrão.
- Pool pequeno (`max 1` default) reduz risco de exaurir conexões Neon entre invocações, mas pode limitar concorrência entre requisições serverless simultâneas (ajustar `PG_POOL_MAX` se necessário).
- `server.ts`, `compose.yaml`, `Containerfile` não são alterados; nenhum comportamento local é quebrado.

## Estado de implementação

- `api/index.ts`: criado.
- `src/server/app.ts`: `createHttpApp()` extraído; `isChatEnabled()` adicionado; `createAppServer()` condiciona WS.
- `src/server/db/client.ts`: pool serverless pequeno, local default 15.
- `src/components/CommunityView.tsx` + `src/lib/chat-enabled.ts`: UI condicionada ao health.
- `vercel.json`, `package.json` (script `db:migrate`), `.env.example` atualizados.
- `docs/PODMAN_LOCAL_DEV.md` e `docs/agents/00-contexto-projeto.md` documentam o deploy.
