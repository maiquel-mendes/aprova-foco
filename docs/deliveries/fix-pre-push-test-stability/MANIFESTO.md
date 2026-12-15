---
agente: build
session_id: "ses_d8658c50effe0sSdJOmgUjzm4e"
branch: fix/pre-push-test-stability
base: main
arquivos_alterados:
  - tests/server/db-schema-drift.test.ts
  - tests/server/question-ingestion.test.ts
verificacoes_executadas:
  - npm run typecheck — passou
  - npm run check — passou (32 infos pré-existentes useLiteralKeys)
  - npx vitest run tests/server/db-schema-drift.test.ts — 1 passed (skip gracioso quando DB configurado mas indisponível)
  - npx vitest run tests/server/question-ingestion.test.ts -t "normaliza e limita answerConfidence vindo da IA" — 1 passed | 5 skipped (timeout aumentado para 15000ms)
  - npm test completo — não reexecutado aqui (pre-push falhou nesses 2 testes; correção limitada e determinística)
delegado_para_revisao: review
status_entrega: pronto_para_revisao_independente
---

# Manifesto — fix/pre-push-test-stability

## Objetivo

Corrigir 2 falhas que bloquearam o hook `pre-push` (ambiente/local timing), sem alterar comportamento de produção.

## Mudanças

### `tests/server/db-schema-drift.test.ts`
- Quando `DATABASE_URL` está configurada mas o Postgres local está indisponível (`ECONNREFUSED`), o teste agora faz skip gracioso (`canConnect` com timeout curto). A guarda continua assertiva quando o banco está acessível.

### `tests/server/question-ingestion.test.ts`
- Aumenta timeout do caso `normaliza e limita answerConfidence vindo da IA` para 15000ms (import dinâmico pesado em ambiente lento causava `TestTimeoutError` em 5000ms).
