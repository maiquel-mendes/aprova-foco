# 0014 — Artefatos de entrega em `docs/deliveries/<branch>/`

- **Status:** Aceito
- **Data:** 2026-11-28
- **Relacionados:** `../agents/README.md`, `../agents/06-review.md`, `../agents/07-versionamento.md`, `../../scripts/agentic-gate.mjs`

## Contexto

Cada entrega do AprovaFoco produz um manifesto (declaração do autor, comparada com o `git diff` real) e um parecer independente (com veredito por arquivo). Juntos, eles permitem ao gate `npm run agent:check` barrar entrega sem revisão, com autoaprovação ou com arquivo fora do inventário.

O gate resolvia os dois arquivos pelo nome na raiz, com o nome da branch achatado por `artifactName()` (`/` trocado por `-`). Com o tempo, a raiz acumulou 14 artefatos versionados — 8 manifestos e 6 pareceres —, um par por entrega, incluindo branches já mescladas. A raiz é a primeira impressão do projeto e passou a misturar código, configuração e registro histórico de processo. Os artefatos não podem ser apagados: são a prova auditável do processo e o gate depende deles enquanto a branch existe.

Agentes e branches usam nomes com barra (`docs/readme-raiz`, `ci/update-actions-to-v7`), então o diretório de destino precisa de uma regra de slug que não crie aninhamento ambíguo.

## Decisão

1. **Caminho canônico:** `docs/deliveries/<slug>/MANIFESTO.md` e `docs/deliveries/<slug>/REVIEW.md`, com `slug = branch.replaceAll('/', '-')`.
2. **Nomes fixos** dentro do diretório da entrega. O diretório identifica a branch; não se repete o nome do artefato.
3. **Raiz limpa:** nenhum manifesto ou parecer de entrega na raiz. O gate passa a rejeitar esses arquivos na raiz como invariante.
4. **Gate:** resolve os artefatos pelo diretório derivado da branch, mantendo as garantias atuais — declarado == diff, parecer `APROVADO`, `revisor != autor` e artefatos fora do inventário de arquivos alterados. O alvo no CI continua vindo de `GITHUB_HEAD_REF`/`GITHUB_REF_NAME`.
5. **Migração única:** os 14 arquivos existentes são movidos com `git mv`, sem edição de conteúdo, em uma só entrega junto com a mudança do gate e das specs. Isso preserva o histórico (`R100`) e evita janelas em que o gate e os arquivos apontam para lugares diferentes.
6. **Imutabilidade:** os artefatos de uma entrega não são editados depois do merge. Correções de processo viram nova entrega/novo artefato, nunca reescrita do registro.
7. **Exceção histórica:** duas entregas antigas têm manifesto sem parecer (`feat/scraper-log-curation-batch-ux` e `fix/scraper-real-count-and-batch-approve`). Elas são preservadas como estão; não se inventa parecer retroativo.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Manter na raiz | Não resolve a poluição e mantém a raiz como mistura de código e registro de processo. |
| Apagar os artefatos após o merge | Perde a rastreabilidade auditável e quebra o gate enquanto a branch existir. |
| `docs/deliveries/<branch literal>/` | Cria aninhamento (`docs/deliveries/docs/readme-raiz/`) e conflita com a leitura de “entrega por branch”. |
| Nomes atuais preservados dentro da pasta | Repetir o nome da branch no arquivo dentro da pasta (`docs/deliveries/docs-readme-raiz/...`) é redundante e exige regex mais frouxa no gate. |
| Arquivar por data (`docs/deliveries/2026-11-28/...`) | Perde o vínculo direto com a branch e exige índice paralelo. |
| Uma migração por branch histórica | Multiplica revisões para uma mudança mecânica e cria estados intermediários quebrados. |

## Consequências

- A raiz versionada passa a conter só código, configuração e documentação de entrada; os 14 artefatos vão para `docs/deliveries/` com histórico preservado.
- O gate fica mais estrito: caminho exato e invariante que proíbe artefatos na raiz. Não há compatibilidade com o layout antigo.
- Specs, `AGENTS.md`, `CLAUDE.md` e `README.md` precisam citar o novo caminho na mesma entrega; o CI não muda, porque deriva o diretório da branch.
- Branches abertas com artefatos na raiz precisam ser rebaseadas e mover seus artefatos. Por isso a `docs/readme-raiz`, única branch pendente, foi mesclada **antes** da migração.
- Colisão de slug (`docs/a-b` e `docs-a/b`) continua possível, como já ocorria com o nome achatado; fica documentada em `../deliveries/README.md`.
- O parecer de uma entrega passa a viver ao lado do manifesto, e não mais na raiz; a revisão continua read-only e independente.

## Estado de implementação

Implementado na branch `chore/deliveries-folder`: 14 `git mv` sem alteração de conteúdo, `scripts/agentic-gate.mjs`, specs e README, esta ADR e o par de artefatos da própria migração. Revisado por revisor independente (`docs/deliveries/chore-deliveries-folder/REVIEW.md`, `resultado: APROVADO`) e mesclado na `main` via merge `--no-ff`. O plano detalhado está em `plans/reorganizacao-artefatos-entrega.md` (local, fora do versionamento).
