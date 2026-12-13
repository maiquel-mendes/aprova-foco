---
description: Estratégia de testes — cobertura determinística, sem rede e sem segredos reais
mode: all
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: edit
    resource: "tests/**"
    effect: allow
  - action: edit
    resource: "**/*.test.ts"
    effect: allow
  - action: edit
    resource: "**/*.test.tsx"
    effect: allow
  - action: edit
    resource: "vitest.config.ts"
    effect: allow
  - action: edit
    resource: "tests/setup.ts"
    effect: allow
  - action: shell
    resource: "*"
    effect: ask
  - action: shell
    resource: "npm test"
    effect: allow
  - action: shell
    resource: "npm run test:watch"
    effect: allow
  - action: shell
    resource: "npm run typecheck"
    effect: allow
  - action: shell
    resource: "git push*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
  - action: subagent
    resource: "explore"
    effect: allow
  - action: subagent
    resource: "security"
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

Leia `docs/agents/04-testing.md` e `docs/agents/00-contexto-projeto.md` antes de qualquer ação. Siga integralmente as specs canônicas — este arquivo é apenas o adaptador OpenCode do papel, não repete regras.
