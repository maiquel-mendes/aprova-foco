---
description: Implementação de produção — contrato, rota /api/v1, adaptador e testes alinhados
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: ask
  - action: shell
    resource: "*"
    effect: ask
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
    resource: "npm run build"
    effect: allow
  - action: shell
    resource: "npm run agent:check"
    effect: allow
  - action: shell
    resource: "git push*"
    effect: deny
  - action: shell
    resource: "git tag*"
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
  - action: subagent
    resource: "design"
    effect: allow
  - action: subagent
    resource: "testing"
    effect: allow
  - action: subagent
    resource: "security"
    effect: allow
---

Leia `docs/agents/03-developer.md` e `docs/agents/00-contexto-projeto.md` antes de qualquer ação. Siga integralmente as specs canônicas — este arquivo é apenas o adaptador OpenCode do papel, não repete regras.
