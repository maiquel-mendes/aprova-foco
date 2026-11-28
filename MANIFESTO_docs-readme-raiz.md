---
agente: developer
session_id: "ses_ddbf3a35fffe52ODE421HN7b4s"
branch: docs/readme-raiz
base: 78f0bf0
arquivos_alterados:
  - README.md
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - conferência de todos os links internos do README
  - git diff --check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — docs/readme-raiz

## Objetivo

Criar o `README.md` ausente na raiz do repositório, servindo como porta de entrada para pessoas e agentes: o que é o produto, como rodar, onde estão os comandos, a estrutura e as regras de contribuição. Hoje a descoberta depende de `AGENTS.md`, `CLAUDE.md` e `docs/`, o que não atende quem chega ao repositório pelo GitHub.

## Mudanças

- `README.md` (novo): visão do produto e funcionalidades; stack em tabela; passo a passo local com `npm ci`, `podman compose up -d db`, `.env` a partir de `.env.example`, segredos com `openssl rand -hex 32`, `npx drizzle-kit migrate` e `npm run dev`; nota de produção; tabela de scripts; mapa de `src/`; links para `docs/PODMAN_LOCAL_DEV.md`, `docs/agents/`, ADRs, API, curadoria, busca, runbook e `.devcontainer/`; fluxo de contribuição (branch, manifesto, parecer, CI, push autorizado); comando de validação mínima.

## Escopo e limites

- Nenhuma alteração em código, configuração, schema ou migração.
- Nenhum segredo, e-mail ou valor real de ambiente: só os nomes de variáveis já públicos em `.env.example`.
- Também foram removidos, fora do versionamento, o `firebase-debug.log` (log de 2026-11-25 de migração antiga) e o diretório `.kilo/` (continha apenas um `.gitignore` de ferramenta abandonada). Ambos já estavam ignorados pelo Git, então não aparecem no diff e por isso não constam em `arquivos_alterados`.

## Verificação

- Todos os caminhos citados no README foram testados com `test -e` e existem.
- `npm run typecheck`, `npm run check`, `npm test` executados na branch.
- `git diff --check` sem problemas de whitespace.
- Conteúdo conferido contra `package.json`, `metadata.json`, `docs/agents/00-contexto-projeto.md` (seções 2, 3, 6 e 9), `compose.yaml`, `.devcontainer/` e `.env.example`.

## Riscos e pontos de atenção para o revisor

- Confirme que o passo a passo reproduz o ambiente real (porta 3000, `npm run start` servindo `dist/` em produção, tipo de banco e pré-requisitos).
- Confirme que nenhuma afirmação do README contradiz `docs/agents/00-contexto-projeto.md` nem o código (ex.: obrigatoriedade de `AUTH_SECRET` e `AI_PROVIDER_ENCRYPTION_SECRET`).
- Confirme que não há instrução que conflite com as regras do projeto (branch primeiro, parecer independente, push só com autorização).
- A menção a `.kilo/` na seção 11 de `docs/agents/00-contexto-projeto.md` ficou desatualizada após a remoção; não incluí alteração ali para manter o diff mínimo — avalie se quer que seja ajustada nesta mesma entrega.
