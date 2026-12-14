# AprovaFoco — instruções para agentes

## Leia primeiro

1. `docs/agents/00-contexto-projeto.md` — fonte de verdade sobre stack, estrutura, contratos, comandos e invariantes.
2. `docs/agents/README.md` — princípios não negociáveis, formato do manifesto e fluxo de orquestração.
3. A spec do seu papel: `docs/agents/01-arquiteto.md` a `docs/agents/07-versionamento.md`.

Se o código divergir da documentação, **o código prevalece**. Atualize a documentação na mesma entrega e suba-a à revisão como qualquer outra alteração.

Para trabalhar em paralelo sem colidir com outra sessão, use uma lane: `scripts/lane.sh new <slug>`, implemente nela e rode os gates no diretório dela. Regras em `docs/runbooks/paralelismo-lanes.md` (ADR-0023).

## Regras não negociáveis

- Toda feature de domínio passa por `src/repositories/contracts.ts`; a UI usa `getRepositories()`, `getAuthProvider()` e `apiFetch`. Nunca acesse Drizzle, IndexedDB ou `fetch` com token próprio diretamente.
- Backend único: Express + Drizzle + Postgres, API em `/api/v1/*`. Uma feature só está pronta quando contrato, rota, adaptador Postgres e testes estão alinhados.
- **Nenhum agente revisa o próprio código.** O revisor é read-only, cobre 100% do diff e não edita nada. Se você escreveu algo, outra instância do revisor faz o parecer.
- Manifesto obrigatório: `docs/deliveries/<branch-com-hifens>/MANIFESTO.md` com frontmatter YAML, comparado com o `git diff` real pelo gate.
- Parecer obrigatório: `docs/deliveries/<branch-com-hifens>/REVIEW.md` com `resultado: APROVADO` e veredito por arquivo antes de qualquer merge.
- Branch primeiro: nunca commit direto na `main`. A `main` recebe somente merge `--no-ff` após parecer aprovado e gates verdes.
- Commits em inglês, Conventional Commits (assunto e linhas do corpo com até 100 caracteres). UI e documentação em pt-BR.
- Nenhum push sem autorização explícita do operador.

## Comandos obrigatórios

```sh
npm run typecheck   # tsc --noEmit (strict)
npm run check       # Biome
npm test            # Vitest
npm run agent:check # invariantes + manifesto + parecer do revisor
```

Aplique migrações com `npx drizzle-kit migrate`. Nunca crie arquivos SQL soltos em `drizzle/`: todo `.sql` precisa de entrada no `_journal.json` e snapshot correspondente — o gate verifica isso.

## Antes de entregar

- [ ] Contrato, rota `/api/v1/*`, adaptador e schema alinhados?
- [ ] Rota sensível com `requireAuth` + `requireRole`? Validação e limites nas funções `pg*`?
- [ ] UI em pt-BR, dark mode, responsiva, com estados de loading/erro/vazio?
- [ ] Testes sem rede e sem segredos reais?
- [ ] `npm run agent:check` passa e a revisão foi delegada a uma instância independente?
