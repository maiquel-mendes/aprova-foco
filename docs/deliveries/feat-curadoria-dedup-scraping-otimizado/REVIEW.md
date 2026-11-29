---
revisor: qa
autor: dev
branch: feat/curadoria-dedup-scraping-otimizado
base: main
resultado: APROVADO
veredito_por_arquivo:
  - src/components/PdfAndScraperView.tsx: APROVADO
  - src/components/QuestionReviewPanel.tsx: APROVADO
  - src/repositories/contracts.ts: APROVADO
  - src/server/ai/router.ts: APROVADO
  - src/server/app.ts: APROVADO
  - src/server/gemini.ts: APROVADO
  - src/server/pdf-extraction.ts: APROVADO
  - src/server/questions/curation.ts: APROVADO
  - src/server/repositories/postgres.ts: APROVADO
  - src/server/repositories/question-curation.ts: APROVADO
  - src/server/retry.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - src/server/scraper.ts: APROVADO
  - src/types.ts: APROVADO
  - tests/server/pdf-extraction.test.ts: APROVADO
  - tests/server/question-curation.test.ts: APROVADO
  - tests/server/question-ingestion.test.ts: APROVADO
  - tests/server/retry.test.ts: APROVADO
  - tests/server/scraper.test.ts: APROVADO
---

# Parecer do revisor

- **Manifesto recebido:** `docs/deliveries/feat-curadoria-dedup-scraping-otimizado/MANIFESTO.md` — autor `developer` (agente dev)
- **Inventário git (`a535f0b..3836f50`):** 20 arquivos, sendo 19 de código/teste + `MANIFESTO.md` (artefato isento) | **Manifesto:** 19 arquivos | **Divergência:** não
- **Revisor impedido?** não. Declaro que não participei da autoria desta branch e não alterei nenhum arquivo de código.
- **Commit revisado:** `3836f50` (5 commits: `5545575`, `ae9746b`, `c7a3140`, `ef2f4a3`, `3836f50` sobre `main` em `a535f0b`)
- **Cobertura:** 100% do diff, incluindo os cinco commits e o manifesto.

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `src/components/PdfAndScraperView.tsx` | APROVADO | P2 — observação 1 (abaixo) |
| `src/components/QuestionReviewPanel.tsx` | APROVADO | — |
| `src/repositories/contracts.ts` | APROVADO | — |
| `src/server/ai/router.ts` | APROVADO | — |
| `src/server/app.ts` | APROVADO | — |
| `src/server/gemini.ts` | APROVADO | — |
| `src/server/pdf-extraction.ts` | APROVADO | — |
| `src/server/questions/curation.ts` | APROVADO | — |
| `src/server/repositories/postgres.ts` | APROVADO | P2 — observação 2 (abaixo) |
| `src/server/repositories/question-curation.ts` | APROVADO | — |
| `src/server/retry.ts` | APROVADO | — |
| `src/server/routes/v1.ts` | APROVADO | — |
| `src/server/scraper.ts` | APROVADO | — |
| `src/types.ts` | APROVADO | — |
| `tests/server/pdf-extraction.test.ts` | APROVADO | — |
| `tests/server/question-curation.test.ts` | APROVADO | — |
| `tests/server/question-ingestion.test.ts` | APROVADO | — |
| `tests/server/retry.test.ts` | APROVADO | — |
| `tests/server/scraper.test.ts` | APROVADO | — |

## Resumo dos achados

P0: 0 | P1: 0 | P2: 2 (observações não bloqueantes, detalhadas no fim). Resultado: **APROVADO** — todos os 19 arquivos aprovados.

## Confirmações

### Fase A — lotes, retry, concorrência e timeout

