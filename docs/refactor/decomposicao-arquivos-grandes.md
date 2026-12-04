# Plano — decomposição de arquivos grandes

- **Status:** Proposto
- **Data:** 2026-12-04
- **Relacionados:** [contexto do projeto](../agents/00-contexto-projeto.md) §3, [ADR-0001](../adr/0001-backend-unico-better-auth.md), [ADR-0018](../adr/0018-security-hardening.md), [ADR-0022](../adr/0022-resiliencia-coleta-oficial-ia.md)

---

## Contexto

Dois arquivos concentram responsabilidades demais e aparecem no mapa de acoplamento do
`00-contexto-projeto.md`:

| Arquivo | Linhas | Responsabilidades atuais |
|---|---|---|
| `src/server/repositories/postgres.ts` | ~2918 | 48 funções `pg*`: usuários/perfis, questões e escala, PDF, scraper, simulados, analytics/schedules/backup, comunidade, finders por id e CRUD de provedores de IA. Curadoria e jogos já vivem em módulos próprios |
| `src/components/PdfAndScraperView.tsx` | ~2402 | fila de provas, gabarito por prova (PDF/URL/texto), extração, prévia editável, curadoria de rascunho, scraper e logs |

O padrão já existe no repositório: `src/server/pdf/` separa geometria, leitura, gabarito,
classificação e download; `src/server/gamification/` separa regra de jogo, economia e
avaliação. O objetivo é aplicar o mesmo recorte sem mudar comportamento.

## Princípios

1. **Sem mudança de comportamento.** Refatoração pura: contrato, rotas e schema permanecem.
2. **Uma entrega por arquivo.** `postgres.ts` e `PdfAndScraperView.tsx` não são decompostos na mesma branch.
3. **Teste antes de mover.** Nenhum bloco é extraído sem cobertura que o caracterize.
4. **Revisão independente obrigatória.** Cada etapa emite manifesto e parecer próprios.
5. **Sem arquivo novo acima de ~300 linhas** e sem duplicação de regra já existente.

## Etapa 1 — `src/server/repositories/postgres.ts`

### Recorte proposto (por domínio)

```
src/server/repositories/postgres/
├── users.ts            # perfil, preferências, perfis de estudo, workspace sync e admin de usuários
├── questions.ts        # CRUD, filtros, offline pack, tentativas e bookmark
├── finders.ts          # buscas por id (usuário, questão, simulado e PDF)
├── pdf-imports.ts      # histórico, commit e exclusão de importação
├── scraper.ts          # fontes, jobs e histórico
├── mock-exams.ts       # montagem, submissão e correção
├── analytics.ts        # analytics, schedules e backup
├── community.ts        # fórum e chat
└── providers.ts        # CRUD de provedores de IA e último teste (~176 linhas)
```

O arquivo `postgres.ts` passa a ser um **agregador fino** que compõe os módulos e
mantém a assinatura pública usada por `src/server/repositories/PostgresRepository.ts`.

Curadoria (`question-curation.ts`) e jogos/gamificação (`card-game-runs.ts`,
`trilha-runs.ts`, `memory-runs.ts`, `game-xp.ts`, `game-pool-query.ts`) já estão fora de
`postgres.ts` e não entram neste recorte. Os dois exports não-`pg*` de `postgres.ts`
(`addXpAndCheckStreak` e `initStarterWorkspaceForUser`) migram para `game-xp.ts` e
`users.ts`, respectivamente, ou permanecem no agregador se a etapa de composição exigir.

### Etapas internas

1. **Caracterização.** Garantir que as suítes existentes (curadoria, questões/escala,
   simulados, gamificação, jogos, HTTP/WS) cubram cada grupo antes de mover.
2. **Extrair funções puras** (normalização, mapeamento de linha, validação de payload)
   para módulos sem acesso a `pg`.
3. **Extrair grupos de `pg*`** um por vez, mantendo a transação e o advisory lock no
   módulo dono da regra.
4. **Agregador.** Reduzir `postgres.ts` a imports e composição.

## Etapa 2 — `src/components/PdfAndScraperView.tsx`

### Recorte proposto

```
src/components/pdf/
├── PdfQueuePanel.tsx       # fila de provas e gabarito por prova
├── PdfPreviewPanel.tsx     # prévia consolidada e progresso
├── PdfQuestionEditor.tsx   # edição em lote via QuestionFormModal (modo rascunho)
├── PdfSourceInput.tsx      # upload, URL de prova e URL/texto de gabarito
├── usePdfExtraction.ts     # estado da extração, chamadas e erros
└── pdf-view-model.ts       # normalização e helpers puros
```

`PdfAndScraperView.tsx` mantém a orquestração da tela e delega os blocos acima.
A área de scraper pode ser extraída em uma segunda etapa (`ScraperPanel.tsx`).

## Critérios de aceite

- [ ] `npm run typecheck`, `npm run check`, `npm test` e `npm run agent:check` verdes.
- [ ] Nenhuma mudança de contrato em `src/repositories/contracts.ts` ou `contracts/games.ts`.
- [ ] Nenhuma mudança de rota `/api/v1/*` nem de schema Drizzle.
- [ ] Nenhum arquivo novo acima de ~300 linhas.
- [ ] Cada etapa com manifesto e parecer independente.
- [ ] `postgres.ts` e `PdfAndScraperView.tsx` reduzidos a orquestração.

## Riscos

- **Transações e locks.** Mover `pg*` pode quebrar a atomicidade; o módulo de destino
  deve receber a transação, não abrir uma nova.
- **Testes acoplados a caminho.** Suítes que importam funções internas precisam ser
  ajustadas para o novo módulo, sem perder a asserção.
- **Regressão visual.** A extração de componentes de PDF deve preservar estados de
  loading/erro/vazio, dark mode e responsividade.
- **Escopo.** Este plano não inclui reescrever a UI nem trocar bibliotecas.

## Fora de escopo

- Alterar a arquitetura de dados ou introduzir novo driver.
- Migrar estilos ou componentes visuais.
- Refatorar `QuestionBankView.tsx`, `DashboardView.tsx` ou `v1.ts` neste ciclo.

## Ordem de execução sugerida

1. Etapa 1 — `postgres.ts` (maior ganho estrutural, cobertura já existente).
2. Etapa 2 — `PdfAndScraperView.tsx`.
3. Reavaliar `QuestionBankView.tsx` e `DashboardView.tsx` com o mesmo método.
