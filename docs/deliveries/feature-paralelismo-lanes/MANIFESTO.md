---
agente: build
session_id: "ses_d904dd4e7ffeR3peO6RtoI66J1"
branch: feature/paralelismo-lanes
base: main
arquivos_alterados:
  - .opencode/agents/arquiteto.md
  - .opencode/agents/design.md
  - .opencode/agents/developer.md
  - .opencode/agents/review.md
  - .opencode/agents/security.md
  - .opencode/agents/testing.md
  - .opencode/agents/versionamento.md
  - .opencode/commands/nova-entrega.md
  - AGENTS.md
  - docs/adr/0023-paralelismo-por-lanes.md
  - docs/adr/README.md
  - docs/agents/00-contexto-projeto.md
  - docs/runbooks/paralelismo-lanes.md
  - opencode.jsonc
  - scripts/lane.sh
  - tests/client/jogos-hub.test.ts
  - tests/server/question-scale-schema.test.ts
  - tests/tooling/agents-config.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - git diff --check main..HEAD
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - opencode debug config (worktree.directory e permissões resolvidas)
  - opencode debug agents (sete papéis com mode=all e deny aplicado)
  - bash -n scripts/lane.sh
  - scripts/lane.sh --help
  - scripts/lane.sh new teste-lanes --port 3199 (smoke em LANES_DIR temporário; lane removida depois)
backend_afetado: nao
migracoes: nenhuma
delegado_para_revisao: review
---

# Manifesto — feature/paralelismo-lanes

## Objetivo

Permitir que vários agentes trabalhem em paralelo no OpenCode sem colidir no mesmo checkout, mantendo as garantias já exigidas pelo repositório (branch por entrega, manifesto, parecer independente e gates). O operador deixa de conviver com apenas `build` e `plan` no seletor da TUI: os sete papéis passam a ser selecionáveis como agentes primários e continuam disponíveis como subagentes.

## Mudanças

### `.opencode/agents/*.md` (7 arquivos)

- `mode: subagent` → `mode: all` em `arquiteto`, `design`, `developer`, `review`, `security`, `testing` e `versionamento`.
- Bloco final de permissões negando, em todos os papéis: `git push` (inclusive `git -C <dir> push`), `git merge` (inclusive `git -C <dir> merge`), `git reset --hard`, `git clean`, `git worktree remove`, `scripts/lane.sh rm` (inclusive via `bash scripts/lane.sh rm`), `dropdb` e `rm -rf`/`rm -fr`/`rm -Rf`, também nas formas encadeadas com `&&` e `;`. `git tag` é negado nos seis papéis que não são `versionamento`. Como os sete papéis são despachados com `--auto`, `ask` seria auto-aprovado — por isso merge neles é `deny`. `deny` vence `--auto`, então o despacho assíncrono não abre caminho para push, merge, reset destrutivo, remoção de lane ou derrubada de banco.
- O bloco de negação fica **depois** das permissões que precisa sobrepor; a precedência do OpenCode é a última regra que casa. `review` mantém a allowlist read-only e `git merge-base*` continua liberado porque a negação não é aplicada a ele (o `shell "*": deny` do papel já cobre merge).
- O adaptador continua sendo uma ponte curta para `docs/agents/0N-<papel>.md`; nenhuma regra foi duplicada.

### `opencode.jsonc`

- `worktree.directory: "../aprova-foco-worktrees"` — lanes fora do checkout canônico, sem sujar `git status` nem exigir entrada no `.gitignore`.
- Permissões do `build`: nega push, reset `--hard`, `clean`, `worktree remove` e os mesmos comandos destrutivos; `git merge` fica como `ask`. O `build` é a sessão **interativa**, onde `ask` é uma confirmação humana real; `scripts/lane.sh run` recusa `--agent build`, então o caminho `--auto` nunca alcança esse `ask`.

### `scripts/lane.sh` (novo, executável)

Bootstrap determinístico de uma lane:

- `new <slug> [--port N] [--type ...] [--base ...]`: worktree + branch + `.env` com `PORT` e `DATABASE_URL` próprios + banco `aprovafoco_<slug>` + `npm ci` + `drizzle-kit migrate`.
- `list`, `env`, `dev`, `open`, `run`, `sync`, `rm`.
- `dev` passa a porta da lane explicitamente ao `scripts/dev-server.sh`, que mata apenas a porta recebida — uma lane não derruba o servidor de outra.
- `run` despacha `opencode run --auto --agent <papel>` dentro do worktree; a instrução aceita vários argumentos e é remontada com espaço. Recusa `--agent build` (o build é interativo) e remove do filho `SSH_AUTH_SOCK`, `GIT_ASKPASS`, `SSH_ASKPASS` e os helpers de credencial, com `GIT_TERMINAL_PROMPT=0` — defesa em profundidade contra o push composto que a denylist textual não enumera.
- `rm` valida o slug, confina o caminho a `LANES_DIR` (travessia como `x/../outra-lane` e symlink para fora são rejeitados), recusa lane suja ou com branch não mesclada — aceita `--base` — e só derruba o banco com `--drop-db`.
- `new` valida `--port` numérico na faixa 1024-65535 e serializa a criação com `flock` (avisa quando o `flock` não existe) para duas lanes não escolherem a mesma porta ou banco. `next_port` lê o caminho do `worktree list --porcelain` sem truncar diretórios com espaço.
- Falha de Postgres degrada com aviso e instrução de migração, em vez de abortar a lane.

