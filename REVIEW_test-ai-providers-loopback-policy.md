---
revisor: review
autor: developer
branch: test/ai-providers-loopback-policy
resultado: APROVADO
veredito_por_arquivo:
  - ".env.example: APROVADO"
  - "docs/PODMAN_LOCAL_DEV.md: APROVADO"
  - "docs/adr/README.md: APROVADO"
  - "docs/adr/0013-loopback-com-caminho-seguro.md: APROVADO"
  - "docs/agents/00-contexto-projeto.md: APROVADO"
  - "docs/agents/05-security.md: APROVADO"
  - "tests/server/ai-providers.test.ts: APROVADO"
---

# Parecer do revisor

- Manifesto recebido: `developer`, sessão `ses_ddd5c6a27ffeEr8KOJ63x7P1jZ`, `base: 64845fc`.
- Inventário git: 7 arquivos (6 modificados + `docs/adr/0013-loopback-com-caminho-seguro.md` novo); manifesto: 7 arquivos; divergência: **não**. O manifesto em si fica fora do inventário, conforme a spec.
- `HEAD` = `64845fc` (a entrega está na árvore de trabalho); `git status --short` não revelou arquivos extras além do manifesto e da ADR nova.
- Revisor impedido? **não** — declaro que não participei da autoria deste diff. Read-only absoluto preservado.
- Revisão integral de segunda rodada: os três P1 documentais do parecer anterior foram conferidos um a um e estão resolvidos.

## Veredito por arquivo

| Arquivo | Veredito | Justificativa |
|---|---|---|
| `.env.example` | APROVADO | A variável passa a ser opcional/dica; ADR-0013 citada; remove-se a exigência de opt-in para Omniroute. |
| `docs/PODMAN_LOCAL_DEV.md` | APROVADO | Bloco do `.env` (61-65), item Omniroute (108) e perfil `full` (148) coerentes com a política vigente; reinício só para releitura do `.env`, não para cadastro. |
| `docs/adr/README.md` | APROVADO | ADR-0006 marcada como supersetada por 0013 e ADR-0013 indexada com data e status corretos. |
| `docs/adr/0013-loopback-com-caminho-seguro.md` | APROVADO | Registra a política já implementada, declara o superset explícito e descreve a proteção textual sem DNS; alternativas e consequências coerentes. |
| `docs/agents/00-contexto-projeto.md` | APROVADO | Seções 3, 7 e 10 atualizadas; nenhuma referência residual a opt-in obrigatório. |
| `docs/agents/05-security.md` | APROVADO | S10 realinhado a ADR-0004/0005/0013, mantendo a proteção de SSRF e as cotas. |
| `tests/server/ai-providers.test.ts` | APROVADO | Casos positivos com e sem a variável; negativos preservados (metadata, caminho `/chat`, userinfo/query, `0.0.0.0`); mocks de `Response` renovados e cache invalidado na troca de fixture. |

## Achados

- **P2 — observação não bloqueante (limitação de DNS):** `docs/adr/0013-loopback-com-caminho-seguro.md:17,26,33` agora descreve com precisão o validador `isAllowedProviderBaseUrl` (`src/server/ai/provider-config.ts:437-474`): proteção textual, sem resolução DNS; hostnames públicos que apontam para loopback não são detectados. Conferi a ausência de `dns`/`lookup`/checagem de IP resolvido em `src/server/ai/**` e o timeout padrão de 60 s em `router.ts:34`. A limitação está registrada na decisão, nas alternativas e nas consequências — não é omissão nem contradição.
- **P2 — observação não bloqueante (aresta IPv6):** `docs/adr/0013-loopback-com-caminho-seguro.md:15`, `docs/agents/00-contexto-projeto.md:137` e `docs/agents/05-security.md:49` listam `::1` entre os loopback aceitos com caminho seguro. No validador, `new URL('http://[::1]:8080/v1').hostname` devolve `[::1]` (com colchetes) e `LOOPBACK_HOSTS` compara sem eles, de modo que um `::1` **digitado no painel** é rejeitado; ele é aceito quando consta em `AI_PROVIDER_LOCAL_BASE_URLS` (atalho em `provider-config.ts:446`, testado em `tests/server/ai-providers.test.ts:143,156`). Comportamento preexistente, fora do escopo deste diff (nenhuma linha de `src/**` foi alterada). Sugestão para entrega futura: ou alinhar a redação a "`::1` via lista explícita", ou normalizar os colchetes no validador com teste próprio.
- **P2 — observação não bloqueante (dívida contextual):** o JSDoc em `src/server/ai/provider-config.ts:405-409` ainda diz que serviços locais "exigem opt-in explícito no ambiente". Está fora do inventário desta branch (confirmado: `git diff -- src/` vazio); vale limpeza em entrega separada.
- Nenhum segredo real, token ou ciphertext aparece no diff; os testes usam apenas valores determinísticos de teste.

## Verificações executadas (reais, nesta revisão)

- `npm test`: **25/25 arquivos, 186/186 testes passando**.
- `npm run typecheck`: OK (`tsc --noEmit`, strict).
- `npm run check`: OK — somente 30 infos `useLiteralKeys` preexistentes, sem erros e sem fixes aplicados.
- `node scripts/agentic-gate.mjs invariants`: OK.
- `node scripts/agentic-gate.mjs manifesto`: OK.
- `git diff --check`: limpo (tanto na árvore de trabalho quanto contra `64845fc`).
- `git diff -- src/` e `git diff 64845fc..HEAD -- src/`: vazios.

## Resumo

- P0: 0 | P1: 0 (os três P1 anteriores estão efetivamente corrigidos) | P2: 3 observações não bloqueantes.
- Resultado: **APROVADO**.
- Próximo passo: salvar este parecer como `REVIEW_test-ai-providers-loopback-policy.md` (sobrescrevendo a versão `PENDENTE`, que não existe mais no checkout), rodar o gate `review` e seguir com CI/merge `--no-ff` na `main`. Nenhum push sem autorização explícita do operador.
