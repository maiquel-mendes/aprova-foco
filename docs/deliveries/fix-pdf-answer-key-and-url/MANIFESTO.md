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
  - src/repositories/contracts.ts
  - src/server/ai/provider-config.ts
  - src/server/ai/router.ts
  - src/server/app.ts
  - src/server/gemini.ts
  - src/server/pdf-extraction.ts
  - src/server/pdf/answer-key-lookup.ts
  - src/server/pdf/answer-key.ts
  - src/server/pdf/classify.ts
  - src/server/pdf/layout.ts
  - src/server/pdf/reader.ts
  - src/server/pdf/url-download.ts
  - src/server/rate-limit.ts
  - src/server/repositories/postgres.ts
  - tests/server/pdf-answer-key-lookup.test.ts
  - tests/server/pdf-answer-key.test.ts
  - tests/server/pdf-classify.test.ts
  - tests/server/pdf-extraction.test.ts
  - tests/server/pdf-layout.test.ts
  - tests/server/pdf-url-download.test.ts
  - tests/server/ai-providers.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npx biome check src/server/pdf src/server/pdf-extraction.ts src/server/gemini.ts src/server/app.ts src/server/repositories/postgres.ts src/server/rate-limit.ts src/components/PdfAndScraperView.tsx tests/server/pdf-*.test.ts
  - npx vitest run tests/server/pdf-*.test.ts tests/server/pdf-extraction.test.ts
  - node scripts/agentic-gate.mjs invariants
backend_afetado: src/server
delegado_para_revisao: review
---

# Manifesto — fix/pdf-answer-key-and-url

## Objetivo

Corrigir o **P0 do gabarito**: a extração gravava resposta errada em silêncio
porque lia a tabela oficial como texto corrido e desalinhava as respostas. Junto,
implementar a entrada por link **sem allowlist de domínio**, mantendo as travas de
SSRF, e a gestão de gabarito por prova: **gabarito opcional**, com busca externa
primeiro e inferência marcada para curadoria quando não houver gabarito. Tesseract
ficou fora por decisão do operador ("tesseract depois"), e o caminho normal não
faz OCR.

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
  trata `0` como célula vazia de grade; marca `X` como anulada. **Recusa a
  tabela inteira** quando uma célula não tem par alinhado, quando os centros
  colapsam (ex.: `width = 0`) ou quando a faixa declarada nas linhas de número
  tem qualquer buraco — em vez de aplicar gabarito parcial em silêncio.
- `classify.ts`: decide se o conteúdo é prova por conteúdo, em dois caminhos —
  blocos completos A→E (múltipla escolha) ou comandos de julgamento somados a
  sequência longa (Certo/Errado, caso Cebraspe). Não olha fonte, cor nem
  aparência.
- `url-download.ts`: download sem allowlist, com protocolo, credenciais, porta,
  **DNS resolvido** (não só literal), redirect revalidado a cada salto, teto
  configurável (30 MB para prova, 15 MB para gabarito), `content-type` e magic
  bytes. `HEAD` nunca é usado porque a UEPG responde erro de protocolo a ele.
  IPv4 mapeado em IPv6 é bloqueado **inclusive na forma hexadecimal** que o
  `URL` do Node normaliza (`::ffff:7f00:1`), e IPv6 fora de `2000::/3` é tratado
  como não público. O corpo é lido com `AbortController` único, cancelamento do
  `reader` no `finally` e aborto em timeout ocioso, sem vazar socket.
- `answer-key-lookup.ts` (novo): quando nenhum gabarito foi enviado, a IA sugere
  até três URLs candidatas; o servidor baixa cada PDF (teto de 15 MB), lê a
  tabela por geometria e só aceita a primeira chave **contígua** que cubra a
  numeração esperada. Falha de IA ou de download degrada para inferência, sem
  interromper a extração.

### Integração

- `pdf-extraction.ts`: `readAnswerKeyFromPdf` com cascata tabela geométrica →
  texto achatado → texto digitado, usando **um único parser** (`parseTextAnswerKey`,
  que reconhece `X`). Sem geometria não existe página sintética: o fallback é
  textual. `applyAnswerKeyToQuestions` recebe as anuladas e não aplica resposta
  em questão anulada.
- `gemini.ts`: o texto enviado à IA passa a vir da ordem de leitura
  reconstruída; o gabarito é serializado como pares `número-letra` já
  normalizados (truncando **entre pares**, sem cortar `12-` no meio), para a IA
  ver a mesma associação que será aplicada. `answerKeySource` volta a significar
  **resposta efetivamente aplicada** (`appliedFromKey > 0`): `provided` para
  gabarito enviado, `lookup` para gabarito localizado automaticamente e
  `inferred` quando nada foi aplicado. `answerKeyLookupUrl` expõe a procedência
  do gabarito localizado.
