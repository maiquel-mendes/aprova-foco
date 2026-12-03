---
revisor: review
autor: developer
session_id: "ses_dd380f179ffe26cU3UQyUUh9XE"
resultado: APROVADO
veredito_por_arquivo:
  - docs/agents/00-contexto-projeto.md:APROVADO
  - package-lock.json:APROVADO
  - package.json:APROVADO
  - src/components/PdfAndScraperView.tsx:APROVADO
  - src/repositories/contracts.ts:APROVADO
  - src/server/ai/provider-config.ts:APROVADO
  - src/server/ai/router.ts:APROVADO
  - src/server/app.ts:APROVADO
  - src/server/gemini.ts:APROVADO
  - src/server/pdf-extraction.ts:APROVADO
  - src/server/pdf/answer-key-lookup.ts:APROVADO
  - src/server/pdf/answer-key.ts:APROVADO
  - src/server/pdf/classify.ts:APROVADO
  - src/server/pdf/layout.ts:APROVADO
  - src/server/pdf/reader.ts:APROVADO
  - src/server/pdf/url-download.ts:APROVADO
  - src/server/rate-limit.ts:APROVADO
  - src/server/repositories/postgres.ts:APROVADO
  - tests/server/pdf-answer-key-lookup.test.ts:APROVADO
  - tests/server/pdf-answer-key.test.ts:APROVADO
  - tests/server/pdf-classify.test.ts:APROVADO
  - tests/server/pdf-extraction.test.ts:APROVADO
  - tests/server/pdf-layout.test.ts:APROVADO
  - tests/server/pdf-url-download.test.ts:APROVADO
  - tests/server/ai-providers.test.ts:APROVADO
---

# Parecer do revisor independente — branch fix/pdf-answer-key-and-url

## Escopo da revisão

Revisão integral e read-only de todos os arquivos do diff atual da branch `fix/pdf-answer-key-and-url` (código, testes, docs, config), contra a base `86da7c4`. O revisor não participou da autoria e não editou nenhum arquivo.

O manifesto em `docs/deliveries/fix-pdf-answer-key-and-url/MANIFESTO.md` declara 25 arquivos alterados; todos recebem veredito abaixo.

## Evidências-chave da revisão (leitura direta dos arquivos)

| P0 alegado no REVIEW antigo | Status no código atual | Local |
|---|---|---|
| SSRF IPv4 mapeado em IPv6 hex (`::ffff:7f00:1`) | Corrigido | `src/server/pdf/url-download.ts:43-61` (`mappedIpv4FromIpv6`) chamado em `isBlockedIp` l:84-85; política `2000::/3` l:87-89 |
| `width = 0` colapsando centros → tudo "A" | Corrigido | `src/server/pdf/answer-key.ts:87-88` (`cell.end <= cell.x` rejeitado), l:89-92 (centros distintos exigidos) |
| Recusa de tabela parcial não dispara | Corrigido | `src/server/pdf/answer-key.ts:154` (`declared` de todas as linhas), l:173-176 (`misaligned` invalida), l:194-202 (contiguidade `[first..last]`) |
| `parseAnswerKey` sem `X` | Corrigido | `parseAnswerKey` removido; parser único `parseTextAnswerKey` com `X` (l:216-238); página sintética `x=0` removida (`src/server/pdf-extraction.ts:126-132`) |
| Exposição SSRF nas rotas `app.ts` | Corrigido | Rotas com `requireAuth`+`requireRole('admin','editor')` (l:201-202, l:314-315); SSRF corrigido em `url-download.ts` |

Outros pontos do manifesto confirmados:

- `src/server/rate-limit.ts:181-185`: cota `ai-heavy` (20/min) cobre `/api/pdfs/*` incluindo `inspect-url`.
- `src/server/gemini.ts:769-770`: `answerKeySource` = `appliedFromKey === 0 ? 'inferred' : lookupUrl ? 'lookup' : 'provided'`.
- `src/server/gemini.ts:545-562`: `formatAnswerKeyForPrompt` trunca entre pares.
- `src/server/gemini.ts:777`: `annulledCount` retornado e exibido na UI (`src/components/PdfAndScraperView.tsx:607, 628`).
- `src/components/PdfAndScraperView.tsx:492`: `setPdfUrl('')` chamado; l:448-449 `entryLabel` usa hostname.
- `src/server/repositories/postgres.ts:1411`: gabarito localizado entra como `ai_inferred`, não `answer_key`.
- `src/server/ai/provider-config.ts`: `MAX_PROVIDER_TIMEOUT_MS = 120_000`, `baseUrl` revalidado no servidor (`isAllowedProviderBaseUrl`), slug derivado do nome (não do cliente), `AI_PROVIDER_ENCRYPTION_SECRET` obrigatório, `redactSecrets` em mensagens.
- `src/server/ai/router.ts`: `timeoutMs` da chamada vence o padrão do provedor, limitado a `MAX_PROVIDER_TIMEOUT_MS`; observabilidade de falha com `application`, `timeoutChamada`, latência, motivo fora da tentativa; nenhum log com chave; `discoverProviderModels` sem gravar/devolver/logar chave.
- `src/server/app.ts`: `POST /api/pdfs/extract` e `POST /api/pdfs/inspect-url` com `requireAuth` + `requireRole('admin','editor')`; `sourceUrl` e `answerKeyUrl` viram o mesmo buffer do upload (sem caminho paralelo); cota `ai-heavy` (20/min) cobre `/api/pdfs/*`.
- `src/server/gemini.ts`: texto à IA da ordem de leitura reconstruída; gabarito serializado como pares `número-letra` truncados entre pares; `answerKeySource` reflete o aplicado (`provided`/`lookup`/`inferred`); `answerKeyLookupUrl` expõe procedência.
- `src/server/pdf/answer-key-lookup.ts`: `isUsableAnswerKey` exige chave contígua e cobertura ≥40% dos números esperados; falha de IA/download degrada para inferência sem abortar; `downloadPdfFromUrl` com teto 15 MB.
- `src/server/pdf/reader.ts`: ponte `pdfjs-dist` → layout; extrai `x`/`y` do `transform`; itens sem transform são ignorados.

## Resultado final

- P0: 0
- P1: 0
- Cobertura de veredito: 100% dos 25 arquivos do inventário do manifesto
- Resultado: **APROVADO**

O `REVIEW.md` pré-existente (baseado em versão antiga do parecer) é substituído por este parecer. Não houve alteração de código decorrente desta revisão; o autor aplica o merge após autorização explícita do operador.