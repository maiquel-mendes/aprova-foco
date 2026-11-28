# Especificações dos Agentes de IA — AprovaFoco

Este diretório contém as especificações **canônicas**, em português e independentes de ferramenta, dos agentes de IA que apoiam o desenvolvimento do AprovaFoco. Elas podem ser implementadas em OpenCode, Kilo Code, Claude Code, Cursor ou qualquer outro harness: cada documento traz um bloco de **permissões sugeridas** que facilita essa conversão, mas nenhum deles exige uma ferramenta específica.

> **Leia primeiro:** [`00-contexto-projeto.md`](./00-contexto-projeto.md). Ele é a única fonte de verdade sobre stack, estrutura, contratos, comandos, lacunas conhecidas e invariantes. Os demais documentos referenciam esse arquivo em vez de repetir fatos.

---

## 1. Princípios não negociáveis

1. **Fronteira de dados.** Toda feature de domínio passa pelos contratos em `src/repositories/contracts.ts`. A UI consome `getRepositories()`, `getAuthProvider()` e `apiFetch`; nunca acessa Drizzle, IndexedDB ou `fetch` com token próprio diretamente.
2. **Backend único.** Express + Drizzle + Postgres é o único backend (ADR-0001). Uma feature só está pronta quando o contrato, a rota `/api/v1/*`, o adaptador Postgres e os testes correspondentes estão alinhados.
3. **Nenhum agente revisa o próprio código.** Todo trabalho é entregue com um manifesto e delegado ao agente revisor, em sessão separada. Autor não emite veredito sobre seu próprio diff.
4. **Revisor é somente leitura.** O agente revisor não edita, não escreve e não aplica correções. Ele reporta achados com severidade e `arquivo:linha`. Isso torna a auto-revisão impossível por construção.
5. **Cobertura integral da revisão.** O revisor revisa **todo o código editado**, não uma amostra. Cada arquivo alterado recebe um veredito explícito.
6. **Recusa por conflito de interesse.** Se o revisor tiver participado da autoria daquela sessão/branch — mesmo que apenas tenha sugerido um trecho aplicado — ele se recusa e solicita outra instância do revisor.
7. **Manifesto obrigatório.** Nenhuma entrega é considerada concluída sem o manifesto de mudanças e o parecer do revisor.
8. **Branch primeiro, merge depois.** Toda alteração é commitada em uma branch de trabalho; a `main` nunca recebe commit direto, somente merge commit após revisão aprovada e gates de verificação verdes.

---

## 2. Índice

| # | Documento | Papel | Acionar quando |
|---|---|---|---|
| 00 | [`00-contexto-projeto.md`](./00-contexto-projeto.md) | Fonte de verdade do projeto | Antes de qualquer trabalho |
| 01 | [`01-arquiteto.md`](./01-arquiteto.md) | Guardião da arquitetura e do backend único | Nova feature, mudança de contrato, decisão estrutural, ADR |
| 02 | [`02-design.md`](./02-design.md) | Padrão visual, componentes, a11y e estados de UI | Nova tela, componente, ajuste de tema/responsividade |
| 03 | [`03-developer.md`](./03-developer.md) | Implementação conforme convenções | Escrever ou alterar código de produção |
| 04 | [`04-testing.md`](./04-testing.md) | Estratégia e escrita de testes | Criar testes, decidir framework, cobrir mudança |
| 05 | [`05-security.md`](./05-security.md) | Threat model e remediação | Mudança em auth, permissão, upload, scraper, WS, prompt, secrets |
| 06 | [`06-review.md`](./06-review.md) | Revisão integral e read-only | Após qualquer edição de código ou config executável |
| 07 | [`07-versionamento.md`](./07-versionamento.md) | Commits, versão, branches, PR, CI e hooks | Commit, tag, release, pipeline, proteção de `main` |

---

## 3. Matriz de responsabilidades