- `scraper.ts:131-136` fixa lotes de 5 (`BATCH_SIZE_SCRAPE`) e 2 (`ADAPTIVE_BATCH_SIZE_SCRAPE`) com teto de 20 questões; `quantity` é limitado em `:405`. `generateBatch` (`:438-460`) passa `timeoutMs: 30_000`, `application: 'questoes'`, `signal` e usa `withRetry` com `shouldRetry: isRetryableAiError`. O loop em `:467-513` reduz para 2 após falha transitória, marca `partial`, contabiliza `failed` e descarta repetições intra-coleta por `canonicalQuestionKey`.
- `scraperConcurrency()` (`:144-146`) lê `SCRAPER_CONCURRENCY` com padrão 2 e faixa 1–6; pausa de 150 ms entre lotes de fontes (`:608-610`). `gemini.ts:243-245` limita PDF a 12 itens por chamada e 45 s; o modo escaneado pede lotes sucessivos informando enunciados já extraídos (`:529-560`).
- `retry.ts:35-41` não retenta `AiRequestCancelledError`, `SyntaxError` nem mensagens de parse/validação (`PERMANENT`); só erros transitórios (`TRANSIENT`). `withRetry` (`:70-95`) propaga cancelamento antes de chamar e durante o backoff. Testes em `tests/server/retry.test.ts` cobrem os quatro casos, inclusive jitter determinístico.
- `ai/router.ts:280-307` propaga `signal` ao provedor, usa `Math.min(timeoutMs, provider.timeoutMs)` (nunca aumenta o teto), converte cancelamento em `AiRequestCancelledError` e **não marca o provedor como unhealthy nem tenta fallback** (`:349-368`). `types.ts:215-218` adiciona `timeoutMs`/`signal` ao contrato de geração.
- `app.ts:29-37, 182, 256, 328` liga o `AbortController` ao `close` da resposta em `/api/pdfs/extract`, `/api/scraper/run` e, via `routes/v1.ts:646-697`, em `/scraper/search-sources` (2 tentativas, 15 s), com mensagens pt-BR de cancelamento. A UI (`PdfAndScraperView.tsx:303-305, 378, 535, 1146, 1533`) cria os controllers, envia `signal` via `apiFetch` e oferece **Cancelar extração** / **Cancelar coleta em andamento**; o commit é uma requisição separada, então cancelar a coleta não deixa job órfão — o job só é criado no commit.

### Fase B — dedup

- `pdf-extraction.ts:112-131`: `dedupeKey` usa `canonicalQuestionKey` (SHA-256 completo do enunciado normalizado + opções ordenadas) em vez dos antigos 300 caracteres; `dedupeQuestions` ignora enunciado vazio.
- `postgres.ts:1452-1500` e `:1716-1764` consultam `canonicalKey` no banco **antes do insert**, eliminam repetições do próprio lote pelo `seenKeys`, contabilizam `duplicateCount` e só então inserem; `onConflictDoNothing` permanece como segunda barreira. `pgFinishQuestionBatch` usa `imported`/`rejected` coerentes com os duplicatas removidas.
- `curation.ts:75-125`: limiar de fila `0.85`, `AUTO_DEDUP_THRESHOLD` configurável com default `0.97` e clamp `[0.85, 0.999]`; similaridade Jaccard de trigramas, 80% enunciado/20% opções. `question-curation.ts:480-605` compara apenas o mesmo escopo `board/career/subject`, exclui arquivados, cria pares `pending` com `onConflictDoNothing` e, acima do limiar alto, arquiva o candidato via `commitDecision` (controle otimista de `version`) com `duplicate_merge` em `question_reviews` e `question_revisions`. A original é a mais antiga; no mesmo lote, a primeira da ordem de inserção. A fila (`:381-405`) agora mostra códigos e enunciados, e `QuestionReviewPanel.tsx:114-133, 384-435` oferece **Mesclar** / **Manter ambas** em pt-BR, `dark:`, `flex-wrap` e `disabled` durante a ação.
- Auditoria conferida: `commitDecision` (`question-curation.ts:279-299`) e `recordDecision` (`:251-272`) gravam decisão + revisão + snapshot na mesma transação. `userId` vem da sessão (`routes/v1.ts:275-299`: `/questions/duplicates` com `requireAuth` + `requireRole('admin','editor')`), nunca do corpo; `pgCommitPdfQuestions`/`pgSaveScrapedQuestions` recebem o uid via `requireUid(context)`/`req.user!.uid`, não do payload.

### Fase C — métricas e XP

- `CollectionMetrics` (`contracts.ts:177-185`) é o único contrato, reutilizado no payload de commit do PDF e do scrape; `PostgresRepository.ts:420` usa `saveScraped: pgSaveScrapedQuestions` diretamente, coerente com a assinatura. `postgres.ts:1773-1802` resume contagens em `scrape_jobs.summary` sem nova coluna.
- `PdfAndScraperView.tsx:648-660, 687-699, 1720-1760` soma `duplicatesDiscarded` da coleta ao `duplicateCount` do commit e exibe Dups/Falhas/Retries/Tempo e selo **Parcial**, com `dark:` e `overflow-x-auto`.
- **Retry não duplica XP/medalhas:** o retry atua apenas em chamadas de IA, sem efeito colateral de banco. O crédito de 60 XP e a medalha `pdf_creator` (`postgres.ts:1508-1514`) são exatamente os do `main` (os clientes de commit não foram alterados nesse trecho) e a concessão é idempotente por `unique (user_id, badge_key)`. Nenhuma concessão nova foi introduzida no scrape.

