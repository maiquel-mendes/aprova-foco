# Manifesto de Mudanças — feat/scraper-log-curation-batch-ux

**Branch:** `feat/scraper-log-curation-batch-ux`
**Base:** `main` (que já contém `fix/scraper-real-count-and-batch-approve`)
**Data:** 2026-11-28
**Autor:** agente developer (OpenCode)

---\n\n## Melhorias solicitadas pelo usuário

1. **Selecionar/desmarcar todas** na fila de curadoria (`QuestionReviewPanel.tsx`)
2. **Painel de log do scraper** nas buscas das fontes: mostra encontradas vs inseridas por fonte (`PdfAndScraperView.tsx`)
3. **Registro de coletas minimalista com paginação** (`PdfAndScraperView.tsx`)

---\n\n## Arquivos alterados

| Arquivo | Mudança | Motivo |
|---------|---------|--------|
| `src/components/QuestionReviewPanel.tsx` | `toggleSelectAll()` + botão "Selecionar Todas"/"Desmarcar Todas" no cabeçalho | Permite selecionar/deselecionar todo o lote de uma vez |
| `src/components/PdfAndScraperView.tsx` | Novo estado `scrapeLog` (found vs inserted por fonte), painel "Log da Última Coleta" com tabela por portal | Transparência sobre quantas foram encontradas vs realmente inseridas |
| `src/components/PdfAndScraperView.tsx` | Histórico de coletas com `colSpan` corrigido, coluna de data e paginação (10 por página, Anterior/Próxima) | Lista mais compacta e navegável |

---\n\n## Verificações realizadas

- `npx tsc --noEmit`: **zero erros** (strict mode mantido)
- `npx biome check`: **passou** (sem erros nos arquivos alterados)

---\n\n## Intenção de merge

Merge `--no-ff` na `main` após parecer `APROVADO` do agente revisor (06-review), cobrindo 100% do diff.

---\n\n*Este manifesto não é um relatório de revisão. A revisão independente é de responsabilidade do agente revisor (read-only, sem editar arquivos).*