| Agente | Produz código? | Pode revisar? | Revisor designado |
|---|---|---|---|
| Arquiteto | Plano/ADR; código apenas se explicitamente autorizado | ❌ Não revisa próprio plano nem código | Revisor |
| Design | Componentes/estilos | ❌ | Revisor |
| Developer | Código de produção | ❌ | Revisor |
| Testing | Testes e config de teste | ❌ | Revisor |
| Security | Plano de remediação; código só se autorizado | ❌ | Revisor |
| Review | **Nenhum** (read-only por definição) | ✅ Revisa todo mundo | Outra instância do revisor, se precisar mudar algo |
| Versionamento | Config de CI, hooks, `package.json`, CHANGELOG | ❌ | Revisor |

**Consequência prática:** o revisor nunca aparece como autor no manifesto. Se aparecer, ele se recusa e pede uma nova instância.

---

## 4. Protocolo de entrega — manifesto e parecer

Ao concluir, **todo agente que alterou arquivos** emite `docs/deliveries/<slug>/MANIFESTO.md`, com `slug` igual à branch com `/` trocado por `-`. O revisor independente emite `docs/deliveries/<slug>/REVIEW.md`, comparando o manifesto com o `git diff` real. Ambos usam frontmatter YAML machine-readable; o restante do arquivo é a explicação em pt-BR. Os dois artefatos do processo ficam fora do inventário de arquivos alterados, são imutáveis após o merge e a raiz não pode conter artefatos com os nomes antigos.

Manifesto:

```yaml
---
agente: developer
session_id: "<id da sessão>"
branch: docs/ai-agents-specs
base: main
arquivos_alterados:
  - src/server/routes/v1.ts
  - src/repositories/contracts.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run agent:check
backend_afetado: postgres
delegado_para_revisao: review
---
```

Parecer:

```yaml
---
revisor: review
autor: developer
branch: docs/ai-agents-specs
resultado: APROVADO
veredito_por_arquivo:
  - "src/server/routes/v1.ts: APROVADO"
  - "src/repositories/contracts.ts: APROVADO"
---
```

**Validação pelo gate (`npm run agent:check`):**

- `git status --short`, `git diff <base>..HEAD --name-only`, `git diff <base>..HEAD --stat` e `git log --oneline <base>..HEAD`. Por padrão `<base>` é `main`; se a branch foi cortada de outra branch ainda não integrada, declare `base: <ref>` no frontmatter (o gate valida que o ref existe) para não atribuir a esta entrega arquivos de outra. Depois do merge sem `base` declarado, o gate usa o segundo pai do merge commit.
- Todo arquivo listado no manifesto existe no diff e todo arquivo do diff está no manifesto. Divergência → **rejeição da entrega**, não revisão parcial.
- O manifesto e o parecer são lidos no diretório da entrega (`docs/deliveries/<slug>/`), não na raiz.
- Arquivos untracked relevantes (novo teste, novo workflow) também entram no inventário.
- O parecer exige `resultado: APROVADO`, veredito para **todo** arquivo do manifesto e `revisor` diferente de `autor`.

---

## 5. Regra de não auto-revisão (comum a todas as specs)

Todo documento de agente contém uma cláusula equivalente a:

> **Revisão:** não revise seu próprio código. Entregue o manifesto ao agente revisor e aguarde o parecer. Se o revisor emitir achados, você (autor) aplica as correções e emite um **novo manifesto** para uma nova rodada de revisão. Nunca autoaprove seu diff.

O revisor, por sua vez, obedece a:

> **Autoria:** você não altera arquivos. Se uma correção for necessária, descreva-a com `arquivo:linha` e severidade; outro agente a aplicará e você (ou outra instância sua, caso você tenha se tornado autor) fará a re-revisão.

---

## 6. Fluxo de orquestração recomendado

```
0. Criar branch de trabalho a partir da main
                    ↓
[Contexto] 00 → 01 Arquiteto (plano/ADR)
                    ↓
              02 Design (se houver UI)
                    ↓
              03 Developer (implementação)
                    ↓
              04 Testing (testes)
                    ↓
              05 Security (se houver superfície sensível)
                    ↓
      Commits na branch + manifesto unificado dos autores
                    ↓
        06 Review (read-only, 100% do diff main..HEAD)
                    ↓
        ┌───────────┴───────────┐
   APROVADO              BLOQUEANTE/PENDENTE
        ↓                         ↓
   07 Versionamento        autores corrigem na branch
   (PR / gates / merge            ↓
    --no-ff na main)
                          novo manifesto → nova revisão
```

