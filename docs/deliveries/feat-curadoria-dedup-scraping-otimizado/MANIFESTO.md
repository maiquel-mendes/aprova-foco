---
agente: developer
branch: feat/curadoria-dedup-scraping-otimizado
base: a535f0b
arquivos_alterados:
  - src/components/PdfAndScraperView.tsx
  - src/components/QuestionReviewPanel.tsx
  - src/repositories/contracts.ts
  - src/server/ai/router.ts
  - src/server/app.ts
  - src/server/gemini.ts
  - src/server/pdf-extraction.ts
  - src/server/questions/curation.ts
  - src/server/repositories/postgres.ts
  - src/server/repositories/question-curation.ts
  - src/server/routes/v1.ts
  - src/server/scraper.ts
  - src/server/retry.ts
  - src/types.ts
  - tests/server/pdf-extraction.test.ts
  - tests/server/question-curation.test.ts
  - tests/server/question-ingestion.test.ts
  - tests/server/retry.test.ts
  - tests/server/scraper.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm test -- --run tests/server/scraper.test.ts tests/server/question-ingestion.test.ts tests/server/retry.test.ts tests/server/question-curation.test.ts tests/server/pdf-extraction.test.ts
  - npm run build
  - git diff --check main..HEAD
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - npm run agent:check (executado; depende apenas do REVIEW.md do QA)
backend_afetado: sim
delegado_para_revisao: qa
---

# Manifesto — feat/curadoria-dedup-scraping-otimizado

**Branch:** `feat/curadoria-dedup-scraping-otimizado` (criada de `main` em `a535f0b`)
**Base:** `main` (`a535f0b`)
**Data:** 2026-11-28
**Autor:** agente developer (OpenCode)
**Plano:** `plans/curadoria-dedup-e-scraping-otimizado.md` — status alterado para `Aceito`

## Objetivo

Implementar o plano aprovado para reduzir aborts do scraping/PDF, dividir requisições de IA em lotes menores com retry/backoff e melhorar a deduplicação de questões — sem mudança de schema, sem endpoint novo e sem alterar a gestão de provedores/roteador de IA já publicada.

## Escopo executado

### Fase A — lotes menores, retry, concorrência e timeout

- `BATCH_SIZE_SCRAPE = 5`, `ADAPTIVE_BATCH_SIZE_SCRAPE = 2`, `MAX_SCRAPE_QUESTIONS = 20`; após falha transitória, o lote é reduzido para 2 e a diferença não gerada é contabilizada como falha parcial.
- `MAX_QUESTIONS_PER_CHUNK = 12` no PDF, mantendo `MAX_QUESTIONS_TOTAL = 200`; `PDF_AI_TIMEOUT_MS = 45_000`.
- `withRetry` compartilhado (`src/server/retry.ts`) com 3 tentativas, backoff exponencial e jitter; timeout/rate-limit/indisponibilidade retentam, erro de parse/validação e cancelamento não retentam.
- `SCRAPER_AI_TIMEOUT_MS = 30_000` por chamada; `SCRAPER_CONCURRENCY` configurável por env (padrão 2, faixa 1–6) e pausa de 150 ms entre lotes de fontes.
- Busca de fontes (`/scraper/search-sources`) com `timeoutMs: 15_000`, 2 tentativas e cancelamento propagado.
- `generateWithFallback` aceita `timeoutMs` e `signal` por chamada; o teto da chamada nunca aumenta o timeout configurado do provedor, e cancelamento não dispara fallback para outro provedor.

### Fase B — deduplicação

- `canonicalQuestionKey` completo (SHA-256 do enunciado normalizado + opções ordenadas) passa a ser verificado antes da persistência em scrape e PDF; duplicatas exatas são descartadas e contabilizadas em `duplicateCount`, inclusive repetições dentro do próprio lote.
- `dedupeKey` do PDF deixou de truncar em 300 caracteres e usa o mesmo hash completo.
- Similaridade semântica por trigramas (Jaccard; 80% enunciado, 20% opções) dentro do mesmo escopo `board/career/subject`, com limiar de fila `0.85` e `AUTO_DEDUP_THRESHOLD` configurável (default `0.97`, clamp `[0.85, 0.999]`).
- `pgDetectDuplicateCandidates` cria pares `pending` em `question_duplicates`; acima do limiar alto, arquiva o candidato recém-ingressado com `duplicate_merge` em `question_reviews`/`question_revisions` (auditoria). A questão mais antiga é a original; quando ambas vêm do mesmo lote, vale a ordem de inserção.
- `pgSaveScrapedQuestions`, `pgCommitPdfQuestions` e a listagem de duplicatas usam o mesmo caminho; a fila exibe códigos, enunciados, score e decisões “Mesclar”/“Manter ambas”.

