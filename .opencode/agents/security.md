---
description: Ameaças, superfície de ataque e remediação priorizada sem expor credenciais
mode: all
permissions:
  - action: edit
    resource: "*"
    effect: ask
  - action: read
    resource: ".env*"
    effect: deny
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
    resource: "rg *"
    effect: allow
  - action: shell
    resource: "npm test"
    effect: allow
  - action: shell
    resource: "cat .env*"
    effect: deny
  - action: shell
    resource: "git push*"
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
  - action: shell
    resource: "git merge*"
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

Leia `docs/agents/05-security.md` e `docs/agents/00-contexto-projeto.md` antes de qualquer ação. Siga integralmente as specs canônicas — este arquivo é apenas o adaptador OpenCode do papel, não repete regras.
