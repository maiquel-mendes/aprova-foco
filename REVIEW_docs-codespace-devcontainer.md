---
revisor: review
autor: developer
branch: docs/codespace-devcontainer
resultado: APROVADO
veredito_por_arquivo:
  - ".devcontainer/devcontainer.json: APROVADO"
  - ".devcontainer/docker-compose.yml: APROVADO"
  - "docs/PODMAN_LOCAL_DEV.md: APROVADO"
  - "docs/agents/00-contexto-projeto.md: APROVADO"
---

# Parecer do revisor

- Manifesto recebido: `developer`, `ses_ddd5c6a27ffeEr8KOJ63x7P1jZ`, base `656507c`, delegado para `review`.
- Inventário git: 4 arquivos efetivos | Manifesto: 4 arquivos | Divergência: não.
- `git diff 656507c..HEAD --name-only` vazio; `git log --oneline 656507c..HEAD` vazio; `HEAD` permanece em `656507c`. As alterações estão no working tree/untracked: 2 modificados e 2 novos. `git diff --cached --name-only` vazio.
- Artefatos `MANIFESTO_*`/`REVIEW_*` ficam fora do inventário, conforme a spec.
- Revisor impedido? não — declaro que não participei da autoria deste diff nem sugeri o trecho aplicado.

## Veredito por arquivo

| Arquivo | Veredito | Justificativa |
|---|---|---|
| `.devcontainer/devcontainer.json` | APROVADO | `dockerComposeFile` mantém a ordem correta (`../compose.yaml` primeiro, overlay depois); `service: app-dev`; `workspaceFolder: /workspaces` coincide com o mount e com `working_dir`; `postCreateCommand: npm ci` e `postStartCommand: npx drizzle-kit migrate` executam a partir da raiz montada. Porta 3000 encaminhada. Sem segredo embutido. |
| `.devcontainer/docker-compose.yml` | APROVADO | Overlay cria apenas `app-dev` sobre Node 22; `depends_on.db.condition: service_healthy` respeita o healthcheck do base; `DATABASE_URL` usa o host `db`; `HOST=0.0.0.0` e `PORT=3000` casam com `server.ts:35`. O volume `.:/workspaces:cached` resolve para a raiz do repo porque o primeiro Compose é `../compose.yaml`; não há variável devcontainer não interpolada no Compose. |
| `docs/PODMAN_LOCAL_DEV.md` | APROVADO | Nova seção 7 descreve fielmente o fluxo corrigido: raiz em `/workspaces`, migração via `DATABASE_URL` do container, `.env` gitignored com segredos, `APP_URL`/`CORS_ORIGIN` pela URL encaminhada, `TRUST_PROXY_HOPS` opcional, bootstrap admin e orientação de reinício após alterar `.env`. Sem promessa falsa sobre o mount. |
| `docs/agents/00-contexto-projeto.md` | APROVADO | Mapa de diretórios atualizado apenas com `.devcontainer/` e com a cobertura Podman/Codespace do guia; não duplica regras de outras specs. |

## Achados

- **P0 anterior satisfatoriamente corrigido — `.devcontainer/docker-compose.yml:19-21` / `.devcontainer/devcontainer.json:5`** — o mount passou de `${localWorkspaceFolder}:/workspaces:cached` para `.:/workspaces:cached`, com `working_dir: /workspaces`, e o `workspaceFolder` passou de `/workspaces/${localWorkspaceFolderBasename}` para `/workspaces`. A especificação oficial do devcontainer define que, com Docker Compose, `workspaceMount` não se aplica e os lifecycle scripts executam a partir de `workspaceFolder`; a documentação do Docker CLI define que, com múltiplos arquivos Compose, todos os caminhos relativos são resolvidos a partir do primeiro arquivo informado. Como `dockerComposeFile[0]` é `../compose.yaml` (raiz do repo), `.` resolve para a raiz do repositório. O diretório de trabalho agora existe e é o mesmo para IDE, terminal, `npm ci` e migrações.
- **Ausência de variáveis não interpoladas confirmada — `.devcontainer/docker-compose.yml:1-21`** — não há `${localWorkspaceFolder}`, `${containerWorkspaceFolder}`, `${localEnv:*}` ou `${workspaceFolder}` no Compose. A dependência de `${localWorkspaceFolder}` ficou restrita a arquivos onde a especificação a define, e o overlay não usa mais essa variável.
- **Serviço `app` preservado e não iniciado — `compose.yaml:27-28` / `.devcontainer/docker-compose.yml:5`** — `app` continua com `profiles: ["full"]`. O CLI do devcontainer monta os `-f` na ordem declarada e executa `docker compose up -d` sem ativar perfis adicionais; portanto, sobe `db` e `app-dev`, mas não o `app` do perfil `full`. Isso casa com a documentação: o código roda em modo dev dentro do Codespace.
- **Migrações idempotentes e sem segredo no repositório — `drizzle.config.ts:8` / `.devcontainer/docker-compose.yml:13` / `.devcontainer/devcontainer.json:15`** — `drizzle-kit` lê `process.env.DATABASE_URL`; o serviço `app-dev` fornece essa variável com host `db`. `postStartCommand` reaplica migrações versionadas a cada start; o mecanismo versionado do Drizzle é idempotente. A credencial presente é o placeholder de dev local já existente no `compose.yaml`, não um segredo real; nenhum `.env` está versionado e `.gitignore` cobre `.env*` com exceção de `.env.example`.
- **Coerência de CORS/CSRF/sessão — `docs/PODMAN_LOCAL_DEV.md:175-194` / `src/server/auth/origins.ts:4-8` / `src/lib/api.ts:16-21` / `src/server/app.ts:63-66`** — `APP_URL` e `CORS_ORIGIN` com a URL encaminhada alimentam `getTrustedOrigins()`, usada por CORS/CSRF e pelo handshake WebSocket; a comparação é por protocolo e host, compatível com o valor sem barras finais orientado no guia. `apiFetch` mantém `credentials: 'include'`, e `TRUST_PROXY_HOPS=1` é adequadamente opcional para o proxy do Codespace.
- **Nenhum achado novo em aberto.** P0: 0 | P1: 0 | P2: 0.

Verificações executadas nesta revisão: `npm run typecheck` OK; `npm run check` OK, com 30 infos preexistentes em arquivos fora do diff e nenhuma regressão introduzida; `npm test` 25 arquivos / 186 testes aprovados; `node scripts/agentic-gate.mjs invariants` OK; `node scripts/agentic-gate.mjs manifesto` OK; `git diff --check` limpo; `git diff -- src/` vazio; `git ls-files .env` vazio; `package-lock.json` versionado; leitura e conferência do JSON do devcontainer, do merge dos dois Compose e da resolução do volume conforme as referências oficiais citadas.

## Resumo

- P0: 0 | P1: 0 | P2: 0
- Resultado: **APROVADO**
- Próximo passo: salvar este parecer como `REVIEW_docs-codespace-devcontainer.md` e seguir o fluxo normal de gate/merge. O revisor não editou, commitou, fez push ou merge nesta entrega.