### Fase C — observabilidade e cancelamento

- Métricas por fonte (`found`, `duplicatesDiscarded`, `failed`, `retries`, `durationMs`, `partial`) trafegam no contrato único `CollectionMetrics`, aparecem no log da UI e são resumidas em `scrape_jobs.summary`.
- `AbortController` da requisição é propagado em `/api/pdfs/extract`, `/api/scraper/run`, `/scraper/search-sources`, `generateWithFallback` e nas chamadas de IA. A UI oferece “Cancelar extração” e “Cancelar coleta em andamento”, com mensagem pt-BR em caso de cancelamento.

## Decisões registradas

1. **Nenhuma mudança de schema.** `scrape_jobs.summary`, `question_duplicates`, `question_reviews` e `question_revisions` já suportam as necessidades. Não foi criada a tabela `scrape_logs` sugerida como opção no plano.
2. **Nenhum endpoint novo.** As rotas de fila/decisão de duplicatas e de coleta já existiam; apenas foram reforçadas com contrato, métricas e cancelamento.
3. **Ordem e allowlist do roteador preservadas.** A gestão de provedores recém-publicada, os presets (inclusive provedores sem chave) e a validação anti-SSRF/ADR-0013 não foram alterados.
4. **C2 (SSE/polling) não implementado.** O log por fonte com métricas e o botão de cancelamento atendem ao diagnóstico; SSE acrescentaria endpoint e estado de servidor sem ganho claro para o volume atual de coleta.
5. **Fase D (cache HTML/IA) não implementada.** Reexecutar a mesma fonte agora é barrado pela chave canônica no banco e pelo `idempotencyKey` do lote; cache em memória traria risco de HTML desatualizado e custo de invalidação sem evidência de ganho neste ciclo.
6. **Auto-merge é conservador.** Default `0.97`, nunca abaixo de `0.85`, sempre com registro de decisão. Paráfrases claras ficam `pending` para o curador; quase idênticas são arquivadas com auditoria.
7. **Sem segredos em log/resposta/teste.** A chave usada no teste de integração é fictícia; o roteador continua redacionando erros e o campo de chave permanece write-only.
8. **UI mantém pt-BR, dark mode e responsividade.** Novas colunas e botões seguem as classes existentes; nenhuma biblioteca nova foi adicionada.
9. **Plano atualizado localmente.** `plans/curadoria-dedup-e-scraping-otimizado.md` passou para `Aceito`, mas `/plans/` é ignorado pelo Git neste repositório; por isso o arquivo não entra na lista versionada de `arquivos_alterados`.

## Como reproduzir e validar

### Aborts / timeouts

1. `npm test -- --run tests/server/scraper.test.ts tests/server/retry.test.ts`: simula `fetch` e IA mockados. O caso de timeout rejeita 3 tentativas do lote de 5, reduz para 2, salva 2 questões e registra `failed: 3`, `retries: 3`, `partial: true` e `Coleta parcial: 3 questões não geradas...`.
2. Em execução real, use `SCRAPER_CONCURRENCY=2` (padrão); `SCRAPER_AI_TIMEOUT_MS` é fixo em 30 s por chamada e `SCRAPER_RETRY_BASE_MS` controla o backoff (padrão 500 ms). Cada chamada pede no máximo 5 questões; PDF, no máximo 12 por chunk.
3. Na UI, iniciar uma coleta e clicar em **Cancelar coleta em andamento** (ou **Cancelar extração**): a requisição é abortada, o status “cancelada pelo usuário” aparece e nenhum fallback de provedor é disparado após o cancelamento.

### Duplicatas

1. Rodar a mesma fonte duas vezes: a segunda execução deve inserir 0 questões e reportar `duplicateCount`/`duplicatesDiscarded` no log e no resumo do job.
2. Inserir duas questões do mesmo escopo com enunciado parafraseado (score ~0,85–0,96): `pgDetectDuplicateCandidates` cria um par `pending`; em **Revisão**, o par aparece com percentual de similaridade e opções **Mesclar** / **Manter ambas**.
3. Inserir duplicata quase idêntica (score ≥ `AUTO_DEDUP_THRESHOLD`): o candidato é arquivado, o par fica `merge` e há uma linha `duplicate_merge` em `question_reviews` e `question_revisions`.
4. `npm test -- --run tests/server/question-ingestion.test.ts tests/server/pdf-extraction.test.ts tests/server/question-curation.test.ts`: cobre hash completo, idempotência por `canonicalKey`, fila `pending`, auto-merge com auditoria e limites do limiar.

