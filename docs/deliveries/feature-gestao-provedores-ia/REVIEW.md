---
revisor: qa
autor: dev
branch: feature/gestao-provedores-ia
base: main
resultado: APROVADO
veredito_por_arquivo:
  - docs/adr/0015-gestao-provedores-ia.md: APROVADO
  - docs/adr/README.md: APROVADO
  - specs/gestao-provedores-ia-openbot.md: APROVADO
  - src/App.tsx: APROVADO
  - src/components/AiConnectionBadge.tsx: APROVADO
  - src/components/AiCredentialsTable.tsx: APROVADO
  - src/components/AiProviderCard.tsx: APROVADO
  - src/components/AiProviderFormModal.tsx: APROVADO
  - src/components/AiProviderList.tsx: APROVADO
  - src/components/AiSettingsView.tsx: APROVADO
  - src/components/PdfAndScraperView.tsx: APROVADO
  - src/lib/ai-provider-ordering.ts: APROVADO
  - src/server/ai/provider-config.ts: APROVADO
  - src/server/ai/router.ts: APROVADO
  - src/server/repositories/postgres.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - src/types.ts: APROVADO
  - tests/client/ai-provider-ordering.test.ts: APROVADO
  - tests/server/admin-providers-routes.test.ts: APROVADO
  - tests/server/ai-providers.test.ts: APROVADO
  - tests/server/ai-providers-repository.test.ts: APROVADO
---

# Parecer do revisor

- **Manifesto recebido:** `docs/deliveries/feature-gestao-provedores-ia/MANIFESTO.md` — autor `developer` (agente dev), sessão `ses_ddbd65e7effeAZE2tr9WyOEydS`
- **Inventário git (`6971eee..ec1e44e`):** 22 arquivos, sendo 21 de código/doc + `MANIFESTO.md` (artefato isento) | **Manifesto:** 21 arquivos | **Divergência:** não
- **Revisor impedido?** não. Declaro que não participei da autoria desta branch e não alterei nenhum arquivo de código.
- **Commit revisado:** `ec1e44e` (`2f29493`, `1c07c8d`, `8f0700e`, `4b9544a`, `ec1e44e` sobre `main` em `6971eee`)
- **Cobertura:** 100% do diff, inclusive o delta final `4b9544a..ec1e44e` (`src/components/AiSettingsView.tsx` e `MANIFESTO.md`).

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `docs/adr/0015-gestao-provedores-ia.md` | APROVADO | — |
| `docs/adr/README.md` | APROVADO | — |
| `specs/gestao-provedores-ia-openbot.md` | APROVADO | — |
| `src/App.tsx` | APROVADO | — |
| `src/components/AiConnectionBadge.tsx` | APROVADO | — |
| `src/components/AiCredentialsTable.tsx` | APROVADO | — |
| `src/components/AiProviderCard.tsx` | APROVADO | — |
| `src/components/AiProviderFormModal.tsx` | APROVADO | — |
| `src/components/AiProviderList.tsx` | APROVADO | — |
| `src/components/AiSettingsView.tsx` | APROVADO | — |
| `src/components/PdfAndScraperView.tsx` | APROVADO | — |
| `src/lib/ai-provider-ordering.ts` | APROVADO | — |
| `src/server/ai/provider-config.ts` | APROVADO | — |
| `src/server/ai/router.ts` | APROVADO | — |
| `src/server/repositories/postgres.ts` | APROVADO | — |
| `src/server/routes/v1.ts` | APROVADO | — |
| `src/types.ts` | APROVADO | — |
| `tests/client/ai-provider-ordering.test.ts` | APROVADO | — |
| `tests/server/admin-providers-routes.test.ts` | APROVADO | — |
| `tests/server/ai-providers.test.ts` | APROVADO | — |
| `tests/server/ai-providers-repository.test.ts` | APROVADO | — |

## Achados

