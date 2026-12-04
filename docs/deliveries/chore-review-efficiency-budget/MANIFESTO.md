---
agente: developer
branch: chore/review-efficiency-budget
base: main
arquivos_alterados:
  - .opencode/agents/review.md
  - docs/agents/06-review.md
verificacoes_executadas:
  - npm run typecheck
  - npm run check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — chore/review-efficiency-budget

## Objetivo

Reduzir custo e latência do revisor independente sem reduzir a cobertura do diff.

## Mudanças

### `docs/agents/06-review.md`

- Novo Passo 0 com orçamento-alvo de leitura por tipo de diff (docs, código, schema).
- Regras: confirmar com `rg`/`wc -l`/`git grep` antes de abrir arquivo; uma leitura por
  arquivo por rodada; agrupar chamadas de leitura em rodadas paralelas; não usar
  `;`/`&&`/`|`/`>`.
- Exceder o alvo exige justificativa no parecer; orçamento esgotado sem cobertura vira
  `PENDENTE`, nunca aprovação no escuro.
- Passo 5 passa a exigir o "Custo da revisão" (leituras do diff, de apoio e rodadas de
  ferramenta).
- §7 passa a usar o SHA do parecer anterior para re-revisão incremental.
- §8 fixa o modelo no adaptador e registra a medição do projeto.

### `.opencode/agents/review.md`

- `model: opencode/big-pickle` (fixo, não herdado da sessão).
- Allowlist read-only por política, com denies explícitos para os vetores conhecidos de
  escrita/execução: `git branch --show-current` (sem `-D/-m/-f`), `pwd`, `ls`, `grep`,
  `git grep`, `rg`, `find`, `cat`, `head`, `tail`, `wc` e os comandos de verificação.
- Denies explícitos, avaliados depois de todos os allows (last-match-wins): `--output=`,
  `--output `, `--ext-diff`, `--textconv`, `--pre `, `--pre=`, `-exec`, `-delete`,
  `-fprint`, `-fls`, `-ok`, `--open-files-in-pager`, `git grep -O`; pipes (`|`) e
  redirecionamentos (`>`, `>>`) continuam negados.
- Instrução de batching em rodadas com chamadas `shell`/`grep` paralelas (`execute` é Code
  Mode e não expõe `shell`), proibição de separadores/pipes — que causavam 34% de erros de
  shell na sessão auditada — e orientação de não usar `pwd` para descobrir o diretório.

## Evidência da auditoria

- Sessão `ses_dbe426da9ffecJovia71lSX2x9`: 32,3 min, 106 mensagens, 542 leituras em 254
  arquivos para um diff de 8 documentos; 497 leituras fora do diff; 15/44 shells com erro.
- Histórico: `opencode/big-pickle` (18 revisões) média 6,1 min; `seaglass-alpha-free`
  (4 revisões) média 95 min.

## Verificações

- `npm run typecheck`: passou — `tsc --noEmit` sem erros.
- `npm run check`: passou (exit 0) — 324 arquivos verificados, 32 `infos` pré-existentes
  de lint/estilo, nenhum erro e nenhum fix aplicado.

## Rodada de correção

Após parecer reprovado (3 P1 e 1 P2), nesta mesma branch:

- **P1 — escrita via allowlist.** `diff *`, `sort *` e `uniq *` foram removidos da
  allowlist: `diff --output=...`, `sort -o ...` e `uniq entrada saída` permitem escrita.
  Naquela rodada restaram `pwd`, `ls *`, `grep *` e `git grep *`; o conjunto foi
  endurecido na 2ª rodada.
- **P1 — contrato do `execute`.** O `execute` deste harness é Code Mode e não expõe
  `shell` (`Unknown tool 'shell'`); a instrução de chamar `tools.shell` dentro do
  `execute` e a menção a `Promise.all` no `execute` foram removidas. O batching passou a
  ser "várias chamadas `shell`/`grep` em paralelo na mesma rodada".
- **P2 — mesma instrução na spec.** O Passo 0 (tabela e regra 4) e o template do Passo 5
  deixaram de falar em `execute` e passaram a falar em "rodadas de ferramenta", com a
  orientação de usar o shell nativo quando o harness separa Code Mode de shell.
- A proibição de `;`, `&&`, `|`, `>` e `>>` foi mantida em todos os textos.

### 2ª rodada (allowlist endurecida)

- **P1 — vetores de escrita/execução na allowlist.** `find -exec/-delete/-fprint/-fls`,
  `rg --pre`, `git branch -D/-m/-f`, `git diff/log/show --output` e
  `git grep --open-files-in-pager/-O` passariam pelas entradas amplas. Correção: `git
  branch` ficou restrito a `--show-current` e foram adicionados denies explícitos para
  todos esses vetores, avaliados depois dos allows.
- **P2 — `--ext-diff`/`--textconv` e lista da spec.** Essas flags executam programas
  externos e agora também estão negadas; a lista de `permissoes_sugeridas` (topo da spec)
  e o bullet de `shell` em §8 descrevem exatamente o que é permitido e o que é negado.
- Mantidos os denies de pipe e redirecionamento; `pwd` continua na allowlist, mas a
  instrução passou a dizer que o shell já roda na raiz do repositório.

## Limitações declaradas

- O orçamento é um alvo, não um limite rígido: excedê-lo exige justificativa registrada.
- A allowlist é uma barreira de melhor esforço; a garantia definitiva de read-only é um
  sandbox de filesystem somente leitura, registrado como próximo passo.
- Nenhuma mudança em `src/**`, contrato, rota, schema ou dependência.
