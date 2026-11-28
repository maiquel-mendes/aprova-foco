---
agente: developer
session_id: "ses_ddd5c6a27ffeEr8KOJ63x7P1jZ"
branch: ci/update-actions-to-v7
base: 0984864
arquivos_alterados:
  - .github/workflows/ci.yml
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - node scripts/agentic-gate.mjs invariants
  - python3 (parse YAML do workflow e conferência de steps/parâmetros)
  - git diff --check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — ci/update-actions-to-v7

## Objetivo

Eliminar o aviso do GitHub Actions de que `actions/checkout@v4` e `actions/setup-node@v4` miram Node.js 20 (deprecated nos runners e forçados para Node 24), atualizando as duas actions para a linha v7, que roda nativamente em Node 24.

## Mudanças

- `.github/workflows/ci.yml`: `actions/checkout@v4` → `actions/checkout@v7` e `actions/setup-node@v4` → `actions/setup-node@v7`. Nenhum parâmetro alterado: `fetch-depth: 0` (necessário ao gate de manifesto), `node-version: '22'` e `cache: npm` permanecem idênticos.

## Compatibilidade verificada

- `actions/checkout@v7.0.1`: a nova proteção `allow-unsafe-pr-checkout` afeta somente `pull_request_target`/`workflow_run`; este workflow usa `pull_request` comum, portanto não há impacto. `fetch-depth: 0` continua suportado.
- `actions/setup-node@v7.1.0`: mudança de runtime interno para ESM/Node 24 sem alteração de inputs/outputs; a remoção do fallback `NODE_AUTH_TOKEN` só afeta quem usa `registry-url` (não é o caso). `node-version` e `cache: npm` continuam suportados.
- Não há outras actions referenciadas em `.github/workflows/`.

## Base declarada

`base: 0984864` — ponta da `main` após o merge do Codespace (push publicado e CI verde).

## Verificação

- Workflow parseado como YAML; `steps` de `uses` conferidos como `['actions/checkout@v7', 'actions/setup-node@v7']`; parâmetros preservados.
- `npm run typecheck`, `npm run check`, `npm test` (**186/186**), invariantes e `git diff --check`: OK.
- Diff mínimo de 2 linhas; nenhuma linha de `src/**` alterada; nenhum segredo envolvido.

## Riscos e pontos de atenção para o revisor

- Confirme que a atualização para `@v7` não altera o comportamento do gate no CI (checkout com histórico completo e setup do Node 22 com cache npm).
- Confirme que o workflow continua com os mesmos triggers (`push`/`pull_request` em `main`) e a mesma sequência de etapas.
- O único efeito esperado é o desaparecimento do aviso de Node 20 deprecated no próximo run.