### `.opencode/commands/nova-entrega.md` (novo)

Comando `/nova-entrega <slug> <objetivo>`: orquestra arquiteto (mapa de impacto) → criação da lane → despacho do developer → gates na lane → revisor independente, e para no gate humano (merge, push, tag e remoção continuam sendo do operador).

### `docs/adr/0023-paralelismo-por-lanes.md` + índice

ADR com contexto, decisão, alternativas (subagentes no mesmo diretório, clones, `--worktree` puro, plugin de strategy) e consequências. Indexado em `docs/adr/README.md`.

### `docs/runbooks/paralelismo-lanes.md` (novo)

Regras operacionais: anatomia da lane, pré-requisitos, comandos, fluxo de entrega, donos dos arquivos globais (índice de ADR, journal do Drizzle, `package.json`, contexto do projeto, `.env.example`), fila de merge com rebase antes do `--no-ff`, papéis que paralelizam e diagnóstico.

### `AGENTS.md` e `docs/agents/00-contexto-projeto.md`

- Ponte de uma linha no `AGENTS.md` para o runbook.
- §2 ganha `scripts/lane.sh` na tabela de comandos; §7 contabiliza a suíte nova; §9 e §12 documentam lanes, `mode: all` e as negações.

### Testes

- `tests/tooling/agents-config.test.ts` (novo): guarda determinística de que os sete papéis declaram `mode: all`; de que comandos **concretos** (`git push origin main`, `git -C … push`, `git merge --no-ff …`, `cd … && git merge …`, `rm -rf …`, `dropdb …`, `scripts/lane.sh rm …`) resolvem para `deny` pela última regra que casa — inclusive a regra ampla `shell "*"`; de que mover o bloco de negação para antes do `ask` quebra o teste; de que `git tag` só é permitido ao `versionamento`; de que a allowlist do `review` continua valendo para `git status`/`git diff`/`git merge-base`; de que `opencode.jsonc` tem `worktree.directory`, o mesmo bloco no `build` e `git merge` como `ask`; de que `run` recusa `build` e papel inexistente e remove credenciais de push do filho; de que todo subcomando recusa slug com travessia e symlink para fora de `LANES_DIR`; de que `--port` não numérico falha antes de criar lane; e de que ADR e runbook estão publicados. 17 testes.
- `tests/client/jogos-hub.test.ts`: recalibra a guarda de tamanho de `src/App.tsx` (459 → 462). A asserção estava vermelha na `main` desde `b1e4a85`, que adicionou 3 linhas ao arquivo sem atualizar a contagem; não tem relação funcional com lanes, mas mantém a suíte verde.
- `tests/server/question-scale-schema.test.ts`: timeout de 30 s no backfill da migração 0003, que leva ~6-7 s em PGlite e estourava o padrão de 5 s sob carga paralela. Não muda a asserção.

## Decisões de projeto

1. A unidade de isolamento é a **lane** (worktree + runtime), não o subagente. Subagentes herdam o diretório do pai; dois subagentes no mesmo checkout continuam colidindo. O `default_agent` permanece intocado.
2. O bootstrap fica no shell script, não em `opencode run --worktree=<nome>`: a TUI cria o worktree, mas não copia `.env`, não reserva porta, não cria banco e não instala dependências.
3. Segurança por negação: `--auto` só dispensa confirmação do que não foi negado. Push (`git push` e `git -C … push`), merge (`git merge` e `git -C … merge`), reset destrutivo, `git clean`, remoção de worktree, `scripts/lane.sh rm`, `dropdb`, `rm -rf` e `git tag` (fora do `versionamento`) continuam exigindo o operador. O `build` interativo mantém merge como `ask`; `run` recusa `build`, e o filho despachado roda sem agente SSH/helper de credencial.
4. A `main` não é tocada por agente: o pre-commit já bloqueia commit direto e o merge continua `--no-ff` após parecer aprovado — executado pelo operador.
5. O slug é a única chave de caminho: todo subcomando valida o formato e confina o diretório resolvido a `LANES_DIR`, para que um slug com travessia ou symlink não alcance o worktree de outra lane.

## Limitações declaradas

- Criar worktree pela TUI (Ctrl+N) não roda o bootstrap da lane; nesse caso é preciso `scripts/lane.sh new` antes de confiar no ambiente.
- `worktree.strategy` por plugin foi avaliado e adiado: adiciona dependência de `@opencode/plugin` para um ganho que o script entrega hoje.
- Migrações de lanes diferentes continuam serializadas por convenção (um dono por vez); não há trava distribuída, apenas `flock` local na criação da lane.
- O parecer do revisor é read-only: quem grava `REVIEW.md` é o orquestrador, a partir do veredito devolvido pela sessão de revisão.
- O banco de cada lane é local; sem Postgres acessível, a lane é criada com migrações pendentes.
