# 0022 — Resiliência da coleta oficial com circuit breaker de provedores de IA

- **Status:** Aceito
- **Data:** 2026-12-02
- **Relacionados:** [0004](./0004-provedores-ia-e-fallback.md) (fallback sem retry interno), [0005](./0005-chaves-provedores-criptografadas.md), [0007](./0007-logs-dev-tempo-real.md), [0015](./0015-gestao-provedores-ia.md), [`../agents/00-contexto-projeto.md`](../agents/00-contexto-projeto.md), [`../agents/05-security.md`](../agents/05-security.md)

---

## Contexto

A coleta de URLs oficiais (`POST /api/scraper/run`) disparou centenas de erros do roteador de IA em poucos minutos: `aborted`, `fetch failed`, `503` por alta demanda e `429` por cota. O comportamento observado amplificava a falha em quatro camadas:

1. `scrapeOfficialPortalQuestions` envolvia `generateWithFallback` em `withRetry(3)`, repetindo a varredura completa de até 6 provedores por lote.
2. Após a falha do lote, um segundo lote reduzido repetia a mesma varredura.
3. Várias fontes rodavam em paralelo e a rota de coleta dividia a cota `ai-heavy` com PDF e chat.
4. A quarentena do roteador era anulada quando **todos** os provedores estavam doentes: o código voltava a usar a lista completa, e uma falha de configuração também colocava o provedor em quarentena.

O resultado era um "storm" de chamadas justamente quando os provedores estavam sobrecarregados.

## Decisão

1. **Um fallback por lote.** O scraper chama `generateWithFallback` uma única vez por lote, sem `withRetry` e sem lote adaptativo. A falha transitória vira `metrics.partial`, nunca uma nova varredura. Isto reafirma a ADR-0004: fallback por tentativa, sem retry interno no mesmo provedor.
2. **Circuit breaker no roteador.** Provedores com falha **transitória** entram em quarentena por `PROVIDER_UNHEALTHY_FOR_MS`. Provedores com erro permanente (configuração, schema, chave ausente) não são quarentenados. Um provedor que volta a responder sai da quarentena imediatamente.
3. **Half-open limitado.** Se todos os provedores elegíveis estiverem em quarentena, o roteador tenta no máximo **um** provedor após `PROVIDER_HALF_OPEN_AFTER_MS`, para detectar recuperação sem reiniciar o storm. Se nenhum estiver pronto, a chamada falha rápido com erro explícito e auditável.
4. **Auditoria sem segredos.** `AiGenerationResult` expõe `attemptLog` (`ok`, `failed`, `skipped_unhealthy`, latência, erro redacionado e `retryable` na falha) e `AiRouterError` carrega o mesmo log. O scraper usa esse log para distinguir `retries` de `circuitBreaks`; nenhuma chave, ciphertext ou corpo de resposta do provedor entra no log estruturado. O scraper expõe `metrics.partialReason` (`quarantine`/`configuration`/`transient`): erro permanente não é rotulado como falha transitória. Cancelamento tem prioridade sobre o fast-fail (`AiRequestCancelledError`).
5. **Cota própria para a coleta.** `POST /api/scraper/run` ganha regra `scraper-run` (4 execuções/minuto por sessão, 12 por IP) antes da regra `ai-heavy`, que continua cobrindo PDF e chat.
6. **Status honesto na UI.** A mensagem de sucesso menciona fontes parciais e falhas; o log exibe o contador de interrupções por quarentena.

## Alternativas consideradas

- **Retry exponencial longo dentro do scraper:** descartado porque repete a varredura dos provedores e agrava a indisponibilidade (ADR-0004 já proibia retry interno no mesmo provedor).
- **Desativar quarentena quando todos falham:** descartado — era justamente o comportamento que amplificava o incidente.
- **Fila/redis de chamadas de IA:** descartado para o MVP; a cota por sessão e o circuit breaker em memória resolvem o caso de uma instância. Em múltiplas réplicas, cada processo mantém sua própria quarentena (limitação conhecida, como a do rate limit).

## Consequências

- Uma coleta parcial passa a ser reportada como tal; algumas fontes podem não atingir a quantidade solicitada durante incidentes.
- Após uma falha transitória, um provedor único fica em quarentena por até 1 minuto (`PROVIDER_UNHEALTHY_FOR_MS = 60 * 1000`); a sonda half-open ocorre antes disso (20 s). O valor foi reduzido de 3 minutos para 1 minuto na branch `fix/question-list-general-fixes`.
- `metrics.retries` muda de sentido: conta tentativas adicionais **de provedor dentro do fallback**, não varreduras completas. Consumidores devem usar `metrics.circuitBreaks` para identificar indisponibilidade e `metrics.partialReason` para a causa da coleta parcial.
- Alterações em `PROVIDER_UNHEALTHY_FOR_MS`, `PROVIDER_HALF_OPEN_AFTER_MS` e na cota `scraper-run` precisam de testes determinísticos; nenhuma dependência de rede real é necessária.

## Estado de implementação

Implementado na branch `fix/scraper-ai-resilience`: `src/server/ai/router.ts`, `src/server/scraper.ts`, `src/server/rate-limit.ts`, `src/components/PdfAndScraperView.tsx` e suítes `tests/server/ai-providers.test.ts`, `tests/server/scraper.test.ts`, `tests/server/rate-limit.test.ts`. A branch `fix/question-list-general-fixes` reduziu `PROVIDER_UNHEALTHY_FOR_MS` de 3 minutos para 1 minuto e adicionou sonda de recuperação quando todos os provedores estão em quarentena.
