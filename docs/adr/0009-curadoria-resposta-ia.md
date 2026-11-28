# 0009 — Curadoria editorial e autoridade da resposta

- Status: **Supersetado por [0011](./0011-curadoria-propria-autoria.md)** — somente o item 3; os demais permanecem em vigor.
- Data: 2026-11-27
- Relacionados: [0004](./0004-provedores-ia-e-fallback.md), [0005](./0005-chaves-provedores-criptografadas.md), `../question-curation.md`, `../data-model.md`

## Contexto

A extração de PDFs e portais passou a produzir questões em escala. Três situações precisavam de regras explícitas: (1) gabarito nem sempre é enviado; (2) quando é enviado, a IA pode divergir dele; (3) um PDF de doutrina gera itens de estudo, que não são prova oficial. Sem essas regras, uma resposta inferida sem conferência entrava em simulado e XP como se fosse gabarito oficial, e o aluno via rótulo "IA" — o que corrói a confiança no material.

## Decisão

1. **Gabarito opcional e prevalecente**: quando enviado, o gabarito sempre sobrescreve a resposta inferida. A inferência é preservada em `ai_suggestion` e a divergência gera `AI_DIVERGENCE`.
2. **Resposta inferida só vale após aprovação humana**: `answer_origin='ai_inferred'` pontua somente com `answer_approved_by` preenchido e `status='approved'`. Itens legados com `answer_origin` nulo continuam pontuando.
3. **Revisor independente**: o autor do item **e** o autor do lote não podem aprovar, rejeitar ou arquivar a própria questão (`assertIndependentReviewer`). Toda decisão grava `question_reviews` e `question_revisions` com versionamento monotônico.
4. **Rótulos ao aluno**: `Prova oficial · gabarito`, `Prova oficial · resposta validada` e `Fonte de estudo · Doutrina`. A origem `doctrine` usa `source_kind='estudo'`; metadados internos de IA nunca aparecem na UI.
5. **Dedupe por chave canônica**: `canonical_key` = SHA-256 do enunciado normalizado + opções ordenadas, com índice único parcial. Reenvio do mesmo arquivo reaproveita lote por `idempotency_key`.
6. **Fila de curadoria**: rotas admin/editor listam itens em `draft`/`needs_key`/`in_review`, aprovam resposta, decidem revisão, decidem duplicatas e consultam histórico; um painel mínimo na área editorial expõe essas ações.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Aceitar resposta da IA sem revisão | Risco de erro silencioso em XP e ranking, sem trilha de auditoria. |
| Exibir "gerado por IA" ao aluno | Transparência mal calibrada: o aluno avalia a autoridade do enunciado, não o mecanismo de extração. |
| Dedupe por `code` | Códigos mudam entre lotes; texto + opções é estável. |
| Revisão pelo próprio autor | Conflito de interesse e nenhuma verificação independente. |

## Consequências

- Itens recém-importados entram `in_review` e **não** aparecem em simulados, XP nem pacote offline até aprovação.
- A divergência de gabarito vira aviso explícito na fila, mas o gabarito continua prevalecendo no `correct_option`.
- O autor vê "0 questões inseridas" ao reenviar o mesmo lote; isso é idempotência, não falha.
- Revisões e duplicatas são decisões humanas registradas; não há merge automático de questões.

## Segurança

- Rotas exigem sessão e papel `admin`/`editor`; a checagem de independência usa o autor do item **e** do lote.
- Notas de revisão são limitadas a 400 caracteres e nunca recebem segredos; payloads brutos ficam em `question_raw_items` sem chaves de provedores.
- Exclusão é lógica (`archived`), preservando tentativas, auditoria e histórico.

## Verificação de aceite

- Teste de rota: autor recebe 400 ao tentar aprovar própria resposta; revisor independente recebe 200 e gera auditoria.
- Teste puro: gabarito prevalece sobre a sugestão; `NO_ANSWER_KEY`, `LOW_CONFIDENCE` e `AI_DIVERGENCE` são emitidos conforme o caso.
- Rótulo de doutrina nunca contém "IA".
- `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `git diff --check` verdes.
