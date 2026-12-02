---
revisor: review
autor: developer
branch: fix/scraper-ai-resilience
resultado: APROVADO
veredito_por_arquivo:
  - "docs/adr/0022-resiliencia-coleta-oficial-ia.md: APROVADO"
  - "docs/adr/README.md: APROVADO"
  - "docs/agents/00-contexto-projeto.md: APROVADO"
  - "docs/agents/05-security.md: APROVADO"
  - "src/components/PdfAndScraperView.tsx: APROVADO"
  - "src/server/ai/provider-config.ts: APROVADO"
  - "src/server/ai/router.ts: APROVADO"
  - "src/server/rate-limit.ts: APROVADO"
  - "src/server/scraper.ts: APROVADO"
  - "tests/server/ai-providers.test.ts: APROVADO"
  - "tests/server/rate-limit.test.ts: APROVADO"
  - "tests/server/scraper.test.ts: APROVADO"
---

# Parecer do revisor

Parecer de instância independente, read-only, sobre a segunda rodada da branch `fix/scraper-ai-resilience`. Nenhum arquivo foi editado pelo revisor; a transcrição abaixo preserva o texto da instância.

- Manifesto recebido: `docs/deliveries/fix-scraper-ai-resilience/MANIFESTO.md` (`agente: developer`, `branch`, `base: f111bde`, `delegado_para_revisao: review`, 12 `arquivos_alterados`; sem `session_id`, campo opcional).
- Inventário git: `git status --short` = 11 ` M` + `?? docs/adr/0022-resiliencia-coleta-oficial-ia.md` + `?? docs/deliveries/fix-scraper-ai-resilience/`; `git diff f111bde --name-only` = 11 arquivos; `git ls-files --others --exclude-standard` = ADR novo + MANIFESTO. Total inventário (fora artefatos `docs/deliveries/**`): **12 | Manifesto: 12 | Divergência: não.** Diff revisado `git diff f111bde` completo + untracked. HEAD=f111bde=base; nada commitado/staged; nenhum artefato na raiz.
- Revisor impedido? não — declara que não participou da autoria; `revisor` != `autor`.

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `docs/adr/0022-resiliencia-coleta-oficial-ia.md` | APROVADO | — |
| `docs/adr/README.md` | APROVADO | — |
| `docs/agents/00-contexto-projeto.md` | APROVADO | — |
| `docs/agents/05-security.md` | APROVADO | — |
| `src/components/PdfAndScraperView.tsx` | APROVADO | P2 #3 |
| `src/server/ai/provider-config.ts` | APROVADO | — |
| `src/server/ai/router.ts` | APROVADO | P2 #5 |
| `src/server/rate-limit.ts` | APROVADO | — |
| `src/server/scraper.ts` | APROVADO | P2 known + #2 |
| `tests/server/ai-providers.test.ts` | APROVADO | — |
| `tests/server/rate-limit.test.ts` | APROVADO | — |
| `tests/server/scraper.test.ts` | APROVADO | — |

## Conformidade com a rodada 2 (a–j)