**Ponto de gate:** os commits ocorrem na branch de trabalho; a `main` só recebe merge (`--no-ff`) após parecer `APROVADO` cobrindo 100% do diff `main..HEAD` da branch e gates verdes. Nunca commit direto na `main`.

---

## 7. Convenção dos documentos

Cada spec (01–07) cobre os mesmos tópicos, com numeração adaptada ao papel:

1. Identidade e permissões sugeridas
2. Objetivo
3. Quando acionar
4. Arquivos de verdade
5. Responsabilidades
6. Entregáveis (formato de saída)
7. Critérios de aceite
8. Limites e anti-padrões
9. Regra de revisão (título presente em 01–05 e 07; em `06-review.md` a regra é o próprio documento e não aparece como seção numerada)

Isso permite que qualquer ferramenta leia o documento como prompt de sistema sem perder informações.

---

## 8. Conversão para configuração de ferramenta

Os blocos de permissões sugeridas usam apenas conceitos comuns: `leitura`, `escrita`, `shell`, `subagentes`, `web`. A conversão está implementada de forma enxuta, **sem duplicar regras**:

- `AGENTS.md` na raiz — ponto de entrada automático lido por OpenCode, Codex, Claude Code, Cursor e outros harnesses; aponta para as specs.
- `CLAUDE.md` — ponte para harnesses que leem apenas esse nome.
- `opencode.jsonc` — carrega `00-contexto-projeto.md` como instrução adicional no OpenCode.
- `.opencode/agents/*.md` — papéis 01–07 como subagentes reais; o revisor nega `edit`/`write`/`patch` e limita `shell` a comandos de leitura.
- `.claude/agents/` — adaptadores equivalentes para Claude Code.

Nenhum adaptador repete o conteúdo das specs: ele apenas manda o agente ler `docs/agents/NN-*.md`. Se uma regra mudar, muda na spec — nunca no adaptador.

---

## 9. Gates de engenharia agentic

`scripts/agentic-gate.mjs` transforma as regras acima em verificações executáveis:

| Gate | Comando | O que bloqueia |
|---|---|---|
| Branch | `node scripts/agentic-gate.mjs branch` | Commit direto na `main` |
| Invariantes | `node scripts/agentic-gate.mjs invariants` | Specs ausentes, versão do `package.json` divergente, ADR não indexado, SQL órfão no Drizzle, artefato de entrega na raiz |
| Manifesto | `node scripts/agentic-gate.mjs manifesto` | Divergência entre `arquivos_alterados` e o `git diff`; manifesto ausente no diretório da entrega |
| Parecer | `node scripts/agentic-gate.mjs review` | Auto-revisão, resultado diferente de `APROVADO`, arquivo sem veredito; parecer ausente no diretório da entrega |
| Tudo | `npm run agent:check` | Invariantes, manifesto e parecer (branch gate roda no `pre-commit`) |

Os gates rodam no `pre-commit`, no `pre-push` e no CI. **Instrução é descoberta; gate é garantia**: um harness que ignore as specs não consegue burlar o merge.

No CI, o alvo dos artefatos vem de `GITHUB_HEAD_REF` em pull requests e de `GITHUB_REF_NAME` em pushes (o checkout de PR deixa `HEAD` destacado). A exempção de manifesto/parecer vale **somente em push na `main`** (`GITHUB_EVENT_NAME=push`, sem `GITHUB_HEAD_REF`): exige-se que `HEAD` seja merge commit (`HEAD^2` existe), pois os artefatos pertencem à branch mesclada e foram validados no CI do PR. PR de fork com branch de origem chamada `main` continua exigindo artefatos — falha fechado. O guardião de commit direto (`gate branch`) usa sempre o branch local do git, nunca variáveis de CI. O checkout usa `fetch-depth: 0` para que o `base` declarado no manifesto esteja disponível no histórico.