### Invariantes gerais

- **Schema/endpoints:** zero arquivos em `src/server/db/` ou `drizzle/`; `git diff` não contém nova declaração `router.`; as rotas de duplicatas e coleta já existiam. `plans/` é ignorado pelo Git (`.gitignore:3`) e o manifesto registra explicitamente (decisão 9 e linha 118) que o plano foi marcado `Aceito` apenas localmente — nada foi versionado.
- **Anti-SSRF:** `validateOfficialScrapeUrl`, `MAX_SCRAPE_REDIRECTS = 3` com revalidação de cada redirect, `MAX_HTML_BYTES = 512 KB` e timeout de 8 s por hop permanecem (acrescidos só do `signal`). Allowlist e presets do roteador IA, ordem `orderAiProviders`, gestão de provedores e chave write-only não foram tocados neste diff.
- **Segredos:** varredura do diff não encontrou chave real, `Bearer` concreto nem ciphertext; mensagens de erro do roteador continuam redacionadas. Os logs adicionados são genéricos (`gemini.ts:525, 558`), sem conteúdo de prompt, chave ou resposta.
- **Manifesto:** decisões 1–9 cobrem a ausência de schema/endpoint, a preservação da allowlist/roteador, o não-fazer de C2 e Fase D com motivos, o auto-merge conservador e o plano local. Seções "Como reproduzir e validar" descrevem aborts/timeout, cancelamento e os três cenários de duplicata. `arquivos_alterados` bate 1:1 com `changedFiles()` do gate (20º arquivo, `MANIFESTO.md`, é isento, assim como este parecer).

## Observações P2 (não bloqueantes)

- **P2 — `src/components/PdfAndScraperView.tsx:52-64`** — a interface `PdfExtractResponse` não declara `retries`/`failedChunks`, campos que `extractQuestionsFromPdf` devolve na resposta (`gemini.ts:599-600`). Assim, os contadores de retry/falha do PDF não aparecem no status da UI (os do scrape aparecem). Sugestão: tipar e exibir `Tentativas`/`Trechos falhados` no detalhe pós-extração. Não afeta dedup, cancelamento nem correção dos bugs.
- **P2 — `src/server/repositories/postgres.ts:1490-1493` e `:1754-1757`** — a varredura semântica (`pgDetectDuplicateCandidates`) recebe apenas `saved.slice(0, 40)` por commit; em um PDF de 200 itens, os demais dependem somente da chave canônica exata. Sugestão: documentar o limite no manifesto ou paginar a varredura. Não há risco de perda de dados (os itens são inseridos normalmente) nem de arquivamento indevido.

## Validações reexecutadas neste HEAD

| Comando | Resultado |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run check` (Biome) | ✅ exit 0; 32 infos pré-existentes, 0 erros |
| `npm test` | ✅ 27 arquivos, 214 testes (24,39 s), na primeira execução |
| `npm run build` | ✅ Vite + PWA |
| `git diff --check main..HEAD` | ✅ limpo |
| `node scripts/agentic-gate.mjs branch` | ✅ OK |
| `node scripts/agentic-gate.mjs invariants` | ✅ OK |
| `node scripts/agentic-gate.mjs manifesto` | ✅ OK |
| `npm run agent:check` (all) | ✅ OK (após a escrita deste parecer) |

Não houve timeout intermitente nesta rodada; `practice-retake-migration` e `db-schema-drift` passaram na suíte completa.

## Não verificado

Comportamento em navegador real (botões de cancelamento, lista de duplicatas, dark mode, responsividade), chamadas reais aos provedores de IA e volume de produção. A UI foi conferida por leitura de código e pelo encaminhamento de props/estado; o projeto não tem testing-library/jsdom. Os limiares e o comportamento de auto-merge em dados de produção não foram inspecionados.

---

*Parecer somente leitura. Nenhum arquivo de código, teste, gate, spec, plano ou manifesto foi alterado; nenhum commit, merge, push ou tag foi criado. Além deste `REVIEW.md`, a árvore permanece limpa.*
