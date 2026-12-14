# Runbook — paralelismo por lanes

> Decisão: [ADR-0023](../adr/0023-paralelismo-por-lanes.md). Regras de entrega: [`../agents/README.md`](../agents/README.md), [`../agents/06-review.md`](../agents/06-review.md) e [`../agents/07-versionamento.md`](../agents/07-versionamento.md).

Uma **lane** é o conjunto mínimo para um agente trabalhar sem atropelar outro:

| Recurso | Valor |
|---|---|
| Diretório | `../aprova-foco-worktrees/<slug>` (fora do repositório) |
| Branch | `<tipo>/<slug>` — `feature/`, `fix/`, `docs/`, `chore/` |
| Porta | 3101, 3102, … reservada no `.env` da lane |
| Banco | `aprovafoco_<slug_com_underscores>` |
| Artefatos | `docs/deliveries/<branch-com-hifens>/MANIFESTO.md` e `REVIEW.md` |

O checkout canônico continua sendo o ambiente principal: `npm run dev`, Vite/HMR e o `.env` dele não mudam. As lanes são **aditivas**.

## Pré-requisitos

- `git`, `npm`, `opencode` no PATH.
- Postgres local acessível pela `DATABASE_URL` do `.env` canônico (ou do ambiente). Sem conexão, a lane é criada com aviso e as migrações ficam pendentes.
- `psql`/`createdb`/`dropdb` para criar e derrubar bancos. Ausentes, crie o banco à mão.

## Comandos

```sh
scripts/lane.sh new <slug> [--port N] [--type feature|fix|docs|chore] [--base main]
scripts/lane.sh list
scripts/lane.sh env <slug>
scripts/lane.sh dev <slug>
scripts/lane.sh open <slug>
scripts/lane.sh run <slug> --agent <papel> "<instrução>"
scripts/lane.sh sync <slug> [--base main]
scripts/lane.sh rm <slug> [--force] [--drop-db] [--base main]
```

- `new` cria worktree + branch, grava `.env` com `PORT` e `DATABASE_URL` da lane, cria o banco, roda `npm ci` e aplica `drizzle-kit migrate`. A criação é serializada por `flock` para duas lanes não escolherem a mesma porta ou o mesmo banco.
- `dev` sobe o servidor **daquela** lane na porta dela (`PORT` explícito para o `dev-server.sh`); não derruba o servidor de outra lane.
- `run` despacha um agente no worktree com `opencode run --auto`; `--agent` aceita `arquiteto`, `design`, `developer`, `testing`, `security`, `review` ou `versionamento` e **recusa `build`** (o build é a sessão interativa, onde `ask` ainda é confirmação humana). O filho roda sem agente SSH e sem helper de credencial, com `GIT_TERMINAL_PROMPT=0`.
- `rm` recusa lane com alterações ou branch não mesclada; `--force` assume o risco e `--drop-db` derruba o banco. O caminho da lane é validado e confinado a `LANES_DIR`, então um slug com travessia não alcança o worktree de outra lane.

## Fluxo de uma entrega

```sh
# 1. impacto e briefing (read-only, no checkout principal)
#    build -> arquiteto: mapa de impacto, ADR e briefing

# 2. abrir a lane
scripts/lane.sh new vercel-neon-deploy --type feature

# 3. implementar
scripts/lane.sh run vercel-neon-deploy --agent developer "<briefing aprovado>"

# 4. gates dentro da lane (Bash no diretório da lane)
cd ../aprova-foco-worktrees/vercel-neon-deploy
npm run typecheck && npm run check && npm test && npm run agent:check

# 5. revisão independente (sessão separada, read-only)
# passe base, manifesto e resumo dos gates para evitar releitura/reexecução
scripts/lane.sh run vercel-neon-deploy --agent review "Revise 100% do diff main..HEAD. Base: main. Manifesto: docs/deliveries/feature-vercel-neon-deploy/MANIFESTO.md. Gates já executados (não repetir): typecheck/check/test/agent:check verdes. Devolva veredito por arquivo e custo da revisão."

# 6. operador: rebase, merge --no-ff e autorização de push
scripts/lane.sh sync vercel-neon-deploy
git switch main && git merge --no-ff feature/vercel-neon-deploy

# 7. limpeza (só depois do merge)
scripts/lane.sh rm vercel-neon-deploy --drop-db
```

## Regras

