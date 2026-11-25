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

## 4. Protocolo de entrega — manifesto de mudanças

Ao concluir, **todo agente que alterou arquivos** emite o manifesto abaixo. Ele é a entrada obrigatória do revisor, que o compara com o `git diff` real.

```yaml
agente: developer              # identidade do autor
session_id: "<id da sessão>"
branch: docs/ai-agents-specs   # branch de trabalho — nunca main
arquivos_alterados:
  - path: src/server/routes/v1.ts
    intencao: "Adicionar endpoint de exportação de backup"
    riscos:
      - "Rota sensível sem requireRole"
    testes_relacionados:
      - src/server/routes/v1.test.ts
  - path: src/repositories/contracts.ts
    intencao: "Ampliar IAppRepositories com novo método"
    riscos:
      - "Requer contrato, rota /api/v1 e adaptador Postgres alinhados"
verificacoes_executadas:
  - "npm run typecheck"
  - "npm run check"
  - "npm test"
  - "npm run build"
backend_afetado: postgres
delegado_para_revisao: review
```

**Validação pelo revisor:**

- `git status --short`, `git diff <base>..HEAD --name-only`, `git diff <base>..HEAD --stat`, `git log --oneline <base>..HEAD` e, se aplicável, `git diff --cached` (com `<base>` = `main`).
- Todo arquivo listado no manifesto existe no diff `main..HEAD` da branch; todo arquivo nesse diff está no manifesto.
- Divergência → **rejeição da entrega**, não revisão parcial.
- Arquivos untracked relevantes (ex.: novo teste, novo workflow de CI) também entram no inventário.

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

## 8. Conversão futura para configuração de ferramenta

Os blocos de permissões sugeridas usam apenas conceitos comuns: `leitura`, `escrita`, `shell`, `subagentes`, `web`. Quando quiser transformar uma spec em agente real, mapeie para o formato da ferramenta — por exemplo, em OpenCode V2 um arquivo `.opencode/agents/revisor.md` usaria frontmatter com `description`, `mode: subagent` e regras de `permissions` negando `edit` e demais permissões de escrita, mantendo `shell` apenas para comandos de leitura (`git status/diff/log/show`, `rg`, `cat`, `find`, typecheck, testes), conforme `06-review.md`; em Kilo Code, um modo customizado equivalente. **Nenhum desses arquivos de configuração faz parte desta especificação** — ela permanece tool-agnóstica por decisão.
