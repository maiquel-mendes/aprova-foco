---
agente: developer
session_id: "ses_dc99ff6b3ffdvcZXvwWHxwyrMD"
branch: chore-biome-strict-hardening
base: main
arquivos_alterados:
  - biome.json
  - docs/adr/0021-endurecimento-biome-em-estagios.md
  - docs/adr/README.md
  - public/icon.svg
  - src/App.tsx
  - src/components/AiConnectionBadge.tsx
  - src/components/AiCredentialsTable.tsx
  - src/components/AiProviderCard.tsx
  - src/components/AiProviderFormModal.tsx
  - src/components/AiProviderList.tsx
  - src/components/AiSettingsView.tsx
  - src/components/CommunityView.tsx
  - src/components/ConfirmDialog.tsx
  - src/components/DashboardView.tsx
  - src/components/MedalBadge.tsx
  - src/components/MedalGrid.tsx
  - src/components/MockExamsView.tsx
  - src/components/OfflineIndicator.tsx
  - src/components/PdfAndScraperView.tsx
  - src/components/PWAInstallButton.tsx
  - src/components/QuestionBankView.tsx
  - src/components/QuestionFormModal.tsx
  - src/components/SignInScreen.tsx
  - src/middleware/auth.ts
  - src/server/ai/provider-key.ts
  - src/server/app.ts
  - src/server/db/client.ts
  - src/server/gamification/card-game.ts
  - src/server/gamification/memory-service.ts
  - src/server/gamification/trilha-service.ts
  - src/server/repositories/postgres.ts
  - src/server/routes/v1.ts
  - tests/client/jogos-hub.test.ts
  - tests/server/admin-providers-routes.test.ts
  - tests/server/arena-p2.test.ts
  - tests/server/card-game-routes.test.ts
  - tests/server/curation-routes.test.ts
  - tests/server/dev-log-routes.test.ts
  - tests/server/gamification-routes.test.ts
  - tests/server/http-ws-security.test.ts
  - tests/server/memory-economy.test.ts
  - tests/server/memory-routes.test.ts
  - tests/server/question-pages-e2e.test.ts
  - tests/server/security-headers.test.ts
  - tests/server/session-and-ownership.test.ts
  - tests/server/trilha-routes.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run agent:check
backend_afetado: nenhum
delegado_para_revisao: review
---

# Endurecimento do Biome (opcao B, estagio 1) + ADR-0021

Reativa no Biome 2.6.9 (recommended) `noImplicitAnyLet`, `useIterableCallbackReturn`, `noSvgWithoutTitle`,
`useImportType`, `useOptionalChain`; aplica auto-fix seguro `useImportType` + `useOptionalChain`;
`<title>AprovaFoco</title>` em `public/icon.svg`; mantem `noExplicitAny`, `noNonNullAssertion`,
`noImportantStyles`, `noArrayIndexKey`, `noLabelWithoutControl`, `useExhaustiveDependencies` off (divida medida);
`useLiteralKeys` recommended (infos). NAO altera `tsconfig.json`, `strict`, contrato, schema, rota, migracao,
secret; NAO adiciona dependencia; NAO usa `@ts-*`. Teste brittle corrigido aberto:
`tests/client/jogos-hub.test.ts` lineCount 549->550 (+1 `import type React`).
ADR-0021 `docs/adr/0021-endurecimento-biome-em-estagios.md` + indice `docs/adr/README.md`.
Doc-only tambem inclui auto-fixes mecanicos do Biome; verificado typecheck + biome + vitest 301 + agent:check.
Revisao independente pendente (nao auto-revisado).
