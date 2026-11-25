# 0002 — Biome como linter e formatter único

- Status: **Aceito**
- Data: 2026-11-25
- Relacionados: [0001](./0001-backend-unico-better-auth.md), [0003](./0003-lockfile-e-ci.md)

## Contexto

Na época desta decisão, `npm run lint` era apenas `tsc --noEmit`. O `eslint.config.js` existia, mas não cobria `src/**`, e não havia formatter configurado. O único plugin ESLint relevante era `@firebase/eslint-plugin-security-rules`, que deixou de fazer sentido com o ADR-0001. ESLint e esse plugin foram removidos na Branch A; o Firebase/Firestore em si só foi cortado na Branch C. A decisão foi implementada na Branch A.

Ferramentas separadas de lint e formatação significam duas configurações, duas versões e conflitos entre regras de estilo — custo desproporcional para um MVP que quer poucas bibliotecas.

## Decisão

1. Adotar **`@biomejs/biome`** (versão exata fixada no `package.json`) como linter e formatter único de TypeScript, TSX, JSON/JSONC, Markdown e YAML.
2. Remover `eslint`, `@firebase/eslint-plugin-security-rules` e qualquer configuração de formatter legada quando o Biome estiver no CI.
3. Manter **`tsc --noEmit` como gate separado**. O Biome v2 tem regras *type-aware*, mas com cobertura menor que `typescript-eslint`; ele não substitui o compilador.
4. Scripts: `format` (`biome format --write .`) e `check` (`biome check .`). O CI usa `biome check .` em modo somente leitura; hooks locais usam `biome check --write` nos arquivos staged.
5. A formatação inicial de todo o repositório será **um commit exclusivo**, separado de mudanças lógicas, para preservar a revisão de 100% do diff exigida por `../agents/06-review.md`.
6. Não misturar Prettier e Biome no mesmo projeto: nunca dois formatters disputando o mesmo arquivo.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| ESLint + Prettier (status quo) | Duas ferramentas, duas configs; ESLint hoje não cobre `src/**`. |
| Oxc (`oxlint` + `oxfmt`) | Mais rápido, porém mantém lint e format em ferramentas/configurações separadas; Biome unifica lint, formatação e ações de assist em um único pacote e config. |
| Nenhum formatter | Diffs de estilo manuais e revisão mais lenta. |

## Consequências

- Redução de dependências e de configuração; lint passa a enxergar `src/**` e os arquivos de CI/docs.
- A documentação do Biome indica que a formatação é compatível com o Prettier na maioria dos casos, mas com diferenças e tabs por padrão: esperar um diff grande e isolado na adoção.
- Plugins ESLint em JavaScript não são executáveis; se uma regra específica faltar, escrever plugin GritQL ou manter regra no `tsc`.
- Versionamento exato evita que uma atualização do Biome mude a formatação de arquivos intocados entre máquinas.

## Verificação de aceite

- `biome check .` limpo no CI e localmente.
- `tsc --noEmit` continua limpo e continua sendo gate independente.
- Nenhum arquivo de config legacy (`eslint.config.js`, `.prettierrc`, etc.) restante após a adoção.