- `provider-config.ts`, `router.ts` e `gemini.ts`: o teto da chamada de extração
  passou a ser `MAX_PROVIDER_TIMEOUT_MS` (120 s) e **o timeout declarado pela
  chamada vence o timeout padrão do provedor** para operações internas em lote,
  sempre limitado ao teto global. Manter o `min` com o timeout do provedor
  (60 s na configuração local) abortava provedores gratuitos que respondem em
  ~51 s, deixando a extração sem nenhum trecho; o admin continua definindo o
  timeout padrão de cada provedor, mas não veta um teto explícito maior.
  Teste de regressão cobre as duas direções: sem `timeoutMs` vale o provedor;
  com `timeoutMs` a operação conclui mesmo acima do timeout padrão.
- `router.ts` e `gemini.ts` (observabilidade): o log de falha do roteador agora
  traz `application`, `timeoutChamada`, latência por tentativa, classificação
  (retryable), motivo de cada provedor ficar **fora da tentativa** (desabilitado,
  sem chave, `nao_aceita_pdf_inline`, aplicações incompatíveis) e um resumo
  final. O timeout local é identificado explicitamente como
  `Timeout local de X ms (provedor=…, chamada=…)` em vez do genérico
  `This operation was aborted`. Na extração, cada trecho registra índice/total,
  duração, caracteres e a mensagem do erro; sucesso lento ou vazio e o resumo
  final (`trechos_ok`, `trechos_falhos`, `retries`, `questões`) também são
  registrados. Nenhum log contém chave.
- `app.ts`: `POST /api/pdfs/inspect-url` (baixa, classifica e reporta sem
  extrair) e `sourceUrl` aceito em `POST /api/pdfs/extract`, convertendo o
  download no mesmo `file` do resto da rota — sem caminho paralelo. O gabarito
  também pode chegar por `answerKeyUrl`, baixado com teto de 15 MB e convertido
  no mesmo `answerKeyBuffer` do upload. Quando não há gabarito enviado, liga a
  busca externa (`answerKeyLookup`).
- `rate-limit.ts`: a cota `ai-heavy` (20/min) cobre `/api/pdfs/*`, incluindo a
  inspeção, em vez de deixar `inspect-url` apenas no teto global.
- `repositories/contracts.ts` e `repositories/postgres.ts`: o commit de rascunhos
  carrega `answerKeyLookup`. Gabarito localizado automaticamente **não** é
  gravado como `answer_key`: entra como `ai_inferred` e só pontua após
  aprovação humana na curadoria, com aviso de inferência.
- `PdfAndScraperView.tsx`: fila de provas em que **cada prova tem o próprio
  gabarito opcional** (nenhum, PDF, URL ou sequência digitada) — o gabarito nunca
  é compartilhado entre provas da fila. Campo de link com "Analisar link" e
  "Adicionar à fila"; badge de gabarito (`provided`/`lookup`/`inferred`);
  `annulledCount` acumulado e exibido; extração habilitada com fila ou link.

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
inclusive IPv4 mapeado em IPv6 hexadecimal e na forma longa), credenciais na
URL, protocolos não HTTP, redirect para IP interno, DNS que resolve para IP
privado, HTML com 200, corpo que não é PDF com `content-type` correto, teto de
tamanho (por `content-length` e por streaming), excesso de redirects e
cancelamento. Corrigidos no caminho: IPv6 literal chega de `URL.hostname` com
colchetes e não era reconhecido por `isIP`; `AbortSignal` já abortado não
disparava o listener e deixava a requisição partir; corpo lento vazava socket;
mensagens de erro não repassam texto do `undici` (host/porta da rede interna).
Gabarito localizado automaticamente é tratado como inferência na curadoria, não
como gabarito oficial.

## Limitações declaradas

- Sem OCR. PDF escaneado é recusado com mensagem explícita
  ("provavelmente é uma página escaneada sem OCR"), conforme decisão de adiar
  o Tesseract.
- O classificador Certo/Errado exige sequência longa (≥40 itens em ordem) para
  não confundir artigo que cita "julgue" com caderno de prova; prova
  Certo/Errado muito curta pode ser recusada.
- IFSP Q19 tem defeito no PDF original (duas `d)`, nenhuma `c)`); o gate de
  alternativa repetida ainda não foi implementado.
- A busca de gabarito externo depende de um provedor de IA disponível; sem
  provedor ela degrada para inferência marcada, sem bloquear a extração.
- `db-schema-drift`, `gamification-migration` e `practice-retake-migration`
  falham nesta máquina por ausência de Postgres/PGlite — confirmado como
  pré-existente por `git stash` no commit base.