Nenhum. P0: 0 | P1: 0 | P2: 0.

## Confirmações

### Último P1 — "Tornar principal" (`src/components/AiSettingsView.tsx`)

O delta final `ec1e44e` resolve o achado residual sem regredir os fluxos já corrigidos:

- `handleSave` (linhas 178-186) continua chamando `setPendingSave({ payload, role, initial })` para `role === 'principal'` com provedor diferente, mas **não desmonta mais o formulário** — o `setModal({ open: false, … })` que estava ali foi removido e substituído por comentário explicativo. O modal permanece montado com os dados do formulário intactos.
- `commitSave` (linhas 132-173) passou a fechar o modal e limpar `pendingSave` **somente depois** de `repos.aiProviders.create/update`, do `reorder` (quando role é principal) e de `await load()` — ou seja, só no sucesso de todas as etapas (linhas 163-165). Antes, o fechamento ocorria logo após o create/update; uma falha no reorder deixava o modal fechado sem erro visível. Agora essa janela também está coberta.
- No `catch` (linhas 166-172): `setFeedback({ kind: 'error', text })`, `setModalError(text)` e `setPendingSave(null)`. O `ConfirmDialog` fecha por `pendingSave === null`, e o formulário continua montado exibindo a mensagem em `AiProviderFormModal.tsx:695-701`, com `role="alert"`. O banner de `feedback` segue disponível, mas a causa agora aparece dentro do container visível.
- `onCancel` do `ConfirmDialog` (linhas 581-584) limpa `pendingSave` **e** `setModalError(null)`, devolvendo o formulário sem erro e com os valores digitados preservados (o `form` do modal não é re-inicializado nesse caminho).
- O `ConfirmDialog` de confirmação `onConfirm` (linhas 575-579) segue chamando `commitSave(pending.payload, pending.role, pending.initial)`; não há dupla submissão nem estado preso.
- Modal comum: para `role !== 'principal'` ou quando o provedor já é principal, `handleSave` chama `commitSave` direto; o sucesso fecha o modal, a falha mantém aberto com `saveError`. Inalterado.
- Toggle ativar/desativar: segue usando apenas o banner de `feedback` (`handleToggleEnabled`, linhas 292-320), sem alteração.

### Bloqueantes e P2 das rodadas anteriores — permanecem corrigidos

- **Servidor (`provider-config.ts:539-550`).** `requiresKey = clearApiKey ? false : preset ? (options.requireApiKey === false ? false : preset.requiresApiKey) : (options.requireApiKey ?? true)`. Criação sem chave com preset que a exige continua rejeitada; edição com `requireApiKey: false` passa. Teste de regressão em `tests/server/ai-providers-repository.test.ts:94-118` cobre criação com `groq` + chave, rejeição sem chave, `PATCH {enabled:false}` e renomeio com `keyHint`/`apiKeyCiphertext` idênticos. Na rodada anterior validei também em PGlite que `{priority}` e o payload completo do modal passam mantendo a credencial, e que `{apiKey:null}` zera ciphertext/`keyHint` preservando `secretRef`. O código do servidor não mudou em `ec1e44e`.
- **Rótulo de credencial (`ai-provider-ordering.ts:23-47`).** `credentialSource` só reporta `'env'` para `id === 'env-default'`; linhas do banco com `secretRef` legado mostram `Sem chave (não entra na fila)`. Testes em `tests/client/ai-provider-ordering.test.ts:108-137` cobrem os três casos.
- **Cache de descoberta (`AiProviderFormModal.tsx:99-126`).** Assinatura por digest SHA-256 truncado com fallback FNV-1a; a chave em claro nunca é índice do `Map`. Refs limpos ao abrir (linhas 304-305) e ao fechar (efeito nas linhas 348-353).
- **Texto e spec.** `AiSettingsView.tsx:629` diz "elegível"; `specs/gestao-provedores-ia-openbot.md:4` está Aceita com Q1–Q6 no ADR-0015 Aceito (decisões registradas nas linhas 26-36 do ADR).
- **Manifesto.** Atualizado neste commit: registra o P1 residual, a revisão do item 11 e a nota de verificação por leitura de código; lista de arquivos inalterada (21). `git diff main..HEAD --name-only` bate 1:1 com `arquivos_alterados` + `MANIFESTO.md`; `REVIEW.md` é isento. Gate `manifesto` passa.

