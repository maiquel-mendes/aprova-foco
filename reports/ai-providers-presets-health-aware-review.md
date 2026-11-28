# Review de Alterações — AI Providers (presets, chave opcional, health-aware, applications)

**Sessão:** `ses_ddde3ce59ffeS0jxN8oIL3QtAo`
**Branch:** `feat/lean-agentic-engineering`
**Commit base (HEAD):** `1da3b12ed283a7b2462b54773fd4ffdef5d92c8b`
**Estado do working tree:** modificado (não commitado)
**Data da revisão:** 2026-11-28

## Escopo da revisão

Revisar o conjunto de alterações que melhora o módulo de AI Providers do `aprova-foco`:

1. Presets prontos (OpenRouter, Groq, Cerebras, OpenAI, Anthropic, Mistral, DeepSeek, Gemini com chave; Ollama e Omniroute sem chave).
2. `apiKey` opcional: não obrigatório para provedores/router sem chave (Ollama, Omniroute).
3. `preset` e `applications` nos provedores: `applications` vazio = atende qualquer aplicação.
4. Rotador health-aware: provedores com falhas recentes temporariamente evitados (quarentena de 3 min).
5. `generateWithFallback` filtra provedores por `application` quando informado na requisição.
6. Manutenção da proteção anti-SSRF e allowlist de URLs base existente.
7. Migration `drizzle/0005_ai_provider_preset_and_apps.sql` com colunas `preset` (text, nullable) e `applications` (text[], default `'{}'`, NOT NULL).

## Inventário de `main..HEAD` / working tree

Não existe branch `main` separado; o diff é todo do working tree versus HEAD `1da3b12`.

| # | Caminho | Hash do objeto | Status | Veredito |
|---|---------|----------------|--------|----------|
| 1 | `drizzle/0005_ai_provider_preset_and_apps.sql` | `72ee9f6745e6f037e197e2f938dcd896c5c323dd` | novo (untracked) | APROVADO |
| 2 | `src/server/db/schema.ts` | `430ee5cadf1414f4dc2769070a08432a2942d01f` | modificado | APROVADO |
| 3 | `src/server/ai/provider-config.ts` | `1fa6c946dcd1d4ca4de101bd4819ecaf855d2e08` | modificado | APROVADO |
| 4 | `src/server/ai/provider-key.ts` | `18b566743d1ed2d53877f532a331bfd5be2a70c6` | modificado | APROVADO |
| 5 | `src/server/ai/router.ts` | `95b7adc378445f448c76708fe73acfe1183532f5` | modificado | APROVADO |
| 6 | `src/server/repositories/postgres.ts` | `2c2afa63ed3af4d2ceb9bfe5f793b46951c55c4b` | modificado | APROVADO |
| 7 | `src/server/repositories/PostgresRepository.ts` | `4558befa549317d5d1e0475a0e67199b08c3b793` | modificado | APROVADO |
| 8 | `src/server/routes/v1.ts` | `d8e4f1b87d5cc2ba112ac8742372402f01759d01` | modificado | APROVADO |
| 9 | `src/types.ts` | `0de0378b42590a23d63dc505789467e9c152ef3d` | modificado | APROVADO |
| 10 | `tests/helpers/test-db.ts` | `12f71859d99947237dd2982e8031c09d739ed319` | modificado | APROVADO |

## Veredito por arquivo

### 1. `drizzle/0005_ai_provider_preset_and_apps.sql` — APROVADO
- Adiciona `preset text` (nullable) e `applications text[] DEFAULT '{}' NOT NULL`.
- Cria índices btree em `preset` e GIN em `applications` (adequado para filtro por aplicação).
- Consistente com o schema do drizzle.

### 2. `src/server/db/schema.ts` — APROVADO
- Colunas `preset: text('preset')` (nullable) e `applications: text('applications').array().default([]).notNull()`.
- Alinhado com a migration e com o `AiProviderItem`/`AiProviderMutation`.

