# 0003 — Lockfile determinístico com npm e CI gratuito

- Status: **Aceito**
- Data: 2026-11-25
- Relacionados: [0001](./0001-backend-unico-better-auth.md), [0002](./0002-biome-tooling.md), `../agents/07-versionamento.md`

## Contexto

Na época desta decisão, o repositório tinha `bun.lock`, mas o `Containerfile` instalava com npm. Na máquina de desenvolvimento, `npm install` falhava com `ERESOLVE`: a dependência raiz `esbuild@^0.25` conflitava com o peer do Vite 8 (`^0.27 || ^0.28`). O install só concluía com `--legacy-peer-deps`, que esconde o conflito em vez de resolvê-lo. A decisão foi implementada na Branch A: `bun.lock` removido, `package-lock.json` gerado e `esbuild` fixado em `^0.28`.

Um CI que começa com `--legacy-peer-deps` não é gate confiável: a instalação não é determinística e pode divergir entre local, CI e container.

## Decisão

1. Padronizar em **npm + `package-lock.json` commitado**. Remover `bun.lock` na implementação.
2. Ajustar a dependência raiz para `esbuild@^0.28`, satisfazendo o peer do Vite 8; o `drizzle-kit` mantém sua própria cópia aninhada se precisar de `0.25.x`.
3. Nenhum `--legacy-peer-deps` em CI, hooks ou documentação de setup. Se um install limpo falhar, o pipeline falha — e a causa é corrigida, não suprimida.
4. Introduzir **GitHub Actions (plano gratuito)** com os gates, nesta ordem:
   - `ci/install`: `npm ci` (lockfile congelado);
   - `ci/check`: `biome check .`;
   - `ci/typecheck`: `tsc --noEmit`;
   - `ci/test`: `vitest run` (com testes reais desde o primeiro dia — nunca `--passWithNoTests`);
   - `ci/build`: `vite build`;
   - `ci/diff`: `git diff --check`.
5. O gate de merge passa a ser **duplo**: CI verde **e** parecer `APROVADO` do revisor cobrindo 100% do diff `main..HEAD`. Um não substitui o outro. Merge na `main` apenas com `--no-ff`, nunca commit direto.
6. A primeira suíte do `ci/test` foi de `validateOfficialScrapeUrl`; na Branch B acrescentaram-se testes das funções puras de auth do Better Auth (ADR-0001). Testes de `localJwt.ts` não foram escritos, pois o módulo foi removido.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Padronizar em Bun + `bun.lock` | Bun não está instalado na máquina atual e o `Containerfile` já usa npm; exigiria mudar o runtime de build também. |
| Manter `--legacy-peer-deps` | Mascara incompatibilidade real de peer; install deixa de ser determinístico. |
| Adiar CI até existirem testes | A frente de testes já está definida (auth e segurança); adiar o CI desacopla o gate do código que o produz. |
| Serviços de CI/cobertura pagos (Codecov, etc.) | Custo sem retorno no MVP; os gates necessários rodam gratuitamente. |

## Consequências

- Um lockfile passa a ser a fonte de verdade da instalação; atualizações de dependência viram PRs explícitos e revisáveis.
- `drizzle-kit` pode manter versão aninhada de `esbuild`; isso é aceitável desde que `npm ci` seja limpo.
- O CI falha em qualquer gate, e o merge é bloqueado até correção em nova iteração da branch — sem exceções manuais.
- Nenhum custo monetário: GitHub Actions no plano gratuito, Vitest local, sem cloud de teste.

## Verificação de aceite

- `npm ci` executa limpo, sem flags de relaxamento, em máquina limpa.
- Pipeline completo verde em uma branch com testes reais.
- Nenhum commit direto na `main`; histórico mostra apenas merge commits.
