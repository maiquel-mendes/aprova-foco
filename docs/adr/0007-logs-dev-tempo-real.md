# 0007 — Logs de front e backend em tempo real no desenvolvimento

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0002](./0002-biome-tooling.md), [0005](./0005-chaves-provedores-criptografadas.md), `../agents/00-contexto-projeto.md`, `../agents/04-testing.md`, `../agents/05-security.md`

## Contexto

Antes desta decisão, os erros de desenvolvimento ficavam espalhados: 43 `catch` em `routes/v1.ts` devolviam `err.message` ao cliente sem registrar nada, o frontend não tinha handler global (`ErrorBoundary` só cobria render e não enviava nada), e não havia captura de `unhandledRejection`/`uncaughtException` no servidor. Testes manuais e automatizados não conseguiam correlacionar uma falha visível na UI com a exceção correspondente no backend — especialmente em rejeições de `useEffect` e handlers assíncronos, que hoje viram promessas não tratadas.

Vite já roda em middleware mode dentro do mesmo processo do Express e compartilha o `http.Server` do `/ws` (`server.ts`), então não é necessário abrir nova porta nem introduzir dependência de observabilidade para ter um fluxo unificado.

## Decisão

1. **Buffer em memória dev-only** (`src/server/dev-log.ts`): até 400 eventos `{ ts, source, level, message, context }`, com `source ∈ {backend, browser, test}`. Nenhuma rota/painel é montado quando `NODE_ENV=production`. `DEV_LOGS=false` desliga o recurso explicitamente, inclusive a gravação em disco.
2. **Captura automática no backend**: `console.error`/`console.warn` são espelhados para o buffer sem alterar a saída do terminal; middleware de resposta registra todo `4xx/5xx` com corpo `{ error }` — isso cobre os `catch` existentes sem editar 43 rotas; handlers de `uncaughtException`/`unhandledRejection` registram falhas de processo e mantêm o servidor de dev vivo com `exitCode=1`.
3. **Captura global no browser** (`src/lib/dev-logs.ts`): `error`, `unhandledrejection`, `console.error`/`warn`, erros de `apiFetch` e `ErrorBoundary.componentDidCatch`. Eventos são agrupados em lotes de 300 ms (máx. 40) e enviados por `fetch` com `credentials: 'include'`. O módulo usa `import.meta.env.DEV`, portanto é eliminado do build de produção; `VITE_DEV_LOGS=false` desliga a captura mesmo em dev.
4. **Visualizador em tempo real**: página autocontida em `GET /dev/logs` (dev-only, admin, HTML embutido sem build) consome SSE em `GET /api/v1/dev/logs/stream`, também dev-only e admin-only, com filtros por origem/nível e snapshot dos últimos 60 eventos na conexão. Não há novo bundle nem componente React adicionado ao app.
5. **Testes automatizados**: `tests/setup.ts` encaminha `console.error`/`warn` dos testes para o mesmo buffer quando `DEV_LOG_INGEST_URL` está definido; o script `npm run test:watch` mantém o Vitest em modo observação. Sem a variável, os testes permanecem determinísticos e sem rede.
6. **Redação obrigatória**: toda mensagem passa por `redactSecrets()` (já usado pelo roteador de IA) e por sanitização de controles; contexto é serializado com no máximo 3 níveis e chaves sensíveis (`authorization`, `cookie`, `apiKey`, `password`, `token`, `secret`, …) removidas. Chaves de provedores, ciphertext e tokens de sessão nunca entram no buffer nem no arquivo.
7. **Persistência local para agentes**: eventos `warn`/`error` são anexados em NDJSON em `.dev-logs/errors.ndjson` (ou `DEV_LOG_FILE`), dentro do projeto e **gitignored**. A rotação mantém até 3 arquivos de 2 MB (`errors.ndjson`, `errors.ndjson.1`, `.2`, `.3`). O arquivo sobrevive ao reinício do processo e permite que agentes de IA leiam o histórico com `tail`/`jq` sem depender do painel volátil. `info`/`debug` não são gravados.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Pino/Winston + arquivo de log | Adicionaria dependência e configuração; o stream em tempo real resolve a correlação, e a persistência é feita com `node:fs` e NDJSON, sem biblioteca. |
| Reescrever os 43 `catch` para logar | Difuso, fácil de esquecer em mudanças futuras; o middleware de resposta cobre todos de uma vez. |
| Reaproveitar o `/ws` do chat | Hoje qualquer usuário autenticado conecta; exigiria filtrar destinatários por papel e misturar protocolo de chat com telemetria. SSE admin-only é mais simples e isolado. |
| Enviar logs de teste por arquivo | Não dá acompanhamento em tempo real nem corrige a ausência de correlação com o servidor de dev. |
| Painel React dentro do app | Aumentaria bundle e exigiria estado global apenas para dev; a página HTML autocontida resolve sem tocar na UI. |

## Consequências

- O visualizador depende de sessão de admin e só existe em dev. Usuários comuns não recebem eventos.
- O buffer do painel é volátil: reiniciar o processo limpa os eventos em memória, mas `warn`/`error` permanecem no NDJSON gitignored. O botão **Limpar** esvazia apenas o buffer/painel; o arquivo é histórico e não é apagado.
- `console.error`/`warn` continuam indo ao terminal — a captura é aditiva.
- Desligar HMR (`DISABLE_HMR=true`) não afeta os logs.
- Ingestão de testes exige loopback; ingestão do browser depende do middleware CSRF existente (same-origin) e de cota de 120 eventos/min por IP.

## Segurança

- Rotas e página são condicionadas a `NODE_ENV !== 'production'` **e** `DEV_LOGS !== 'false'`; em produção elas sequer são registradas (404).
- Leitura, limpeza e SSE exigem `requireAuth` + `requireRole('admin')`.
- `POST /api/v1/dev/logs` aceita somente `browser` ou `test` como origem (um cliente não pode forjar eventos `backend`), é limitado por IP e rejeita `test` fora de loopback.
- Eventos são escapados no HTML do visualizador (`esc()`), evitando injection via mensagem de erro.
- Redação centralizada impede que segredos de `.env`, chaves de provedores e bearer tokens vazem para o painel ou para `.dev-logs/`.
- O diretório `.dev-logs/` está no `.gitignore`; o arquivo contém apenas texto redacionado e nunca deve ser anexado a commits, issues ou PRs.

## Verificação de aceite

- Com `npm run dev`, abrir `/dev/logs` com sessão de admin mostra eventos ao vivo, incluindo um `console.error` disparado no console do browser e um 500 de uma rota.
- Rodar `DEV_LOG_INGEST_URL=http://127.0.0.1:3000/api/v1/dev/logs npm run test:watch` reflete erros/warnings dos testes no painel.
- Com `NODE_ENV=production` (ou `DEV_LOGS=false`), `/dev/logs` e `/api/v1/dev/logs` retornam 404.
- Um valor de `AI_PROVIDER_ENCRYPTION_SECRET` ou `Bearer ...` em mensagem de erro aparece como `[REDACTED]` no painel e no NDJSON.
- Após um `console.error`/erro 500, `.dev-logs/errors.ndjson` contém a linha correspondente; `git status` não mostra o arquivo.
- Sumário de verificação: `npm run check`, `npm run typecheck`, `npm test`, `npm run build` e `git diff --check` verdes.