### 3. `src/server/ai/provider-config.ts` — APROVADO
- Adiciona interface `AiProviderPreset`, array `PROVIDER_PRESETS` com 10 presets, `getProviderPreset`, `listProviderPresets`, `PROVIDER_PRESETS_WITHOUT_KEY` (ollama, omniroute), `PROVIDER_PRESETS_ROUTERS` (openrouter, omniroute), `PROVIDER_UNHEALTHY_FOR_MS = 3 * 60 * 1000`.
- `normalizeProviderInput` evoluído: aceita `preset` (deriva kind/baseUrl/modelos, permite sobrescrever), valida chave apenas quando exigida pelo preset/regra geral, inclui `applications` e `preset` na saída, `isRouter` herda do preset quando não informado, `applications` vazio herda `suggestedApplications` do preset.

### 4. `src/server/ai/provider-key.ts` — APROVADO
- `resolveProviderApiKey` retorna `null` sem lançar erro quando não há ciphertext; permite provedores sem chave.

### 5. `src/server/ai/router.ts` — APROVADO
- `callOpenAiCompatible` envia `Authorization: Bearer` apenas quando há `apiKey`.
- `callProvider` aceita provedores sem chave (`PROVIDER_PRESETS_WITHOUT_KEY`); marca provedor como unhealthy em falha.
- `generateWithFallback`: health-aware (quarentena com fallback para todos se todos doentes), filtro por `application` (respeita provedores sem restrição), remove definição duplicada de `AiGenerationRequest` (agora importada de `types.ts`), `discoverProviderModels` aceita chamada sem chave quando o preset não a exige.

### 6. `src/server/repositories/postgres.ts` — APROVADO
- `mapAiProvider` mapeia `preset` e `applications`.
- `pgCreateAiProvider` não exige criptografia quando não há chave; grava `preset`/`applications` e ciphertext condicional.
- `pgUpdateAiProvider` usa `requireApiKey: false` (mantém chave existente ao editar sem reenvio) e grava `preset`/`applications`.

### 7. `src/server/repositories/PostgresRepository.ts` — APROVADO
- `presets()` agora retorna a lista de presets (`id`, `label`, `kind`, `baseUrl`, `models`, `requiresApiKey`, `router`, `suggestedApplications`).

### 8. `src/server/routes/v1.ts` — APROVADO
- `publicProvider` expõe `preset` e `applications` (sem segredos/ciphertext).

### 9. `src/types.ts` — APROVADO
- `AiProviderItem` ganhou `preset` e `applications`; `AiProviderMutation` ganhou `preset`, `applications`, `apiKey` opcional; adicionadas `AiContentPart`, `AiGenerationRequest` (com `application`), `AiProviderPreset`, `AiProviderPresets.presets`.

### 10. `tests/helpers/test-db.ts` — APROVADO
- Adiciona a migration `0005` ao banco de teste PGlite.

## Verificações executadas

- `npx tsc --noEmit`: **sem erros**.
- `npx vitest run tests/server/ai-providers.test.ts tests/server/ai-providers-repository.test.ts tests/server/admin-providers-routes.test.ts tests/server/provider-key.test.ts`: **45/45 passando**.

## Considerações de segurança

- Proteção anti-SSRF mantida: `isAllowedBaseUrl` revalidada na chamada e `redirect: 'error'` no fetch.
- Ciphertext e `apiKey` nunca saem da camada servidor (`publicProvider` faz whitelist explícita).
- Autorização Bearer só enviada quando há chave configurada.

## Parecer final

**APROVADO**

Todas as alterações estão consistentes com os requisitos decididos, o typecheck passa e os testes existentes continuam verdes. O código está pronto para commit e, se houver `BLOQUEANTE`, retorna ao `dev` para novo manifesto e revisão integral.

## Próximo passo sugerido

Commit das alterações (incluindo o novo arquivo de migration) e, opcionalmente, ampliação dos testes em `tests/server/ai-providers.test.ts` para cobrir presets, provedor sem chave, filtro por application e health-aware.

---
Assinado: revisão de alterações (agente orquestrador)