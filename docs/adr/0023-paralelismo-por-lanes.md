# 0023 — Paralelismo por lanes: worktree, papel e isolamento de runtime

- **Status:** Aceito
- **Data:** 2026-12-13
- **Relacionados:** [0001](./0001-backend-unico-better-auth.md), [`../agents/00-contexto-projeto.md`](../agents/00-contexto-projeto.md), [`../agents/README.md`](../agents/README.md), [`../agents/06-review.md`](../agents/06-review.md), [`../agents/07-versionamento.md`](../agents/07-versionamento.md), [`../runbooks/paralelismo-lanes.md`](../runbooks/paralelismo-lanes.md)

---

## Contexto

O repositório já obriga branch por entrega, manifesto, parecer independente e gates no pre-commit/CI. O que faltava era o **ambiente**: vários agentes trabalhando ao mesmo tempo no mesmo checkout disputam `git status`, servidor de dev (a porta 3000 é liberada com `fuser -k`), banco local, `.env` e `node_modules`. O resultado previsível é perda de trabalho, migração aplicada na branch errada e um `npm run dev` derrubando o servidor do vizinho.

No OpenCode, dois papéis de trabalho (`arquiteto`, `developer` etc.) só aparecem no seletor da TUI quando são **agentes primários**. Todos estavam como `mode: subagent`, o que os tornava inalcançáveis diretamente e deixava apenas `build` e `plan` na interface.

## Decisão

1. **Lane é a unidade de paralelismo.** Uma lane = `git worktree` + branch + porta de dev + banco Postgres + `.env` próprios. O checkout canônico permanece o ambiente principal e a `main` não é tocada por agente nenhum.
2. **Um diretório por lane**, fora do repositório (`../aprova-foco-worktrees/<slug>`), configurado em `worktree.directory`. Assim o `git status` do checkout principal não vê as lanes e não há entrada nova no `.gitignore`.
3. **Papéis utilizáveis como primários e como subagentes** (`mode: all`), para que o seletor da TUI ofereça `arquiteto`, `design`, `developer`, `testing`, `security`, `review` e `versionamento` sem perder a delegação por subagente.
4. **Automação determinística do bootstrap** em `scripts/lane.sh` (`new`, `list`, `env`, `dev`, `open`, `run`, `sync`, `rm`): cria o worktree e a branch, copia o `.env` reescrevendo `PORT` e `DATABASE_URL`, cria o banco da lane e aplica as migrações; a falha de banco degrada com aviso em vez de abortar a lane.
5. **Despacho paralelo sem interatividade** com `scripts/lane.sh run <slug> --agent <papel> "<instrução>"`, que executa `opencode run --auto` dentro do worktree. `--auto` só aprova o que não está negado; `deny` continua vencendo.
6. **Segurança por negação, não por confiança.** Todos os papéis negam `git push` (inclusive `git -C <dir> push`), `git merge` (inclusive `git -C <dir> merge`), `git reset --hard`, `git clean`, `git worktree remove`, `scripts/lane.sh rm` (inclusive via `bash scripts/lane.sh rm`), `dropdb` e `rm -rf`; os seis papéis que não são `versionamento` também negam `git tag`. Como esses papéis são despachados com `--auto`, `ask` seria auto-aprovado — por isso merge neles é `deny`. `build` é a sessão **interativa**, onde `ask` ainda é uma confirmação humana real: mantém o mesmo bloco destrutivo e pede confirmação para `git merge`. `scripts/lane.sh run` recusa `--agent build`, então o caminho automático nunca alcança o `ask`. Push, merge e remoção forçada de lane são atos do operador; a tag fica restrita ao papel `versionamento` e só é publicada quando o operador autoriza o push.

   A denylist é textual: cobre o comando no início e depois de `&&`/`;`, que é como agentes encadeiam shell. Ela **não é um sandbox** — composições exóticas (`xargs`, `sh -c`, subshell) escapam, e comandos que apenas *mencionam* os termos (como `rg 'dropdb' docs`) também são bloqueados. Para reduzir o alcance desses escapes, `lane.sh run` remove do processo filho o agente SSH e os helpers de credencial (`SSH_AUTH_SOCK`, `GIT_ASKPASS`, `SSH_ASKPASS`, `credential.helper`) e desliga o prompt interativo (`GIT_TERMINAL_PROMPT=0`). Isso é defesa em profundidade, não uma garantia criptográfica: o agente continua rodando como o usuário do operador e a lane continua descartável.
7. **Governança de arquivos globais.** `docs/adr/README.md`, `drizzle/meta/_journal.json`, `package.json` e `00-contexto-projeto.md` têm um único dono por vez; migração é serializada. As regras operacionais ficam no runbook, não na memória de cada agente.

## Alternativas consideradas

- **Vários subagentes no mesmo diretório.** É o modelo atual e o que causa colisão de arquivos, servidor e banco. Serve para papéis read-only (`explore`, `review`, `security`, `testing`), não para implementação concorrente.
- **Clones separados do repositório.** Isolam mais, mas perdem o repositório de objetos compartilhado, exigem `fetch` entre clones e não são descobertos como worktrees pelo OpenCode.
- **`opencode run --worktree=<nome>` como único caminho.** Cria a lane, mas sem bootstrap: sem `.env`, sem porta, sem banco e sem `node_modules`. Ficou como atalho manual; o caminho canônico é o script.
- **Strategy de worktree via plugin.** Mais poder (bootstrap automático em qualquer criação pela TUI), porém adiciona dependência de `@opencode/plugin` e um artefato de build para um ganho que o script entrega hoje. Reavaliar se a criação pela TUI passar a ser o fluxo dominante.

## Consequências

- Cada lane consome um `node_modules` próprio; o cache do npm é compartilhado, então a instalação é rápida e o custo é disco.
- O banco local deixa de ser um só: `aprovafoco_<slug>`. Migrações de lanes diferentes não se contaminam, e o custo é criar/derrubar bancos locais.
- `scripts/dev-server.sh` continua matando apenas a porta que recebe; `scripts/lane.sh dev` passa `PORT` da lane explicitamente, então uma lane não derruba a outra.
- Revisão continua independente por construção: o parecer é emitido em sessão separada, com o papel `review`, read-only, e o gate compara `revisor` e `autor`.
- A criação pela TUI (Ctrl+N) não roda bootstrap. Quem criar por lá precisa de `lane.sh new` (ou replicar `.env` e banco) antes de confiar no ambiente.

## Estado de implementação

- `scripts/lane.sh` — implementado nesta entrega: `new`, `list`, `env`, `dev`, `open`, `run`, `sync`, `rm`; valida o slug em todos os subcomandos e confina o caminho a `LANES_DIR`, recusa lane suja ou não mesclada e só remove banco com `--drop-db`.
- `.opencode/agents/*.md` — `mode: all` e bloco de negação de comandos destrutivos em todos os sete papéis.
- `opencode.jsonc` — `worktree.directory`, negações e `git merge` como confirmação para `build`.
- `docs/runbooks/paralelismo-lanes.md` — regras de convivência, donos de arquivos globais e fluxo de merge.
- `.opencode/commands/nova-entrega.md` — comando que encadeia arquiteto, criação da lane e despacho do developer.
- `tests/tooling/agents-config.test.ts` — guarda determinística dos adaptadores, do `opencode.jsonc` e do script.
