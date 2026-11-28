---
agente: developer
session_id: "ses_ddd5c6a27ffeEr8KOJ63x7P1jZ"
branch: docs/codespace-devcontainer
base: 656507c
arquivos_alterados:
  - .devcontainer/devcontainer.json
  - .devcontainer/docker-compose.yml
  - docs/PODMAN_LOCAL_DEV.md
  - docs/agents/00-contexto-projeto.md
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - python3 (parse JSON do devcontainer, merge YAML dos compose e resolução do caminho relativo do volume)
  - git diff --check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — docs/codespace-devcontainer

## Objetivo

Permitir rodar o AprovaFoco em um GitHub Codespace com Node 22 e PostgreSQL 16 sem configuração manual de container, mantendo os segredos fora do repositório.

## Mudanças

- `.devcontainer/devcontainer.json`: define o Codespace com `dockerComposeFile` usando o `compose.yaml` da raiz mais o overlay local; serviço `app-dev`; `workspaceFolder: /workspaces`; `postCreateCommand: npm ci`; `postStartCommand: npx drizzle-kit migrate`; encaminhamento automático da porta 3000.
- `.devcontainer/docker-compose.yml`: acrescenta o serviço `app-dev` sobre a imagem `mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm`, com `depends_on` do `db` (healthcheck do compose base), `DATABASE_URL` apontando para o host `db`, `HOST=0.0.0.0`, `PORT=3000` e mount `.:/workspaces:cached` com `working_dir: /workspaces`. O `.` é resolvido pelo Compose a partir do **primeiro** arquivo (`compose.yaml`, na raiz do repositório), conforme a documentação oficial do Docker — ou seja, é a raiz do repositório.
- `docs/PODMAN_LOCAL_DEV.md`: nova seção 7 com o passo a passo no Codespace, `.env` com segredos fora do git, URL pública para `APP_URL`/`CORS_ORIGIN`, `TRUST_PROXY_HOPS` opcional, bootstrap do admin e diferenças em relação ao Podman.
- `docs/agents/00-contexto-projeto.md`: mapa de diretórios passa a incluir `.devcontainer/` e registra que o guia operacional cobre Podman e Codespace.

## Correção após a primeira revisão (P0)

O parecer anterior apontou que `${localWorkspaceFolder}` não é substituído dentro de arquivos Compose e que `/workspaces/<basename>` não existia com o mount original, quebrando `postCreateCommand`, `postStartCommand` e a abertura da IDE. Corrigido conforme as referências oficiais:

- Especificação de devcontainer: com Docker Compose, `workspaceMount` não se aplica; `workspaceFolder` define o caminho padrão e os scripts de ciclo de vida executam a partir dele.
- Documentação do Docker CLI: com múltiplos arquivos Compose, **todas** as paths relativas são resolvidas a partir do primeiro arquivo informado (`../compose.yaml` → raiz do repositório).

Resultado: mount `.:/workspaces:cached`, `working_dir: /workspaces` e `workspaceFolder: /workspaces` — todos apontando para o mesmo diretório existente, sem variáveis não interpoladas.

## Base declarada

`base: 656507c` — ponta da `main` após os três merges aprovados.

## Verificação

- `npm run typecheck`, `npm run check`, `npm test` (**186/186**), invariantes, manifesto e `git diff --check`: OK.
- `devcontainer.json` parseado como JSON; `compose.yaml` e o overlay parseados como YAML e combinados: serviços efetivos `app`, `app-dev` e `db`; `app-dev` depende de `db` com `condition: service_healthy`; o caminho `.` do volume resolvido para a raiz do repositório.
- Nenhuma linha de `src/**` alterada; nenhum segredo real, token ou `.env` versionado.

## Riscos e pontos de atenção para o revisor

- Confirme a resolução do mount `.:/workspaces:cached` com múltiplos compose files (primeiro arquivo na raiz) e que `workspaceFolder`/`working_dir` apontam para o mesmo diretório.
- Confirme que o serviço `app` do perfil `full` não é iniciado (o código roda em modo dev dentro do Codespace) e que o `db` do compose base traz healthcheck.
- `postStartCommand` reaplica migrações versionadas a cada start, usando a `DATABASE_URL` do container; verifique se isso é idempotente e se não introduz segredos no repositório.
- A URL pública do Codespace não pode ser conhecida no build; a documentação orienta preencher `APP_URL`/`CORS_ORIGIN` no `.env`. Confirme que a orientação é coerente com o CORS/CSRF do projeto.
- Nenhuma alteração em contratos, rotas, schema, auth ou política de provedores de IA.