## Verificações

- `npm run typecheck` — sem erros.
- `npm run check` — sem erros; apenas os avisos informativos `useLiteralKeys` já existentes no projeto.
- `npm test` — suíte completa.
- `npm test -- --run <arquivos-alvo>` — 54 testes nos arquivos de retry, scrape, dedupe, ingestão e PDF.
- `npm run build` — build de produção concluído.
- `git diff --check main..HEAD` — sem erros de whitespace.
- `node scripts/agentic-gate.mjs branch|invariants|manifesto` — OK.
- `npm run agent:check` — executado sem argumentos extras; a única dependência pendente é o `REVIEW.md`, que pertence ao QA.

## Mudanças por arquivo

| Arquivo | Mudança |
|---|---|
| `plans/curadoria-dedup-e-scraping-otimizado.md` | Status `Proposta` → `Aceito` |
| `src/server/retry.ts` | Novo wrapper `withRetry`, classificação de erros transitórios e backoff com jitter; `AiRequestCancelledError` |
| `src/server/scraper.ts` | Sub-lotes de 5/2, timeout, concorrência 2, delay, retry, dedupe intra-coleta, métricas e cancelamento |
| `src/server/gemini.ts` | Chunks PDF de 12, retry/timeout por chamada, cancelamento e contadores de retry/falha |
| `src/server/pdf-extraction.ts` | `dedupeKey` com hash completo |
| `src/server/questions/curation.ts` | Helpers puros de similaridade, limiares e configuração do auto-merge |
| `src/server/repositories/question-curation.ts` | `pgDetectDuplicateCandidates`, auto-merge auditável e enriquecimento da fila |
| `src/server/repositories/postgres.ts` | Checagem de `canonicalKey` antes de insert, `duplicateCount`, resumo com métricas |
| `src/server/ai/router.ts` | `timeoutMs`/`signal` por chamada; sem fallback após cancelamento |
| `src/server/app.ts` | `AbortController` ligado ao fechamento da requisição nas rotas de extração/coleta |
| `src/server/routes/v1.ts` | Busca de fontes com retry/timeout/cancelamento |
| `src/repositories/contracts.ts` | `CollectionMetrics` e `duplicateCount` no contrato único |
| `src/types.ts` | `timeoutMs` e `signal` em `AiGenerationRequest` |
| `src/components/PdfAndScraperView.tsx` | Log por fonte com métricas e botões de cancelamento |
| `src/components/QuestionReviewPanel.tsx` | Fila de duplicatas com score, enunciados e decisões |
| `tests/server/retry.test.ts` | Novo teste de retry, backoff, parse e cancelamento |
| `tests/server/scraper.test.ts` | Integração com `fetch`/IA mockados: lotes ≤5, lote adaptativo e parcial |
| `tests/server/question-ingestion.test.ts` | Duplicatas `pending`, auto-merge com auditoria e dedupe por chave canônica |
| `tests/server/question-curation.test.ts` | Similaridade e limites do limiar configurável |
| `tests/server/pdf-extraction.test.ts` | `dedupeKey` completo e ajuste de contagem por chunk de 12 |

## Riscos e acompanhamento

- **Mais chamadas de IA:** lotes menores aumentam o número de requisições; mitigado por concorrência 2, delay entre fontes e retry só em falhas transitórias. Monitorar `retries`, `failed` e `durationMs` no log.
- **Auto-merge pode arquivar questão válida:** limiar alto e auditoria; revisar periodicamente os `duplicate_merge` e ajustar `AUTO_DEDUP_THRESHOLD` se necessário.
- **Similaridade por trigramas não é semântica vetorial:** paráfrases fortes podem ficar abaixo de 0,85 e exigir decisão humana; é uma heurística determinística, barata e auditável.
- **Comparação por escopo:** a busca de candidatos usa `board/career/subject` e limita a 120 por questão; vigor de performance com volume real ainda deve ser observado via `npm run bench:questions`.
- **Cancelamento depende do provedor honrar `AbortSignal`:** o roteador propaga o sinal, mas provedores que ignoram abort podem demorar até o timeout explícito da chamada.

## Fora do escopo

- C2 (progresso em tempo real via SSE/WebSocket) e Fase D (cache de HTML/IA) — decisões e motivos acima.
- Mudanças de schema, novos provedores, novos endpoints, alteração da allowlist anti-SSRF ou do GitHub (branch local, sem merge/push/tag).
- `REVIEW.md` — não escrito pelo autor; delegado ao QA.
