# Manifesto de Mudanças — fix/scraper-real-count-and-batch-approve

**Branch:** `fix/scraper-real-count-and-batch-approve`
**Base:** `main`
**Data:** 2026-11-28
**Autor:** agente developer (OpenCode)

---

## Problemas relatados

1. **Contagem enganosa**: O scraper diz que "encontrou 20 questões" mas a curadoria não mostra as 20. Além disso, a contagem soma questões que ainda não foram aprovadas (ainda estão em `status: 'in_review'`).
2. **Curadoria em lote**: Quando há várias questões na fila de curadoria, não há como aprovar em lote — só individual.

---

## Causa raiz (problema 1)

- O frontend em `handleRunScraper` somava `result.questions.length` (todas as questões **retornadas** pelo scraper), não as **efetivamente inseridas** no banco.
- O backend `pgSaveScrapedQuestions` usava `.onConflictDoNothing()` e `if (!batch.reused)`, então questões duplicadas/reexecutadas são **silenciosamente descartadas**, mas o frontend ainda contava todas.
- O `scrapeJobsTable.questionsImported` registrava `items.length` (total retornado) em vez de `insertedQuestions.length` (total realmente inserido).

---

## Arquivos alterados

| Arquivo | Mudança | Motivo |
|---------|---------|--------|
| `src/components/PdfAndScraperView.tsx` | Soma `saved.insertedCount` (de `saveScraped`) em vez de `result.questions.length`; exibe o total realmente inserido | A contagem agora reflete o que entrou no banco, não o que o scraper retornou |
| `src/server/repositories/postgres.ts` | `questionsImported: items.length` → `questionsImported: insertedQuestions.length` | O histórico do scraper agora registra o que foi efetivamente importado |
| `src/components/QuestionReviewPanel.tsx` | Checkbox por item, botões "Aprovar selecionadas"/"Rejeitar selecionadas" quando há itens selecionados | Permite aprovação/rejeição em lote na fila de curadoria |
| `src/server/routes/v1.ts` | Novo endpoint `POST /api/v1/questions/review/batch` (aprova/rejeita até 50 questões por lote) | Backend para a seleção em lote |

---

## Riscos

- **Baixo.** Nenhuma mudança em auth, banco de dados (schema), migrações, ou outras features.
- O batch máximo é 50 questões por requisição.
- Cada decisão do batch chama `pgDecideQuestionReview` com lock otimista de versão, preservando a integridade da curadoria.
- Questões com `answerOrigin === 'ai_inferred'` sem `answerApprovedBy` continuam bloqueadas de aprovação direta (regra existente mantida).

---

## Verificações realizadas

- `npx tsc --noEmit`: **zero erros** (strict mode mantido)
- `npx biome check`: **passou** (sem erros nos arquivos alterados)

---

## Intenção de merge

Merge `--no-ff` na `main` **após** parecer `APROVADO` do agente revisor (06-review), cobrindo 100% do diff.

---

*Este manifesto não é um relatório de revisão. A revisão independente é de responsabilidade do agente revisor (read-only, sem editar arquivos).*
