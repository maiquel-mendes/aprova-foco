---
agente: developer
branch: fix/scraper-ai-resilience
base: f111bde
arquivos_alterados:
  - docs/adr/0022-resiliencia-coleta-oficial-ia.md
  - docs/adr/README.md
  - docs/agents/00-contexto-projeto.md
  - docs/agents/05-security.md
  - src/components/PdfAndScraperView.tsx
  - src/server/ai/provider-config.ts
  - src/server/ai/router.ts
  - src/server/rate-limit.ts
  - src/server/scraper.ts
  - tests/server/ai-providers.test.ts
  - tests/server/rate-limit.test.ts
  - tests/server/scraper.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm test
  - npm run check
  - node scripts/agentic-gate.mjs invariants
backend_afetado: express, drizzle, ia
delegado_para_revisao: review
---

# Manifesto — fix/scraper-ai-resilience

## Objetivo

Deter a amplificação de chamadas de IA que transformou uma indisponibilidade parcial de provedores em um storm de erros durante a coleta de URLs oficiais (`POST /api/scraper/run`). A correção é de **robustez operacional**: não altera fidelidade, proveniência, curadoria nem publicação de questões.

## Evidência do incidente

`.dev-logs/errors.ndjson` registrou 217 erros de `ai/router`; 154 em 2026-12-02 entre 10:24 e 10:48, com 126 `aborted`, 37 `fetch failed`, 30 `503`, 16 `429`. Os provedores mais afetados foram `million-seek` (70), `gemini` (53), `ominiroute` (49) e `nvidia-nim` (39).

## Causa raiz

1. `scrapeOfficialPortalQuestions` envolvia `generateWithFallback` em `withRetry(3)`: cada lote repetia a varredura completa de até 6 provedores.
2. Em caso de falha, um segundo lote reduzido repetia a mesma varredura.
3. A quarentena do roteador era anulada quando todos os provedores estavam doentes — o caminho voltava a usar a lista completa.
4. Erros permanentes de configuração/schema também entravam em quarentena, mascarando a causa real.
5. A coleta dividia a cota `ai-heavy` com PDF e chat, sem limite próprio de execuções.

## Mudanças

- `src/server/ai/router.ts`: circuit breaker com quarentena apenas para erro transitório (`isRetryableAiError`), liberação imediata após sucesso, half-open de **uma** sonda após `PROVIDER_HALF_OPEN_AFTER_MS` e falha rápida quando todos estão em quarentena. `AiGenerationResult.attemptLog` e `AiRouterError.attemptLog` auditam `ok`/`failed`/`skipped_unhealthy` sem chave. `resetProviderHealthForTests` isola os testes.
- `src/server/ai/provider-config.ts`: nova constante `PROVIDER_HALF_OPEN_AFTER_MS` (20 s) ao lado de `PROVIDER_UNHEALTHY_FOR_MS` (3 min), com comentário atualizado.
- `src/server/scraper.ts`: um único `generateWithFallback` por lote, sem `withRetry` e sem lote adaptativo; `metrics.retries` passa a contar tentativas adicionais de provedor e o novo `metrics.circuitBreaks` conta falhas rápidas por quarentena; `metrics.partialReason` (`quarantine`/`configuration`/`transient`) e a classificação `retryable` no `attemptLog` distinguem indisponibilidade, erro permanente e falha transitória sem expor mensagem crua; summary honesto.
- `src/server/rate-limit.ts`: regra `scraper-run` (4 execuções/min por sessão, 12 por IP) antes de `ai-heavy`, que fica restrita a PDF e tutor.
- `src/components/PdfAndScraperView.tsx`: status de coleta única e múltipla reporta fontes parciais/falhas em vez de sucesso genérico, com `circuitBreaks` no log.
- `tests/server/scraper.test.ts`, `tests/server/ai-providers.test.ts`, `tests/server/rate-limit.test.ts`: cobrem ausência de retry, quarentena, half-open, liberação por sucesso e cota da coleta.
- `docs/adr/0022-resiliencia-coleta-oficial-ia.md` + `docs/adr/README.md`: decisão registrada (relacionada à ADR-0004).
- `docs/agents/00-contexto-projeto.md`, `docs/agents/05-security.md`: documentação alinhada ao novo comportamento e à cota `scraper-run`.

## Fora de escopo (dívida registrada)

- Fidelidade/proveniência das questões coletadas (`src/server/gemini.ts`, `src/server/repositories/postgres.ts`) não foi alterada.
- `src/server/gemini.ts:467` ainda envolve a extração de PDF em `withRetry`; a amplificação ali é o próximo alvo de uma entrega própria.
- O rate limit e a quarentena são por processo; múltiplas réplicas mantêm janelas independentes (limitação já conhecida).

## Riscos e pontos de atenção para o revisor

- Confirme que o roteador **não** tenta providers em quarentena fora da sonda half-open e que `markProviderHealthy` só é chamado após `callProvider` retornar texto.
- Confirme que `isRetryableAiError` classifica timeout/429/503/fetch failed como transitório e que erro de configuração/schema não entra em quarentena.
- Confirme que `metrics.retries` não infla em sucesso no primeiro provider (`attempts - 1` = 0) e que `circuitBreaks` só incrementa quando a falha é 100% por `skipped_unhealthy`.
- Confirme que a regra `scraper-run` casa exatamente `POST /api/scraper/run` (sem capturar `GET /scraper/history` nem `/api/v1/scraper/*`) e que `ai-heavy` deixou de cobrir a coleta.
- Confirme que as mensagens de UI em pt-BR não prometem publicação automática: itens do scraper entram em `in_review`.

## Verificações realizadas

- `npm run typecheck`: verde (strict).
- `npm test`: 47 arquivos, 311 testes aprovados.
- `npm run check`: exit 0 (apenas infos preexistentes de `useLiteralKeys`, sem fixes aplicados).
- `node scripts/agentic-gate.mjs invariants`: verde.
- Nenhum commit, push, merge ou tag foi realizado.

## Intenção de merge

Merge `--no-ff` na `main` somente após parecer `APROVADO` de instância independente cobrindo 100% do diff e gates verdes.
