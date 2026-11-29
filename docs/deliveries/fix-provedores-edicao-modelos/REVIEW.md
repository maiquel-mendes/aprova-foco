---
revisor: qa
autor: dev
branch: fix/provedores-edicao-modelos
base: main
resultado: APROVADO
veredito_por_arquivo:
  - src/components/AiProviderFormModal.tsx: APROVADO
  - src/components/AiSettingsView.tsx: APROVADO
  - src/repositories/contracts.ts: APROVADO
  - src/server/ai/router.ts: APROVADO
  - src/server/repositories/PostgresRepository.ts: APROVADO
  - src/server/routes/v1.ts: APROVADO
  - tests/server/ai-providers.test.ts: APROVADO
---

# Parecer do revisor

- **Manifesto recebido:** `docs/deliveries/fix-provedores-edicao-modelos/MANIFESTO.md` — autor `developer` (agente dev)
- **Inventário git (`20a8578..07af483`):** 8 arquivos, sendo 7 de código/teste + `MANIFESTO.md` (artefato isento) | **Manifesto:** 7 arquivos | **Divergência:** não
- **Revisor impedido?** não. Declaro que não participei da autoria desta branch e não alterei nenhum arquivo de código.
- **Commit revisado:** `07af483` (commit único sobre `main` em `20a8578`)
- **Cobertura:** 100% do diff, incluindo o manifesto e os sete arquivos declarados.

## Veredito por arquivo

| Arquivo | Veredito | Achados |
|---|---|---|
| `src/components/AiProviderFormModal.tsx` | APROVADO | — |
| `src/components/AiSettingsView.tsx` | APROVADO | — |
| `src/repositories/contracts.ts` | APROVADO | — |
| `src/server/ai/router.ts` | APROVADO | — |
| `src/server/repositories/PostgresRepository.ts` | APROVADO | — |
| `src/server/routes/v1.ts` | APROVADO | — |
| `tests/server/ai-providers.test.ts` | APROVADO | — |

## Achados

Nenhum. P0: 0 | P1: 0 | P2: 0.

## Confirmações

### Bug 1 — descoberta com chave salva

- **Fluxo cliente.** `AiProviderFormModal.tsx:181-185` calcula `providerId = initial && !typedKey ? initial.id : null`: na edição, sem chave digitada, o servidor usa a credencial gravada; se o admin cola outra chave, segue o caminho antigo (sem `providerId`) e nada é gravado sem o save explícito. `providerId` entra na assinatura do cache (`discoverySignature`, linhas 99-126), separando "chave salva" de "chave digitada" sem colocar segredo no `Map`. `AiSettingsView.tsx:192-196` repassa o campo opcional ao repositório; `contracts.ts:356-363` e `PostgresRepository.ts:457-462` mantêm contrato único com `apiFetch`.
- **Servidor.** `router.ts:431-444`: com `providerId`, `findById` busca o registro e `apiKey` vinda do cliente é **rejeitada** com mensagem explícita ("Salve a nova chave antes de testá-la."). `kind`, `preset` e `baseUrl` são lidos **somente do registro** (linhas 447-450, 455, 476-480), então URL enviada pelo cliente não pode redirecionar a chave cifrada. A chave vem de `resolveProviderApiKey(savedProvider)` (linha 455), que só usa `GEMINI_API_KEY` para `env-default`; linhas do banco usam `decryptProviderKey(apiKeyCiphertext)` (`provider-key.ts:76-82`). Sem ciphertext e com preset que exige chave, erro claro: "não tem chave cifrada salva… secretRef legado não é usado" (linhas 459-464) — sem fallback de env.
- **Revalidação e segredo.** `isAllowedBaseUrl(baseUrl)` continua sendo aplicada antes do fetch (linhas 481-486), com `redirect: 'error'` e `cache: 'no-store'`; `fetch` leva `x-goog-api-key` ou `Authorization: Bearer` apenas em memória. A resposta devolve só `models` e `source`, com `redactSecrets(source, [apiKey])` (linha 514); o `catch` usa `errorMessage(..., [apiKey])` (linha 517). Não há `console.log`/gravação no caminho de descoberta.
- **Testes (`tests/server/ai-providers.test.ts:681-805`).** Cinco casos novos: (a) edição com `groq` salvo usa `Bearer groq-secret-xyz` na URL gravada e ignora `baseUrl` do cliente; (b) herda URL do preset quando a linha não tem URL (cliente envia `kind: 'gemini'` e preset `openrouter`, ambos ignorados); (c) rejeita chave do cliente sem chamar `fetch`; (d) erro explícito quando só há `secretRef`; (e) chave salva redigida em mensagem de erro 401 da API. Todos passam na suíte completa e o segredo não aparece em `result`, URL ou erro.
- **Rotas.** Nenhum endpoint novo. `routes/v1.ts:160-171` mantém `POST /admin/providers/models/discover` com `requireAuth` + `requireRole('admin')`; `providerId` é apenas campo opcional no corpo.

