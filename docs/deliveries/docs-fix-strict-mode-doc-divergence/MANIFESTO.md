---
agente: developer
session_id: "ses_dc99ff6b3ffdvcZXvwWHxwyrMD"
branch: docs/fix-strict-mode-doc-divergence
base: main
arquivos_alterados:
  - docs/agents/04-testing.md
  - docs/agents/05-security.md
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run agent:check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Correção de divergência de documentação: TypeScript `strict` (opção A)

Corrige achados documentais desatualizados **sem tocar em código**, alinhando as specs ao
`tsconfig.json`, `biome.json` e scripts reais. Regra do projeto: o código prevalece e a
documentação é atualizada na mesma entrega. `docs/deliveries/**` não é editado (histórico imutável).

## Fatos verificados (read-only)

- `tsconfig.json`: `strict: true`, `noEmit`, `strictNullChecks`, `noUncheckedIndexedAccess`,
  `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`,
  `exactOptionalPropertyTypes`, `noImplicitOverride`, `forceConsistentCasingInFileNames`.
- `npm run typecheck` = `npm run lint` = `tsc --noEmit`, **exit 0**.
- Sem `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` em código TS.
- `allowJs: true`, `skipLibCheck: true` **não** afrouxam `strict`.
- Biome 2.6.9 `check .`, `preset: recommended`, **regras específicas desligadas** (parcial);
  `npm run check` **exit 0**, 32 infos não bloqueantes (`FIXABLE`); `biome-ignore-all format` em `arena.css`.
- Biome desligado: `noExplicitAny`, `noNonNullAssertion`, `noImplicitAnyLet`, `useImportType`,
  `noArrayIndexKey`, `useIterableCallbackReturn`, `useExhaustiveDependencies`, `useOptionalChain`,
  `noLabelWithoutControl`, `noSvgWithoutTitle`, `noImportantStyles`.

## Mudanças

### docs/agents/04-testing.md (§3, item 2)
- Remover `(sem `strict`; atenção aos tipos)`; registrar `strict` ativo + flags, `tsc --noEmit`,
  ausência de supressões `@ts-*`, `allowJs`/`skipLibCheck`, comandos reais.

### docs/agents/05-security.md (S8)
- Remover `strict` desligado; separar TS `strict` (ligado/verde) da lacuna restante **Biome parcial**;
  listar regras off; registrar `allowJs`, `skipLibCheck`, `biome-ignore-all format`, infos
  não bloqueantes; endurecimento exige ADR + revisão; severidade `P1` restrita a Biome.

## Riscos
- Baixo: doc-only. Nenhuma mudança de comportamento, contrato, schema, migração, secret ou gate.
- Endurecimento do Biome **não** está incluído (opção B: branch + ADR + revisão próprios).

## Revisão
- Não auto-revisado. Delegado a agente revisor independente (`review`, read-only).
- `REVIEW.md` deve listar veredito por arquivo e `resultado: APROVADO`.
