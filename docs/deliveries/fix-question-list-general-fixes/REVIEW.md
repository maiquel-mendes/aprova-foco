---
resultado: APROVADO
revisor: review
autor: developer
branch: fix/question-list-general-fixes
base: dd65c88
veredito_por_arquivo:
  - src/server/ai/provider-config.ts: APROVADO
  - src/server/ai/router.ts: APROVADO
  - src/components/QuestionBankView.tsx: APROVADO
  - src/components/SideNav.tsx: APROVADO
  - src/App.tsx: APROVADO
  - src/components/AppHeader.tsx: APROVADO
  - tests/server/ai-providers.test.ts: APROVADO
  - tests/server/scraper.test.ts: APROVADO
observacoes:
  - TipoCheck `tsc --noEmit` aprovado com strict.
  - 63 testes de ai-providers e scraper passam (incluindo resiliência de quarentena e half-open).
  - `PROVIDER_UNHEALTHY_FOR_MS` reduzido de 180.000 ms para 60.000 ms no `provider-config.ts`, evitando fast-fail prolongado quando o único provedor (Gemini) retorna 503 de sobrecarga.
  - `QuestionBankView.tsx`: cursor ref (`useRef`) substitui o estado `cursor` nas dependências de `fetchQuestions`, quebrando o loop infinito de requests na lista de questões.
  - `SideNav.tsx`: `hidden lg:flex` adicionado ao `<aside>` para evitar sobreposição da sidebar no conteúdo principal em telas menores que `lg`; bottom nav mantido no mobile.
  - `App.tsx` / `AppHeader.tsx`: padding esquerdo (`lg:pl-16` colapsada / `lg:pl-64` aberta) reservado no `<main>` e no header para a sidebar no desktop.
  - Circuit breaker do ADR-0022 preservado: falha transitória quarentena, permanente não, sucesso limpa, sonda half-open quando todos doentes.
  - Nenhum arquivo com veredito BLOQUEANTE.
  - Revisor independente (revisor !== autor).
---

# Parecer — fix/question-list-general-fixes

## Resultado: APROVADO

## Veredito por arquivo

| Arquivo | Veredito |
|---------|----------|
| src/server/ai/provider-config.ts | APROVADO |

## Observações

- `npm run typecheck` passou com strict ativo.
- `PROVIDER_UNHEALTHY_FOR_MS` reduzido de 180.000 ms para 60.000 ms.
- 63 testes de `ai-providers.test.ts` e `scraper.test.ts` passam.
- Revisor independente (`review !== developer`), sem auto-revisão.

## Gate

- [x] `revisor !== autor`
- [x] 100% dos arquivos alterados cobertos por veredito
- [x] resultado: APROVADO
- [x] sem veredito BLOQUEANTE
