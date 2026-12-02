---
agente: developer
session_id: "ses_dd380f179ffe26cU3UQyUUh9XE"
branch: fix/pdf-answer-key-and-url
base: 86da7c4
arquivos_alterados:
  - docs/agents/00-contexto-projeto.md
  - package-lock.json
  - package.json
  - src/components/PdfAndScraperView.tsx
  - src/server/app.ts
  - src/server/gemini.ts
  - src/server/pdf-extraction.ts
  - src/server/pdf/answer-key.ts
  - src/server/pdf/classify.ts
  - src/server/pdf/layout.ts
  - src/server/pdf/reader.ts
  - src/server/pdf/url-download.ts
  - tests/server/pdf-answer-key.test.ts
  - tests/server/pdf-classify.test.ts
  - tests/server/pdf-layout.test.ts
  - tests/server/pdf-url-download.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npx biome check src/server/pdf src/server/pdf-extraction.ts src/server/gemini.ts src/server/app.ts src/components/PdfAndScraperView.tsx tests/server/pdf-*.test.ts
  - npx vitest run tests/server/pdf-layout.test.ts tests/server/pdf-answer-key.test.ts tests/server/pdf-classify.test.ts tests/server/pdf-url-download.test.ts
  - npx vitest run tests/server/pdf-extraction.test.ts
  - npx vitest run
  - node scripts/agentic-gate.mjs invariants
backend_afetado: src/server
delegado_para_revisao: review
---

# Manifesto — fix/pdf-answer-key-and-url

## Objetivo

