---
agente: developer
session_id: "ses_ddd5c6a27ffeEr8KOJ63x7P1jZ"
branch: fix/agentic-gate-ci-detached-head
base: 0596288
arquivos_alterados:
  - .github/workflows/ci.yml
  - docs/agents/00-contexto-projeto.md
  - docs/agents/README.md
  - scripts/agentic-gate.mjs
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - node scripts/agentic-gate.mjs invariants
  - git diff --check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — fix/agentic-gate-ci-detached-head

## Objetivo

Corrigir o gate agentic para que o CI funcione nos dois eventos em que é executado. Após os merges na `main`, `npm run agent:check` falhava por exigir `MANIFESTO_main.md`/`REVIEW_main.md`; em pull requests, o checkout deixa `HEAD` destacado e o gate procuraria `MANIFESTO_HEAD.md`.

## Mudanças

- `scripts/agentic-gate.mjs`: `artifactBranch()` usa `GITHUB_HEAD_REF` (PR) e `GITHUB_REF_NAME` (push) para localizar manifesto/parecer, enquanto `checkBranch()` continua usando exclusivamente o branch local do git. A exempção de artefatos vale apenas em push na `main` (`isPushToMain()`), exige merge commit (`HEAD^2`) e falha fechado em PR — inclusive PR de fork com head `main`. Base inexistente interrompe a verificação antes do `git diff`.
- `.github/workflows/ci.yml`: checkout com `fetch-depth: 0` para que o `base` declarado no manifesto exista no histórico e a comparação do gate funcione.
- `docs/agents/README.md` e `docs/agents/00-contexto-projeto.md`: documentam a exempção restrita a push na `main`, o uso do branch local no guardião de commit e corrigem a afirmação de que `agent:check` roda todos os gates — o gate de branch continua no `pre-commit`.

## Base declarada

`base: 0596288` — merge da branch de testes na `main`, ponta do qual esta branch foi cortada.

## Verificação

- `npm run typecheck`, `npm run check`, `npm test` (**186/186**), `npm run build`, invariantes e `git diff --check`: todos OK.
- Simulação local: com `GITHUB_HEAD_REF` apontando para branch sem artefatos, o gate falha corretamente; com `GITHUB_REF_NAME=main` em `HEAD` que é merge commit, o gate passa sem manifesto/parecer.
- Nenhum favorecimento de auto-revisão: `checkReview` continua exigindo `revisor !== autor`, `resultado: APROVADO` e veredito por arquivo nas branches de trabalho.

## Correções após a primeira revisão

O primeiro parecer emitiu `PENDENTE` com um P0, um P1 e um P2, todos em `scripts/agentic-gate.mjs`, já corrigidos neste novo manifesto:

1. **P0 — bypass em PR de fork com head `main`:** a exempção agora exige `isPushToMain()`, que rejeita `GITHUB_EVENT_NAME=pull_request`/`pull_request_target` e qualquer `GITHUB_HEAD_REF`. PR com branch de origem `main` falha fechado por falta de artefatos.
2. **P1 — guardião de commit acoplado ao CI:** `checkBranch()` voltou a usar somente `localBranch()` (git). As variáveis de ambiente só definem o alvo dos artefatos (`artifactBranch()`).
3. **P2 — base inválido mascarado:** `resolveBase()` retorna `null` quando o ref não existe e `checkManifesto()` interrompe antes do `git diff`, preservando a mensagem de erro coletada.

Documentação atualizada com a regra por evento. Cenários simulados com sucesso: PR com head `main` falha; push na `main` passa; `gate branch` com `GITHUB_HEAD_REF=main` passa na branch local; manifesto e invariantes OK. A entrega volta para revisão **integral** em instância independente.

## Riscos e pontos de atenção para o revisor

- Confirme que a exempção na `main` não abre brecha para commit direto: ela exige merge commit, e o gate `branch` do `pre-commit` continua bloqueando commit na `main`.
- Confirme que a precedência `GITHUB_HEAD_REF` → `GITHUB_REF_NAME` → git local não altera o comportamento dos hooks locais (sem essas variáveis).
- Confirme que `fetch-depth: 0` é necessário e suficiente para o `base` do manifesto no CI.
- Nenhuma alteração em `src/**`, contratos, rotas ou schema.