### Invariantes revalidados

- **Ordem UI = roteador.** `compareProvidersForRouter` (`ai-provider-ordering.ts:7-11`) replica `orderAiProviders` (`router.ts:110-119`): tier gratuito primeiro, depois prioridade e slug; `sortProvidersForRouter` ordena todos, inclusive inativos. `moveProviderWithinTier` calcula os limites do tier e devolve `null` ao tentar cruzar; `promoteProviderWithinTier` valida `expectedTier`. Coberto por testes de cliente.
- **Allowlist / DeepSeek.** 20 presets, 18 com `baseUrl`; todos passam em `isAllowedProviderBaseUrl`, DeepSeek nominalmente em `PROVIDER_BASE_URLS` com `https://api.deepseek.com/v1`, nenhuma entrada órfã. `anthropic` e `mistral` seguem pela regra genérica HTTPS + caminho seguro, idêntica em `main`, sem URL arbitrária (ADR-0013).
- **Chave write-only.** Varredura do diff: nenhuma chave real, `Bearer` ou ciphertext genuíno; só o marcador fictício de teste `ciphertext-que-nunca-deve-sair-da-api`. `publicProvider` devolve `secretRef` (nome de variável) e nunca `apiKeyCiphertext`; a UI só copia o nome.
- **`apiKey: null`.** Remove ciphertext e `keyHint`, preserva `secretRef`; ausência do campo mantém a credencial (teste de rotação verde).
- **Admin.** Guarda em `App.tsx:222`, item de nav em `:299`, render condicional em `:449`, atalho "Configurar IA" restrito a `isAdmin`. Rotas `/admin/providers*` mantêm `requireAuth` + `requireRole('admin')`.
- **Schema/endpoints.** Zero alteração em `src/server/db/` e `drizzle/`; nenhuma rota nova em `v1.ts` (apenas `secretRef` na whitelist de `publicProvider`).
- **UI.** pt-BR, `dark:` em todos os blocos, breakpoints `sm:`/`lg:`, estados loading/erro/vazio; presets pré-preenchidos não gravam credencial.

## Validações reexecutadas neste HEAD

| Comando | Resultado |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run check` (Biome) | ✅ exit 0; 31 infos, 0 warnings |
| `npm test` | ✅ 26 arquivos, 197 testes (15,98 s) |
| `npm run build` | ✅ Vite + PWA |
| `git diff --check main..HEAD` | ✅ limpo |
| `node scripts/agentic-gate.mjs branch` | ✅ OK |
| `node scripts/agentic-gate.mjs invariants` | ✅ OK |
| `node scripts/agentic-gate.mjs manifesto` | ✅ OK |
| `npm run agent:check` (all) | ✅ OK |

## Resumo

- **Resultado:** APROVADO — sem achados; todos os arquivos `APROVADO`.
- **Não verificado:** comportamento em navegador real (dark mode, responsividade, clipboard e o fluxo do `ConfirmDialog`) — conferido por leitura de código e pelo encaminhamento de props/estado. O projeto não usa testing-library/jsdom/happy-dom, então não há teste automatizado do erro no modal nem da confirmação. `secretRef` legado em banco de produção não foi inspecionado.

---

*Parecer somente leitura. Nenhum arquivo de código, gate, spec, ADR ou manifesto foi alterado; nenhum commit, merge, push ou tag foi criado. Além deste `REVIEW.md`, a revisão não deixou arquivos no repositório; a árvore está limpa.*
