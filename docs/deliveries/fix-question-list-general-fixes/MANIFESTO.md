---
agente: developer
branch: fix/question-list-general-fixes
base: dd65c88
arquivos_alterados:
  - src/server/ai/provider-config.ts
  - src/server/ai/router.ts
  - tests/server/ai-providers.test.ts
  - tests/server/scraper.test.ts
  - src/components/QuestionBankView.tsx
  - src/components/SideNav.tsx
  - src/App.tsx
  - src/components/AppHeader.tsx
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
backend_afetado: sim
delegado_para_revisao: review
---

# Manifesto — fix/question-list-general-fixes

## Objetivo

Corrigir falha na coleta de questões nas fontes oficiais (scraper): todas as chamadas de IA eram rejeitadas com "todos os provedores de IA falharam" porque o Gemini (único provedor com chave configurada) retornava 503 de sobrecarga e entrava em quarentena por 3 minutos, após o que o roteador fazia fast-fail sem tentar nenhum provedor.

## Mudanças

### `src/server/ai/provider-config.ts`

- `PROVIDER_UNHEALTHY_FOR_MS` reduzido de `3 * 60 * 1000` (3 minutos) para `60 * 1000` (1 minuto). Um erro transitório (503 de alta demanda) não deve bloquear o provedor por 3 minutos; 1 minuto é suficiente para o serviço se recuperar e evita que o scraper volte 0 questões em chamadas consecutivas.

### `src/server/ai/router.ts`

- Quando todos os provedores estão em quarentena, o roteador agora tenta ao menos uma sonda de recuperação (o primeiro provedor elegível mesmo em quarentena) em vez de fazer fast-fail sem chamar ninguém. Isso evita que a coleta fique travada por inteiro enquanto o único provedor com chave (Gemini) estiver indisponível por sobrecarga temporária.

## Por que essa escolha

- O ADR-0022 mantém o circuit breaker: falhas transitórias quarentena o provedor, erro permanente não, sucesso limpa a quarentena, e com todos doentes há no máximo uma sonda por requisição. Ajustamos (a) a duração da quarentena e (b) a sonda de recuperação quando todos estão em quarentena, para evitar fast-fail prolongado em incidentes transitórios de curta duração.
- Não houve alteração na lógica de half-open quando há provedores saudáveis: eles continuam sendo tentados normalmente.

## Limitações declaradas

- Se o único provedor com chave continuar retornando erro transitório, a coleta ainda será parcial após o provedor sair da quarentena de 1 minuto; o admin deve adicionar mais provedores ou revisar a chave/Gemini.
- A quarentena é em memória e se perde em reinício do servidor.