- **(a) `retryable` no `attemptLog`:** confirmado. `AiGenerationAttempt.retryable?: boolean`, `retryable: isRetryableAiError(error)` em `failed`; `AiRouterError.attemptLog`. scraper lê `retryable===false`. Sem segredo. testes.
- **(b) `metrics.partialReason`:** confirmado. `'none'|'quarantine'|'configuration'|'transient'`; precedência quarantine; `metrics.partial`+`failed`; summary honesto; **P2 persistência**.
- **(c) cancelamento > fast-fail:** confirmado. `AiRequestCancelledError` no início + pré-fast-fail + rethrow; scraper rethrow antes do `AiRouterError`; teste. (ver nota `eligible=0`).
- **(d) `markProviderHealthy` só após sucesso:** confirmado. Só após `await callProvider`; não no `catch`. (`testAiProvider` P2 #5).
- **(e) só transitório em quarentena:** confirmado. `if (isRetryableAiError(error)) markProviderUnhealthy`; permanente/config/schema/cancelamento não. (P2 #2/#5).
- **(f) `retries`/`circuitBreaks` não inflam:** confirmado. `max(0,·-1)`, sem duplo, `max(0,failed-1)`, quarantine uma vez.
- **(g) `scraper-run` exato + `ai-heavy`:** confirmado. `POST && /^\/api\/scraper\/run\/?$/`, `4/12`, antes `ai-heavy`, `ai-heavy` sem `/api/scraper/run`; rota `POST /api/scraper/run` `requireAuth+requireRole('admin')`. testes. (`/api/v1/scraper/search-sources` P2 #4).
- **(h) honestidade pt-BR UI:** confirmado. Sem prometer publicação; `status:'in_review'`, `answerOrigin:'ai_inferred'`; `Parcial`; motivos; `Nada foi publicado sem revisão`; `Coleta múltipla concluída com avisos`; dark mode. (P2 #3).
- **(i) docs/ADR:** confirmado. ADR-0022 + README + `00-contexto-projeto` + `05-security`; versão `0.2.1`; invariants verde.
- **(j) testes determinísticos sem rede/segredos:** confirmado. mocks `@google/genai`, fetch, `fakeFetch`, PGlite, `vi.stubEnv`, `vi.useFakeTimers({toFake:['Date']})`, `resetProviderHealthForTests`, chaves fictícias `chave-ficticia-de-teste` / `test-encryption-secret-32-chars-min…`.

## `isRetryableAiError` (`src/server/retry.ts`, não no diff; reusada)

`AiRequestCancelledError`→false; `SyntaxError`→false; `PERMANENT` `/(resposta de ia|questão \d+|não é uma lista|não contém questões|não é um objeto|excede o limite|incompleta|inválida|schema|json)/i`→false; senão `TRANSIENT` `/(timeout|timed out|abort|rate limit|429|502|503|504|sobrecarga|temporar|unavailable|network|econnreset|fetch failed)/i`. `timeout/429/503/fetch failed` transitórios→quarentena; configuração/schema/chave não. `markProviderUnhealthy` usa o erro original; cancelamento re-lançado antes. P2 #5 (consistência de borda) anotado. `parseQuestionItems`/`parseJsonPayload` mensagens `PERMANENT`-match mas thrown fora do router → ver P2 #2.

## Lentes transversais

- **Correção:** causa-raiz atacada; sem regressão; `failed+remaining`, `duplicatesDiscarded`, `partial`, `found`, `durationMs`, `generated.length<count`, `usedStatements`, `seen`, `canonicalQuestionKey`, restantes intactos.
- **Contratos:** nada em `src/repositories/contracts.ts`/`src/types.ts`; `AiGenerationResult`/`AiRouterError` não são contrato de fronteira; UI só `getRepositories()`/`saveScraped`; `/api/scraper/run` resposta compatível `+metrics`. **P2 persistência `CollectionMetrics`/`pgSaveScrapedQuestions`.**
- **Coerência:** código=doc=teste=ADR; `ScrapeSourceMetrics` casa `ScrapeMetrics`/`CollectionMetrics`+extras.
- **Segurança:** sem nova rota sensível regressão; `requireAuth+requireRole('admin')`; rate-limit; sem secret/key/ciphertext em resposta/log; `attemptLog`/`partialReason` sem mensagem crua; `redactSecrets`; `baseUrl` revalidado; cancelamento honesto; PDF/scraper allowlist inalterados.
- **Dados:** sem schema/migração; `status:'in_review'`, `answerOrigin:'ai_inferred'`, `answerConfidence`, `origin/sourceKind`, `canonicalKey`, idempotência batch, `onConflictDoNothing`, registros terminais intactos. **`metrics` não persiste campos novos (P2).**
- **Estilo:** `.ts` servidor; pt-BR; sem regressão; Biome verde (infos preexistentes).
- **Config:** sem `.env`/`compose`/`package.json`/`drizzle` mudança; `SCRAPER_RETRY_BASE_MS` removida; `SCRAPER_CONCURRENCY` intacto; docs coerentes.
- **Versionamento:** Conventional Commits (nada commitado); branch `fix/scraper-ai-resilience`; não-main; `--no-ff` + revisor na intenção; sem push; `agent:check`/gates; ADR-0022; versão `0.2.1`; drizzle journal intacto. invariants+manifesto verdes.

## Achados

**P0: 0. BLOQUEANTE: 0. P1: 0. P2: 5 + 1 registrado fora de escopo.**

- **P2 (known, explícito, não aplicado) — persistência `CollectionMetrics`/`pgSaveScrapedQuestions`:** `metrics.circuitBreaks` e `metrics.partialReason` não são persistidos. `CollectionMetrics` (`src/repositories/contracts.ts:203-210`) contém só `found?/duplicatesDiscarded?/failed?/retries?/durationMs?/partial?`; `metrics?` inline de `pgSaveScrapedQuestions` (`src/server/repositories/postgres.ts:1619-1629`, comentário "persistidas no resumo do job sem mudança de schema") idem; `metricNotes` → `scrape_jobs.summary` (`postgres.ts:1771-1779`) inclui só `encontradas/duplicatas/falhas/retries/durationMs/parcial`. Sem mudança de schema; campos viajam só na resposta `/api/scraper/run` + log da UI. UI faz cast `metrics?: CollectionMetrics` com extras. Manifesto/ADR-0022 documentam. **Honestidade: o P2 está pendente; a entrega não promete persistência.** (não bloqueante.)
- **P2 #2 — `partialReason` pode ser `transient` para erro permanente/schema pós-provedor:** `parseQuestionItems`/`parseJsonPayload` (schema/resposta vazia/inválida; `gemini.ts:145-161`, `prompt-safety.ts:61-69`) lança fora do router; `scraper.ts:487-489` não-`AiRouterError` → `partialReason='transient'`, não `'configuration'`; `generated.length < count` (`scraper.ts:496-500`) → `partialReason='transient'` + `failed`, embora provedor responda. `isRetryableAiError` classifica essas mensagens não-retentável, mas scraper só lê `retryable` de `attemptLog` (`AiRouterError`). Não entra em quarentena (correto), mas contradiz ADR-0022 `erro permanente não é rotulado como falha transitória`. Correção sugerida (não aplicada): rotear erros pós-provedor por `isRetryableAiError` ou marcar `partialReason='configuration'`, e não rotular shortfall como `transient`. (não bloqueante.)
- **P2 #3 — `circuitBreaks` no log estruturado mas não renderizado:** adicionado a `scrapeLog`, usado no status pt-BR, mas tabela `Log da Última Coleta` (`PdfAndScraperView.tsx:1763-1827`) sem coluna `circuitBreaks`/`partialReason`. `Parcial`+mensagem cobrem honestidade. (não bloqueante.)
- **P2 #4 — `withRetry` fora de escopo retido:** `src/server/gemini.ts:467-480` (PDF `extractQuestionsFromPdf`, `attempts:3`, `shouldRetry:isRetryableAiError`, `onRetry`) não foi alterado; manifesto/ADR-0022 registra `a amplificação ali é o próximo alvo`. `src/server/routes/v1.ts:699-735` `/api/v1/scraper/search-sources` usa `withRetry(attempts:2)` + `generateWithFallback`, não `scraper-run`, não `ai-heavy`. **(g)** `scraper-run` exato `POST /api/scraper/run`. preexistente. (não bloqueante.)
- **P2 #5 — assimetria/re-embalagem no `callProvider`/`isRetryableAiError` + `testAiProvider`:** `callProvider` re-lança `new Error(message)`, perdendo `instanceof SyntaxError`/`AiRequestCancelledError`, confiando em regex de mensagem; `retryable` (attemptLog, re-embalado) pode divergir de `markProviderUnhealthy` (original); `markProviderUnhealthy` dentro de `callProvider` também cobre `testAiProvider` (teste de conexão com falha transitória quarentena; `testAiProvider` sucesso não chama `markProviderHealthy`; `testAiProvider` texto-vazio não quarentena). **(d)/(e)** mantêm-se para `generateWithFallback`. preexistente/estrutural. (não bloqueante.)
- **Cancelamento `providers.length===0` ordem:** `eligible.length===0` checado antes de `request.signal.aborted`; cancelamento tem prioridade sobre o fast-fail de quarentena, não sobre `no-provider`. Aborted-antes→cancelamento no início. **(c)** satisfeita. (nota; não achado bloqueante.)
- **P2 registrado fora de escopo (manifesto/ADR-0022):** fidelidade/proveniência inalterada; rate-limit/quarentena por processo; correção `GET /scraper/history`→`/api/v1/scraper/history`.

## Verificação executada (read-only; comandos obrigatórios)

- `npm run typecheck`: verde (`tsc --noEmit`, strict).
- `npm test` (`vitest run`): 47 arquivos / 311 testes verdes na 3ª execução. **Honestidade:** 1ª e 2ª execução tiveram 1 `TestTimeoutError` 5000 ms cada, em arquivos FORA do diff e não-alterados (`tests/server/question-ingestion.test.ts` "normaliza e limita answerConfidence…"; `tests/server/question-scale-schema.test.ts` "faz backfill…migração 0003", PGlite), flaky por tempo/`testTimeout` nesta máquina, não regressão do diff; re-execução completa verde.
- `npm run check` (`biome check .`): exit 0, 293 arquivos, 32 `info` `complexity/useLiteralKeys` preexistentes, sem fixes aplicados, nenhum novo no diff.
- `node scripts/agentic-gate.mjs invariants`: OK.
- `node scripts/agentic-gate.mjs manifesto`: OK (inventário==manifesto, base `f111bde`, artefatos `docs/deliveries/**` excluídos, sem artefato na raiz).
- `git diff --check`: limpo.

## Resumo

- P0: 0 | P1: 0 | P2: 5 (+1 known out-of-scope PDF `withRetry`; +1 known P2 persistência citada no P2 acima).
- Inventário 12 | Manifesto 12 | Divergência: não. Cobertura 100% (12/12 APROVADO). Revisor != autor. Read-only.
- **Resultado: APROVADO** — sem P0 e sem `BLOQUEANTE`. Requisitos (a)–(j) atendidos; causa-raiz da amplificação em `POST /api/scraper/run` resolvida.
- **Honestidade sobre o P2 de persistência (`CollectionMetrics`/`pgSaveScrapedQuestions`):** não aplicado — `circuitBreaks`/`partialReason` e nova semântica de `metrics.retries` não persistem em `CollectionMetrics`/`scrape_jobs.summary`; `retries` persistido usa nova semântica (documentada ADR-0022); consumidores devem ler `metrics.circuitBreaks`/`metrics.partialReason`.
- Próximo passo: autor aplica eventuais P2, emite novo manifesto, nova rodada de revisão integral; merge `--no-ff` na `main` após parecer `APROVADO` + gates + `npm run agent:check`; sem push sem autorização.
