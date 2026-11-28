---
agente: developer
session_id: "ses_ddbd65e7effeAZE2tr9WyOEydS"
branch: chore/deliveries-folder
base: main
arquivos_alterados:
  - .gitignore
  - AGENTS.md
  - CLAUDE.md
  - README.md
  - docs/adr/0014-artefatos-entrega-por-branch.md
  - docs/adr/README.md
  - docs/agents/00-contexto-projeto.md
  - docs/agents/06-review.md
  - docs/agents/07-versionamento.md
  - docs/agents/README.md
  - docs/deliveries/README.md
  - scripts/agentic-gate.mjs
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - CI simulado de pull_request: GITHUB_HEAD_REF=chore/deliveries-folder node scripts/agentic-gate.mjs all
  - CI simulado de push em main em cópia: GITHUB_EVENT_NAME=push GITHUB_REF_NAME=main node scripts/agentic-gate.mjs all
  - 14 renames R100 em git diff main..HEAD
  - comparação byte a byte dos 14 artefatos com 7fbaf04
  - git diff --check
backend_afetado: nenhum
delegado_para_revisao: qa
---

# Manifesto — chore/deliveries-folder

## Objetivo

Organizar a raiz do repositório, movendo os 14 artefatos históricos de entrega para `docs/deliveries/<slug>/`, com `slug` igual ao nome da branch com `/` substituído por `-`. O gate passa a resolver manifesto e parecer pelo diretório da entrega, e as specs passam a descrever esse caminho canônico. A garantia de auditoria (declarado == diff, parecer `APROVADO`, revisor diferente do autor, artefatos fora do inventário) permanece intacta.

## Mudanças

- 14 `git mv` puros de `MANIFESTO_*`/`REVIEW_*` da raiz para `docs/deliveries/<slug>/MANIFESTO.md` e `docs/deliveries/<slug>/REVIEW.md`, sem editar uma linha do conteúdo histórico.
- `scripts/agentic-gate.mjs`: `manifestoPath()` e `reviewPath()` derivados do slug; `isArtifact` casando exatamente `docs/deliveries/<slug>/(MANIFESTO|REVIEW).md`; invariante novo que rejeita manifesto ou parecer de entrega na raiz.
- `docs/deliveries/README.md`: convenção do diretório, slug, imutabilidade e exceção histórica das duas entregas sem parecer.
- ADR-0014 criada em `docs/adr/` e indexada em `docs/adr/README.md`.
- `AGENTS.md`, `CLAUDE.md`, `README.md` e `docs/agents/*`: caminhos canônicos atualizados, faixa de ADRs estendida a 0014 e checklist de PR com manifesto/parecer no diretório da entrega.
- `.gitignore`: `/plans/` para os planos locais do Arquiteto não entrarem no inventário do gate.

## Escopo e limites

- Nenhum conteúdo histórico foi editado; os 14 arquivos movidos são byte a byte iguais aos de `7fbaf04`.
- Nenhum parecer retroativo foi inventado para as entregas antigas que só têm manifesto.
- `.github/workflows/ci.yml`, hooks, `resolveBase()`, `isPushToMain()` e a política de merge não foram alterados; o CI continua derivando a branch de `GITHUB_HEAD_REF`/`GITHUB_REF_NAME`.
- `main` não foi enviada ao GitHub e não recebeu merge desta branch.

## Verificação

- `npm run typecheck`, `npm run check` e `npm test`: exit 0 (25 arquivos, 186 testes).
- `git diff --check` e `git diff --cached --check`: sem problemas de whitespace.
- `git diff --name-status -M main..HEAD`: 14 entradas `R100`.
- `git ls-files` não contém `MANIFESTO_*` nem `REVIEW_*` na raiz.
- Mensagem de artefato ausente cita `docs/deliveries/<slug>/MANIFESTO.md`.
- Modos `branch` e `invariants` do gate: OK. Modo `manifesto` com `chore/deliveries-folder`: OK após este manifesto.
- CI simulado de PR (`pull_request` com `GITHUB_HEAD_REF=chore/deliveries-folder`): executado; fica verde quando o QA gravar o parecer, porque o modo `all` exige `REVIEW.md`.
- CI simulado de push em `main` em cópia isolada: OK; exige merge commit e dispensa manifesto/parecer.
- Invariante da raiz testado em cópia: arquivo legado criado na raiz é rejeitado com mensagem explicando `docs/deliveries/`.

## Divergência em relação ao plano

- O rascunho da ADR em `plans/` repetia literalmente os nomes legados `MANIFESTO_<branch>.md`/`REVIEW_<branch>.md`, o que conflitava com a verificação "nenhuma referência antiga fora de `docs/deliveries/`". A ADR copiada para `docs/adr/` descreve o layout antigo sem repetir esses nomes; a decisão, as alternativas e as consequências permanecem as mesmas.
- O modo `all` de `npm run agent:check` fica pendente até o QA gravar `docs/deliveries/chore-deliveries-folder/REVIEW.md`. O autor não emitiu parecer, conforme a regra de não auto-revisão.

## Riscos e pontos de atenção para o revisor

- Confirme que os 14 movimentos são `R100` e que nenhum conteúdo histórico mudou.
- Confirme que o `isArtifact` novo não deixa escapar artefato fora do caminho canônico e que o invariante da raiz fecha o caminho antigo.
- Confirme que `changedFiles()`, `checkManifesto()` e `checkReview()` continuam comparando declarado == diff, `APROVADO` e revisor != autor.
- Confirme que o CI não precisa de alteração e que o push em `main` continua dispensando artefatos.
