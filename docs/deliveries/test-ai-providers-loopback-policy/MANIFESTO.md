---
agente: developer
session_id: "ses_ddd5c6a27ffeEr8KOJ63x7P1jZ"
branch: test/ai-providers-loopback-policy
base: 64845fc
arquivos_alterados:
  - .env.example
  - docs/PODMAN_LOCAL_DEV.md
  - docs/adr/README.md
  - docs/adr/0013-loopback-com-caminho-seguro.md
  - docs/agents/00-contexto-projeto.md
  - docs/agents/05-security.md
  - tests/server/ai-providers.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - node scripts/agentic-gate.mjs invariants
backend_afetado: nenhum
delegado_para_revisao: review
---

# Manifesto — test/ai-providers-loopback-policy

## Objetivo

Alinhar testes e documentação à política de `baseUrl` **atualmente vigente no código**, sem alterar o comportamento do roteador nem do validador de origem. O operador decidiu manter a política implementada no commit `c415176`.

## Mudanças

- `tests/server/ai-providers.test.ts`: quatro testes que exigiam opt-in em `AI_PROVIDER_LOCAL_BASE_URLS` agora verificam que loopback com caminho `/v1`, `/api/v1`, `/api` ou `/openai/v1` é aceito com e sem a variável. Caminho inseguro (`/chat`), IP de metadata e userinfo/query continuam rejeitados no cadastro, no roteador e na descoberta. Os mocks de `Response` são renovados entre chamadas e o cache de provedores é invalidado ao trocar a fixture.
- `docs/adr/0013-loopback-com-caminho-seguro.md`: novo ADR registra a decisão já em vigor e superseta a ADR-0006, cuja decisão permanece imutável. Índice atualizado.
- `docs/agents/00-contexto-projeto.md` e `docs/agents/05-security.md`: specs canônicas atualizadas para descrever a política vigente e apontar para a ADR-0013.
- `.env.example` e `docs/PODMAN_LOCAL_DEV.md`: a variável passa a ser descrita como opcional (dica/lista explícita), não como pré-requisito para serviços locais.

## Base declarada

`base: 64845fc` — ponta da branch `docs/agentic-discovery-and-gates`, da qual esta branch foi cortada.

## Riscos e pontos de atenção para o revisor

- Nenhuma linha de `src/server/ai/**` foi alterada: confirme que os testes de fato descrevem o comportamento corrente do validador (`isAllowedProviderBaseUrl`) e do roteador, não o contrário.
- Verifique se os testes negativos continuam cobrindo SSRF (IP privado, caminho fora da allowlist, userinfo/query) e se a troca de fixtures não introduziu falso positivo por cache.
- Confirme que a ADR-0013 não contradiz a ADR-0006 de forma silenciosa: ela deve declarar explicitamente o superset.
- `npm test`: **25/25 arquivos e 186/186 testes passando**. `npm run typecheck`, `npm run check` e o gate de invariantes também passaram.
- Nenhum push, tag ou merge foi realizado.

## Correções após a primeira revisão

O primeiro parecer emitiu `PENDENTE` com três achados P1, todos documentais, já corrigidos neste novo manifesto:

1. `docs/PODMAN_LOCAL_DEV.md:61-65` — bloco de `.env` agora aponta para a ADR-0013, descreve a variável como lista opcional/dica e remove a exigência de reinício para cadastro de provedor local.
2. `docs/PODMAN_LOCAL_DEV.md:148` — `COMPOSE_AI_PROVIDER_LOCAL_BASE_URLS` marcado explicitamente como opcional no perfil `full`.
3. `docs/adr/0013-loopback-com-caminho-seguro.md` — Removida a afirmação de que hostnames que resolvem para loopback são bloqueados. O validador é textual e não resolve DNS; a limitação agora está registrada na decisão, nas alternativas e nas consequências. Nenhuma linha de `src/**` foi alterada para implementar resolução DNS.

Por se tratar de novo manifesto, a entrega volta para revisão **integral** em instância independente.
