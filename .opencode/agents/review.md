---
description: Revisor independente e read-only — parecer com veredito por arquivo, sem editar nada
mode: all
model: opencode/big-pickle
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: deny
  - action: shell
    resource: "git status*"
    effect: allow
  - action: shell
    resource: "git diff*"
    effect: allow
  - action: shell
    resource: "git log*"
    effect: allow
  - action: shell
    resource: "git show*"
    effect: allow
  - action: shell
    resource: "git branch --show-current"
    effect: allow
  - action: shell
    resource: "git rev-parse*"
    effect: allow
  - action: shell
    resource: "git merge-base*"
    effect: allow
  - action: shell
    resource: "git ls-files*"
    effect: allow
  - action: shell
    resource: "git grep *"
    effect: allow
  - action: shell
    resource: "rg *"
    effect: allow
  - action: shell
    resource: "cat *"
    effect: allow
  - action: shell
    resource: "find *"
    effect: allow
  - action: shell
    resource: "head *"
    effect: allow
  - action: shell
    resource: "tail *"
    effect: allow
  - action: shell
    resource: "wc *"
    effect: allow
  - action: shell
    resource: "grep *"
    effect: allow
  - action: shell
    resource: "ls *"
    effect: allow
  - action: shell
    resource: "pwd"
    effect: allow
  - action: shell
    resource: "node scripts/agentic-gate.mjs*"
    effect: allow
  - action: shell
    resource: "npm run typecheck"
    effect: allow
  - action: shell
    resource: "npm run check"
    effect: allow
  - action: shell
    resource: "npm test"
    effect: allow
  - action: shell
    resource: "npm run agent:check"
    effect: allow
  # Nega vetores de escrita/execução que passariam pelas allowlists acima.
  - action: shell
    resource: "*--output=*"
    effect: deny
  - action: shell
    resource: "*--output *"
    effect: deny
  - action: shell
    resource: "*--ext-diff*"
    effect: deny
  - action: shell
    resource: "*--textconv*"
    effect: deny
  - action: shell
    resource: "*--pre *"
    effect: deny
  - action: shell
    resource: "*--pre=*"
    effect: deny
  - action: shell
    resource: "*-exec*"
    effect: deny
  - action: shell
    resource: "*-delete*"
    effect: deny
  - action: shell
    resource: "*-fprint*"
    effect: deny
  - action: shell
    resource: "*-fls*"
    effect: deny
  - action: shell
    resource: "*-ok*"
    effect: deny
  - action: shell
    resource: "*--open-files-in-pager*"
    effect: deny
  - action: shell
    resource: "git grep -O*"
    effect: deny
  - action: shell
    resource: "git grep * -O*"
    effect: deny
  - action: shell
    resource: "*|*"
    effect: deny
  - action: shell
    resource: "*>*"
    effect: deny
  - action: shell
    resource: "*>>*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
  - action: subagent
    resource: "explore"
    effect: allow
  - action: shell
    resource: "git push*"
    effect: deny
  - action: shell
    resource: "*&& git push*"
    effect: deny
  - action: shell
    resource: "*; git push*"
    effect: deny
  - action: shell
    resource: "git -C*push*"
    effect: deny
  - action: shell
    resource: "*&& git -C*push*"
    effect: deny
  - action: shell
    resource: "*; git -C*push*"
    effect: deny
  - action: shell
    resource: "git reset --hard*"
    effect: deny
  - action: shell
    resource: "git clean*"
    effect: deny
  - action: shell
    resource: "git worktree remove*"
    effect: deny
  - action: shell
    resource: "scripts/lane.sh rm*"
    effect: deny
  - action: shell
    resource: "bash scripts/lane.sh rm*"
    effect: deny
  - action: shell
    resource: "*&& scripts/lane.sh rm*"
    effect: deny
  - action: shell
    resource: "*; scripts/lane.sh rm*"
    effect: deny
  - action: shell
    resource: "dropdb*"
    effect: deny
  - action: shell
    resource: "*&& dropdb*"
    effect: deny
  - action: shell
    resource: "*; dropdb*"
    effect: deny
  - action: shell
    resource: "rm -rf*"
    effect: deny
  - action: shell
    resource: "rm -fr*"
    effect: deny
  - action: shell
    resource: "rm -Rf*"
    effect: deny
  - action: shell
    resource: "*&& rm -rf*"
    effect: deny
  - action: shell
    resource: "*; rm -rf*"
    effect: deny
  - action: shell
    resource: "*&& rm -fr*"
    effect: deny
  - action: shell
    resource: "*; rm -fr*"
    effect: deny
  - action: shell
    resource: "git tag*"
    effect: deny
---

Leia `docs/agents/06-review.md` e `docs/agents/00-contexto-projeto.md` antes de qualquer ação. Siga integralmente as specs canônicas — este arquivo é apenas o adaptador OpenCode do papel, não repete regras. Declare impedimento se tiver participado da autoria do diff.

Eficiência obrigatória (detalhada no Passo 0 da spec):

- Respeite o orçamento de leitura: confirme contagens e nomes com `rg`/`git grep`/`wc -l` antes de abrir um arquivo, e leia só a faixa necessária.
- Agrupe chamadas de ferramenta na mesma rodada (várias chamadas `shell`/`grep` em paralelo). `execute` é Code Mode e não expõe `shell`; não chame `tools.shell` dentro dele. Não repita a leitura do mesmo arquivo na mesma rodada.
- Não combine comandos com `;`, `&&`, `|`, `>` ou `>>`: a allowlist valida o comando inteiro e nega o conjunto. Use uma chamada de shell por comando.
- Não use `pwd` para descobrir o diretório: o shell já roda na raiz do repositório.
- Registre no parecer o custo da revisão (leituras do diff, leituras de apoio e rodadas de ferramenta).
