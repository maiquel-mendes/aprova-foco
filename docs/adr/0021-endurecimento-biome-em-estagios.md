# 0021 — Endurecimento do Biome em estágios (tipagem forte, limpeza incremental)

- **Status:** Proposto
- **Data:** 2026-12-02
- **Relacionados:** [0002](./0002-biome-tooling.md) (Biome único), [contexto do projeto](../agents/00-contexto-projeto.md) §9/§10, [05-security S8](../agents/05-security.md), opção B

---

## Contexto

O projeto usa **TypeScript `strict`** (`tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `forceConsistentCasingInFileNames`, `noEmit`; `tsc --noEmit` **verde**; sem `@ts-nocheck/@ts-ignore/@ts-expect-error`; `allowJs`/`skipLibCheck` não afrouxam `strict`). **Zod não é dependência direta** (só transitiva do Better Auth); validação em runtime é manual + `unknown` + narrowing + `clampStr` + `parse*` + allowlists + `prompt-safety`. **Biome 2.6.9** é linter/formatter único (**ADR-0002**), `recommended`, **porém com regras específicas desligadas "até limpeza incremental"**. A spec **S8** (`05-security.md`) registra "garantia estática parcial"; esta ADR **não** revoga **ADR-0002**, apenas reduz a parcialidade do Biome em **estágios**, sem mudar comportamento de runtime.

**Dívida medida** (real, `npx biome check . --max-diagnostics=100000`, **sem truncamento**, com as 11 regras ligadas temporariamente; número pode variar após cada estágio):

| Regra | Contagem atual | Ação |
|---|---|---|
| `style/noNonNullAssertion` | 259 | **off (estágio futuro)**; remoção exige reestruturação + revisão |
| `suspicious/noExplicitAny` | 164 | **off (estágio futuro)**; `any`→`unknown` + narrowing + correções |
| `a11y/noLabelWithoutControl` | 27 | **off (estágio futuro)**; associar label↔control (a11y) |
| `complexity/useLiteralKeys` | 32 infos | já `recommended`, **não bloqueia**; limpeza opcional |
| `suspicious/noImplicitAnyLet` | 0 | **habilitar** |
| `suspicious/useIterableCallbackReturn` | 0 | **habilitar** |
| `a11y/noSvgWithoutTitle` | 1 | **habilitar** + `<title>` em `public/icon.svg` |
| `style/useImportType` | 36 | **habilitar** + auto-fix |
| `complexity/useOptionalChain` | 5 | **habilitar** + auto-fix |
| `complexity/noImportantStyles` | 13 | **off (estágio futuro)**; remover `!important` pode alterar CSS; precisa verificação visual |
| `suspicious/noArrayIndexKey` | 4 | **off (estágio futuro)**; chave estável em React |
| `correctness/useExhaustiveDependencies` | 2 | **off (estágio futuro)**; revisar deps de hooks React |

## Decisão

**Endurecer o Biome em estágios, só com verificação (typecheck + Biome + Vitest + gates agentic).** Não reescrever o app de uma vez. Não alterar `tsconfig.json`; não adicionar `@ts-*`; não usar `any`; não introduzir `dangerouslySetInnerHTML`/Zod/nova dep; **não relaxar `strict`**.

**Estágio 1 (este ADR/PR):** reativar **`noImplicitAnyLet`, `useIterableCallbackReturn`, `noSvgWithoutTitle`, `useImportType`, `useOptionalChain`**; aplicar **auto-fix seguro** (`npx biome check --write --only=...`, `--unsafe` **só** para `useOptionalChain`); `<title>` em `public/icon.svg`; ajustar teste estrutural brittle **aberto** (`tests/client/jogos-hub.test.ts` `lineCount(app) 549→550` porque `useImportType` separa `import type React`); manter **`noExplicitAny`, `noNonNullAssertion`, `noImportantStyles`, `noArrayIndexKey`, `noLabelWithoutControl`, `useExhaustiveDependencies`** `off`. `useLiteralKeys` segue `recommended` (infos não bloqueantes).

**Estágio 2 (futuro, ADR/branch próprios):** `noLabelWithoutControl` + `noArrayIndexKey` + `useExhaustiveDependencies` + `noImportantStyles` com verificação **visual/a11y**; reduzir `useLiteralKeys`. **Estágio 3 (futuro):** `noExplicitAny` + `noNonNullAssertion`, com **código seguro**: `unknown` + narrowing (`instanceof`, type guards, `satisfies`, uniões discriminadas, `as const`, `readonly`); `catch` `unknown`; `req.user!`→verificação + `requireAuth`; não `as any`; rodar **typecheck + Biome + testes** a cada lote. Considerar adoção explícita de **Zod** (`npm i zod@^4` + **ADR** + lockfile + `versionamento` + **um ponto** `safeParse`, `z.infer`, `z.strictObject`) **separadamente** — **não** reusar `zod` transitivo; **não** substituir `contracts.ts`, `requireAuth`, `prompt-safety`, allowlists.

## Consequências

- **Positivo:** TS strict já máximo; Biome `recommended` + 5 regras reativadas; imports `type` corretos; optional chaining; SVG acessível; menos ruído; nada de runtime change; gate agentic intacto; teste brittle corrigido **aberto**.
- **Negativo/aceito:** ainda **parcial**; `noExplicitAny` + `noNonNullAssertion` (≈423) permanecem off até estágio 3; `noLabelWithoutControl`/`noArrayIndexKey`/`noImportantStyles`/`useExhaustiveDependencies` off até estágio 2; `useLiteralKeys` infos; `allowJs`/`skipLibCheck`; `biome-ignore-all format` em `arena.css`; hardening **não** substitui validação de runtime/manual nem `strict`; tipagem **não** garante correção de negócio nem segurança sozinha; precisa **revisão independente** + `npm run typecheck/check/test/build/agent:check`.
- **Não é decisão de runtime**; não mexe em contrato, schema, rota, migração, secret, API.

## Estado de implementação

- **Estágio 1 implementado** na branch `chore/biome-strict-hardening`. Estágios 2/3 pendentes. (Atualizável conforme entregas.)