| # | Regra | Garantia |
|---|---|---|
| R1 | 1 entrega = 1 lane = 1 branch = 1 manifesto | `lane.sh` deriva tudo do slug |
| R2 | Nenhum commit na `main`; merge só `--no-ff` | gate `branch` no pre-commit |
| R3 | Arquivos globais têm **um dono por vez** | ver tabela abaixo |
| R4 | Migração serializada: duas lanes não alteram `drizzle/` ao mesmo tempo | `lane.sh list` mostra quem está ativo |
| R5 | Runtime isolado: porta, banco, `.env` e `node_modules` por lane | bootstrap do `lane.sh new` |
| R6 | Revisor ≠ autor, em sessão separada e read-only | `review` nega `edit`; gate compara `revisor`/`autor` |
| R7 | Merge em fila, uma branch por vez, rebase antes | merge é ato do operador; papéis despachados com `--auto` negam `git merge` e push |
| R8 | `--auto` só dentro da lane; `deny` vence `--auto` | bloco de negação em todos os papéis, com `deny` depois das permissões |
| R9 | Lane só é removida limpa e mesclada | `lane.sh rm` recusa sem `--force`; agentes têm `scripts/lane.sh rm` negado |
| R10 | Push, merge e remoção forçada são do operador; tag é restrita ao `versionamento` | negação de `git push`, `git merge`, `git worktree remove`, `scripts/lane.sh rm`, `dropdb` e `rm -rf` nos sete papéis (despachados com `--auto`); `build` mantém `merge` como `ask` e `run` recusa `build`; `git tag` negado nos demais papéis |

A negação é textual e cobre comando no início e após `&&`/`;` — não é sandbox. Comandos que apenas mencionam um termo proibido também são barrados (por exemplo, `rg 'dropdb' docs`); nesse caso use leitura de arquivo ou `grep` sobre um padrão que não contenha o termo literal. Para reduzir escapes, `lane.sh run` remove `SSH_AUTH_SOCK`, `GIT_ASKPASS`, `SSH_ASKPASS` e `credential.helper` do filho e desliga o prompt (`GIT_TERMINAL_PROMPT=0`). A garantia real continua sendo que a lane é descartável e o operador não autoriza push sem revisar o diff.

### Donos dos arquivos globais

Estes arquivos não podem ser editados por duas lanes na mesma janela. A segunda lane **rebaseia** depois que a primeira mesclar (ou reserva o recurso antes de começar).

| Arquivo | Recurso a reservar |
|---|---|
| `docs/adr/README.md` | próximo número de ADR |
| `drizzle/meta/_journal.json` + snapshots | ordem das migrações |
| `package.json` | versão |
| `docs/agents/00-contexto-projeto.md` | seção e contagem de testes |
| `.env.example` | novas variáveis |

## Papéis: quando paralelizar

| Papel | Paraleliza com outra lane? | Observação |
|---|---|---|
| `arquiteto` | sim, read-only | mapa de impacto antes de codar |
| `developer` | sim, se os arquivos forem disjuntos | dois developers nos mesmos arquivos = conflito |
| `design` | sim, restrito a `src/components/**` | não edita servidor |
| `testing` | sim | cobre a mudança da própria lane |
| `security` | sim, read-only | audita o diff |
| `review` | sim, read-only | sempre em sessão separada da autoria |
| `versionamento` | **não** durante implementação | merge, tag e release são serializados |

**Nunca em paralelo:** `src/repositories/contracts.ts`, `src/server/routes/v1.ts`, `src/server/repositories/{PostgresRepository,postgres}.ts` e `src/server/db/schema.ts` em duas lanes ao mesmo tempo — é o acoplamento listado no contexto do projeto.

## Diagnóstico

| Sintoma | Causa provável | Ação |
|---|---|---|
| `worktree já existe` | lane anterior não removida | `scripts/lane.sh list`, `rm` ou escolha outro slug |
| `branch já existe` | branch órfã de lane removida | `git branch -D <branch>` após conferir o merge |
| `sem conexão com o Postgres` | banco parado | suba o Postgres local e rode `DATABASE_URL=… npx drizzle-kit migrate` na lane |
| servidor de outra lane caiu | rodou `npm run dev` sem `PORT` | use `scripts/lane.sh dev <slug>` |
| papel não aparece no seletor | agente sem `mode: all` | confira `.opencode/agents/<papel>.md` e rode `opencode reload` |
| `agente:check` falha na lane | manifesto/parecer ausentes ou desatualizados | gere o manifesto do diff real e delegue o parecer |

## Limpeza periódica

```sh
scripts/lane.sh list                 # o que está ativo
git worktree prune                   # remove metadados de worktrees já apagados
git branch --merged main | grep -E '^(feature|fix|docs|chore)/'   # branches mescladas
```

Bancos órfãos: `dropdb --maintenance-db="<DATABASE_URL canônica>" --if-exists aprovafoco_<slug>`.