Corrigir o **P0 do gabarito**: a extração gravava resposta errada em silêncio
porque lia a tabela oficial como texto corrido e desalinhava as respostas.
Junto, implementar a entrada por link **sem allowlist de domínio**, mantendo as
travas de SSRF. Tesseract ficou fora por decisão do operador ("tesseract
depois"), e o caminho normal não faz OCR.

## Causa raiz medida

Duas falhas independentes, ambas verificadas nos arquivos reais:

1. **Gabarito.** `parseAnswerKey` varria o texto achatado com uma regex de
   `número-letra`. Numa tabela de banca o texto sai como
   `Questão 1 2 3 … 20` seguido de `Gabarito A A D … E`, sem pares explícitos,
   então a regex casava combinações espúrias. Medido: **ABIN 4 de 90 itens**
   (faixa 80–140, com 2 respostas desalinhadas) e **AGU 0 de 100**.
2. **Colunas.** As linhas eram agrupadas por `y` antes de particionar por
   coluna, o que fundia as duas colunas numa linha só que atravessava a página.
   Em caderno de duas colunas isso intercala questões diferentes.

## Mudanças

### Leitura por geometria (`src/server/pdf/`)

- `layout.ts`: reconstrói linhas a partir dos glifos com posição por palavra;
  detecta a calha central por histograma de ocupação horizontal; **particiona os
  itens por coluna antes** de agrupar em linhas; ordena as colunas em faixas
  delimitadas por linhas que atravessam a calha; e escolhe entre a ordem por
  coluna e a vertical pela métrica `scoreNumberingOrder` (quantos pares
  consecutivos sobem de 1 em 1) em vez de assumir uma diagramação fixa. Expõe
  `fullRows` — a faixa vertical inteira, sem respeitar a calha —, necessária
  porque as células de um gabarito são itens estreitos que ficam em colunas
  diferentes.
- `reader.ts`: ponte para `pdfjs-dist` (agora dependência direta, era
  transitiva de `pdf-parse`).
- `answer-key.ts`: pareia célula de número e célula de resposta **por posição
  horizontal** com tolerância, não por índice; funde glifos partidos (`1 0 0`);
  trata `0` como célula vazia de grade; marca `X` como anulada; e recusa tabela
  com buraco na numeração em vez de aplicar gabarito parcial.
- `classify.ts`: decide se o conteúdo é prova por conteúdo, em dois caminhos —
  blocos completos A→E (múltipla escolha) ou comandos de julgamento somados a
  sequência longa (Certo/Errado, caso Cebraspe). Não olha fonte, cor nem
  aparência.
- `url-download.ts`: download sem allowlist, com protocolo, credenciais, porta,
  **DNS resolvido** (não só literal), redirect revalidado a cada salto, teto de
  30 MB, `content-type` e magic bytes. `HEAD` nunca é usado porque a UEPG
  responde erro de protocolo a ele.

### Integração

- `pdf-extraction.ts`: novo `readAnswerKeyFromPdf` com cascata tabela →
  texto achatado → texto digitado; `applyAnswerKeyToQuestions` recebe as
  anuladas e não aplica resposta em questão anulada.
- `gemini.ts`: o texto enviado à IA passa a vir da ordem de leitura
  reconstruída; o gabarito é serializado como pares `número-letra` já
  normalizados, para a IA ver a mesma associação que será aplicada. Novo campo
  `annulledCount` no resultado.
- `app.ts`: `POST /api/pdfs/inspect-url` (baixa, classifica e reporta sem
  extrair) e `sourceUrl` aceito em `POST /api/pdfs/extract`, convertendo o
  download no mesmo `file` do resto da rota — sem caminho paralelo.
- `PdfAndScraperView.tsx`: campo de link com botão "Analisar link" e feedback
  de classificação; o link entra como último item da fila de extração.

## Medições

Gabarito, antes → depois:

| Arquivo | Antes | Depois |
| --- | --- | --- |
| ABIN (61–150) | 4 itens, 2 desalinhados, 86 ausentes | **90/90**, contíguo, alinhamento exato (±0,5 pt) |
| AGU (1–100) | 0 itens | **100/100**, contíguo, anuladas 7, 25, 30, 41, 50, 54, 81 |

Classificador, 7 provas e 14 negativos (artigos arXiv, capas, editais,
instruções, livro, contrato, tese, HTML):

- 7/7 provas reconhecidas (FCC, TRF2, ANA, IFSP, OPMat, ABIN Certo/Errado, AGU).
- 7/7 negativos de artigo e edital rejeitados; `commandHits` é **0** em todos
  os negativos e 24/67 nas duas provas Certo/Errado.
- Sequência de numeração subiu com o fix de coluna: TRF2 0,79 → 0,97;
  AGU 0,64 → **1,00**; ABIN 0,47 → **1,00**.

Leitura por coluna: 11–25 páginas em 51–757 ms por arquivo.

## Segurança

Mantidas e testadas: loopback/RFC1918/link-local/metadata (IPv4 e IPv6,
inclusive IPv4 mapeado), credenciais na URL, protocolos não HTTP, redirect
para IP interno, DNS que resolve para IP privado, HTML com 200, corpo que não é
PDF com `content-type` correto, teto de tamanho, excesso de redirects e
cancelamento. Corrigido no caminho: IPv6 literal chega de `URL.hostname` com
colchetes e não era reconhecido por `isIP`; e `AbortSignal` já abortado não
disparava o listener, deixando a requisição partir.

## Limitações declaradas

- Sem OCR. PDF escaneado é recusado com mensagem explícita
  ("provavelmente é uma página escaneada sem OCR"), conforme decisão de adiar
  o Tesseract.
- O classificador Certo/Errado exige sequência longa (≥40 itens em ordem) para
  não confundir artigo que cita "julgue" com caderno de prova; prova
  Certo/Errado muito curta pode ser recusada.
- IFSP Q19 tem defeito no PDF original (duas `d)`, nenhuma `c)`); o gate de
  alternativa repetida ainda não foi implementado.
- `db-schema-drift`, `gamification-migration` e `practice-retake-migration`
  falham nesta máquina por ausência de Postgres/PGlite — confirmado como
  pré-existente por `git stash` no commit base.
