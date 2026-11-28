# Manifesto de Mudanças — feat/scraper-log-curation-batch-ux

**Branch:** `feat/scraper-log-curation-batch-ux`
**Base:** `main` (que já contém `fix/scraper-real-count-and-batch-approve`)
**Data:** 2026-11-28
**Autor:** agente developer (OpenCode)

---\n\n## Melhorias solicitadas pelo usuário

1. **Selecionar/desmarcar todas** na fila de curadoria (`QuestionReviewPanel.tsx`)
2. **Painel de log do scraper** nas buscas das fontes: mostra encontradas vs inseridas por fonte (`PdfAndScraperView.tsx`)
3. **Registro de coletas minimalista com paginação** (`PdfAndScraperView.tsx`)
4. **Batch aprove end-to-end:** quando aprovar em lote uma questão cuja resposta foi inferida pela IA e ainda não aprovada, o backend aprova primeiro a resposta e depois a questão (`src/server/routes/v1.ts`)
5. **Cadastrar novas fontes oficiais:** tabela `scrape_sources` no banco + rotas `/api/v1/scraper/sources` (GET/POST/DELETE) + UI de cadastro com padrão de UI consistente (card slate, campos em coluna unica com w-full, labels acima dos campos, focus ring azul, botoes alinhados a direita) (`PdfAndScraperView.tsx`)
6. **Buscar novas fontes com IA:** rota `/api/v1/scraper/search-sources` usando o provedor de IA para sugerir portais oficiais de concursos (`src/server/routes/v1.ts`)

---\n\n## Arquivos alterados

| Arquivo | Mudança | Motivo |
|---------|---------|--------|
| `src/components/QuestionReviewPanel.tsx` | `toggleSelectAll()` + botão "Selecionar Todas"/"Desmarcar Todas" no cabeçalho | Permite selecionar/deselecionar todo o lote de uma vez |
| `src/components/PdfAndScraperView.tsx` | Novo estado `scrapeLog`, painel "Log da Última Coleta", histórico paginado, UI cadastro de fonte e busca de fontes por IA | Transparência, lista compacta, fontes customizadas e descoberta via IA |
| `src/server/routes/v1.ts` | Batch aprove responde a resposta não aprovada; rotas de fontes (list/create/delete/search-sources) | Corrige erro "Resposta inferida precisa ser aprovada"; expõe fontes oficiais |
| `src/server/repositories/postgres.ts` | `pgListScrapeSources`, `pgCreateScrapeSource`, `pgDeleteScrapeSource` + tabela `scrape_sources` no schema | Persistência de fontes oficiais no banco |
| `src/server/db/schema.ts` | Tabela `scrape_sources` (id, userId, sourceName, sourceUrl, board, career, description, isCustom, timestamps) | Fonte oficial cadastrada pelo admin, classificação board/career |
| `src/server/app.ts` | Removida rota hardcoded `/api/scraper/sources` com presets fixos | Fontes agora vêm do banco |
| `src/repositories/contracts.ts` | `IScraperRepository`: `listSources`, `createSource`, `deleteSource` | Contrato do repositório |
| `src/repositories/postgres/PostgresRepository.ts` | Adapter cliente chama rotas `/api/v1/scraper/sources` | Consumo do frontend |
| `src/server/repositories/PostgresRepository.ts` | Adapter servidor expõe `scraper.listSources/createSource/deleteSource` | Ligação servidor-rotas |

---\n\n## Verificações realizadas

- `npx tsc --noEmit`: **zero erros** (strict mode mantido)
- `npx biome check`: **passou** (sem erros nos arquivos alterados)

---\n\n## Intenção de merge

Merge `--no-ff` na `main` após parecer `APROVADO` do agente revisor (06-review), cobrindo 100% do diff.

---\n\n*Este manifesto não é um relatório de revisão. A revisão independente é de responsabilidade do agente revisor (read-only, sem editar arquivos).*