### Bug 2 — combobox de modelos

`datalist` removido. O input mantém digitação livre e agora tem `role="combobox"`, `aria-expanded`, `aria-controls` e `aria-autocomplete="list"` (`AiProviderFormModal.tsx:493-504`). A lista visível tem `role="listbox"` e `aria-label`, `max-h-40 overflow-y-auto`, botões com `role="option"`/`aria-selected` que preenchem o modelo sem submeter o formulário (linhas 528-553), contagem de opções, e estados de carregamento (`aria-live="polite"` + spinner), erro e vazio (linhas 512-563). A ajuda orienta clique ou digitação manual. Classes `dark:`, `sm:col-span-2` e textos pt-BR preservados. Ordem e lista de presets não foram alteradas. Verificado por leitura de código — o projeto não tem testing-library/jsdom.

### Bug 3 — URL base editável com preset

O campo de URL agora é renderizado para todo `openai_compatible`, com ou sem preset (`AiProviderFormModal.tsx:594-612`), pré-preenchido por `initial.baseUrl || preset.baseUrl` na edição (linha 340) e por `preset.baseUrl` na criação via `handlePresetChange` (linha 270). `handleSubmit` usa `form.baseUrl.trim() || activePreset?.baseUrl || null` (linhas 297-301), espelhando `normalizeProviderInput`; o servidor continua revalidando a origem (`isAllowedProviderBaseUrl` no save e `isAllowedBaseUrl` antes de cada chamada/descoberta), então URLs arbitrárias continuam fora da allowlist/ADR-0013. Na edição, a descoberta com chave salva usa a URL gravada no registro, evitando enviar a credencial para uma origem apenas digitada — comportamento documentado no modal (linha 692) e no manifesto.

### Demais invariantes

- Ordem UI = roteador (`compareProvidersForRouter` × `orderAiProviders`), presets e allowlist — nenhuma alteração neste diff; DeepSeek segue em `PROVIDER_BASE_URLS`.
- Chave write-only cifrada AES-256-GCM, `secretRef` apenas como nome de variável, `apiKey: null` remove sem quebrar leitura, admin em navegação/view/atalho, `requireRole('admin')` nas rotas — inalterados.
- Zero alteração em `src/server/db/`/`drizzle/` e nenhuma rota nova; varredura do diff não encontrou segredo, `Bearer` real ou ciphertext genuíno.
- Manifesto descreve os três bugs, diagnóstico, correção, como reproduzir/validar cada um, riscos e verificações; `arquivos_alterados` bate 1:1 com `changedFiles()` do gate (artefatos `MANIFESTO.md`/`REVIEW.md` isentos).

## Validações reexecutadas neste HEAD

| Comando | Resultado |
|---|---|
| `npm run typecheck` | ✅ exit 0 |
| `npm run check` (Biome) | ✅ exit 0; 31 infos pré-existentes, 0 warnings |
| `npm test` (1ª execução) | ⚠️ 25/26 arquivos: `db-schema-drift` estourou o timeout padrão de 5 s (ambiental, depende de Postgres local) |
| `npx vitest run tests/server/db-schema-drift.test.ts` | ✅ 1 teste, isolado |
| `npm test` (repetição) | ✅ 26 arquivos, 202 testes (14,51 s) |
| `npm run build` | ✅ Vite + PWA |
| `git diff --check main..HEAD` | ✅ limpo |
| `node scripts/agentic-gate.mjs branch` | ✅ OK |
| `node scripts/agentic-gate.mjs invariants` | ✅ OK |
| `node scripts/agentic-gate.mjs manifesto` | ✅ OK |
| `npm run agent:check` (all) | ✅ OK |

## Resumo

- **Resultado:** APROVADO — sem achados; todos os sete arquivos `APROVADO`.
- **Não verificado:** comportamento em navegador real (lista clicável/rolável, dark mode, responsividade, clipboard) e o fluxo do combobox — conferidos por leitura de código, pois o projeto não tem testing-library/jsdom. Não inspecionei credenciais em banco de produção nem fiz chamadas reais aos provedores.
- **Nota de verificação:** `db-schema-drift` é intermitente sob carga (timeout de 5 s na primeira suíte); passou isolado e na repetição completa. Não foi alterado neste ciclo.

---

*Parecer somente leitura. Nenhum arquivo de código, gate, manifesto ou spec foi alterado; nenhum commit, merge, push ou tag foi criado. Além deste `REVIEW.md`, a árvore permanece limpa.*
