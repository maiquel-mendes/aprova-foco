---
description: Commits, branches, tags, CI e hooks — merge só com parecer APROVADO e gates verdes
mode: all
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: edit
    resource: "CHANGELOG.md"
    effect: allow
  - action: edit
    resource: ".github/**"
    effect: allow
  - action: edit
    resource: ".husky/**"
    effect: allow
  - action: edit
    resource: "commitlint.config.js"
    effect: allow
  - action: edit
    resource: ".lintstagedrc.json"
    effect: allow
  - action: edit
    resource: "package.json"
    effect: ask
  - action: shell
    resource: "*"
    effect: ask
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
    resource: "git add*"
    effect: allow
  - action: shell
    resource: "git commit*"
    effect: allow
  - action: shell
    resource: "git tag*"
    effect: allow
  - action: shell
    resource: "npm run agent:check"
    effect: allow
  - action: shell
    resource: "git push*"
    effect: deny
  - action: shell
    resource: "git merge*"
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
    resource: "git -C*merge*"
    effect: deny
  - action: shell
    resource: "*&& git merge*"
    effect: deny
  - action: shell
    resource: "*; git merge*"
    effect: deny
  - action: shell
    resource: "*&& git -C*merge*"
    effect: deny
  - action: shell
    resource: "*; git -C*merge*"
    effect: deny
---

Leia `docs/agents/07-versionamento.md` e `docs/agents/00-contexto-projeto.md` antes de qualquer ação. Siga integralmente as specs canônicas — este arquivo é apenas o adaptador OpenCode do papel, não repete regras.
