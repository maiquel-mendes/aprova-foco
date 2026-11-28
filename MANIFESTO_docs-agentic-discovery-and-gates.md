---
agente: developer
session_id: "ses_ddd5c6a27ffeEr8KOJ63x7P1jZ"
branch: docs/agentic-discovery-and-gates
base: af5dea1
arquivos_alterados:
  - AGENTS.md
  - .claude/agents/arquiteto.md
  - .claude/agents/design.md
  - .claude/agents/developer.md
  - .claude/agents/review.md
  - .claude/agents/security.md
  - .claude/agents/testing.md
  - .claude/agents/versionamento.md
  - CLAUDE.md
  - docs/agents/00-contexto-projeto.md
  - docs/agents/README.md
  - .github/workflows/ci.yml
  - .husky/pre-commit
  - .husky/pre-push
  - .opencode/agents/arquiteto.md
  - .opencode/agents/design.md
  - .opencode/agents/developer.md
  - .opencode/agents/review.md
  - .opencode/agents/security.md
  - .opencode/agents/testing.md
  - .opencode/agents/versionamento.md
  - opencode.jsonc
  - package.json
  - scripts/agentic-gate.mjs
  - tests/helpers/test-db.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — docs/agentic-discovery-and-gates

## Objetivo

Tornar as specs de `docs/agents/` automaticamente descobertas por qualquer harness e transformar as regras de orquestração em gates executáveis, sem duplicar conteúdo nos adaptadores.

## Camadas entregues

1. **Descoberta:** `AGENTS.md` (entrada automática lida por OpenCode e outros harnesses), `CLAUDE.md` (ponte para Claude Code) e `opencode.jsonc` carregando `00-contexto-projeto.md`.
2. **Papéis reais:** sete subagentes em `.opencode/agents/` e sete adaptadores em `.claude/agents/`. Cada corpo apenas manda ler a spec correspondente. O revisor nega `edit` e restringe `shell` a comandos de leitura, com regras finais que bloqueiam pipes e redirecionamento.
3. **Enforcement:** `scripts/agentic-gate.mjs` com os modos `branch`, `invariants`, `manifesto` e `review`; script `agent:check` no `package.json`; ligação em `pre-commit`, `pre-push` e no CI.
4. **Anti-drift:** o gate exige specs, adaptadores, versão do `package.json`, ADRs indexados, journal/snapshot do Drizzle e consistência entre manifesto, parecer e `git diff`. `tests/helpers/test-db.ts` passou a derivar as migrações do `_journal.json` em vez de uma lista hardcoded que já havia divergido.

## Base declarada

`base: af5dea1` — ponta da branch de scraper que contém a regeneração das migrações órfãs. A `main` local ainda não incorporou esse commit e, por isso, o gate de invariantes falharia se comparasse cegamente com `main`. O manifesto declara o ref explicitamente e o gate valida que ele existe.

## Riscos e pontos de atenção para o revisor

- `npm test`: 182 testes passam e **4 falham em `tests/server/ai-providers.test.ts`**. São falhas pré-existentes na própria `main`: os testes exigem opt-in em `AI_PROVIDER_LOCAL_BASE_URLS` para loopback, enquanto o commit `c415176` passou a aceitar loopback com caminho de API seguro. Não alterei essa política de segurança sem decisão do operador.
- O gate usa um subconjunto simples de YAML (sem dependências novas); verifique o parsing de listas e a sanitização do nome da branch (`/` → `-`) nos artefatos.
- Regras de permissão do OpenCode V2 são ordinais (última regra prevalece); conferir em especial o bloqueio de escrita do revisor e as exceções de `shell`.
- Nenhuma push, tag ou merge foi realizado.

## Verificação pendente

`npm run agent:check` será executado após o parecer do revisor independente; o campo `verificacoes_executadas` será atualizado se necessário.
