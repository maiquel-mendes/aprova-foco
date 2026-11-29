---
agente: developer
branch: fix/provedores-edicao-modelos
base: main
arquivos_alterados:
  - src/components/AiProviderFormModal.tsx
  - src/components/AiSettingsView.tsx
  - src/repositories/contracts.ts
  - src/server/ai/router.ts
  - src/server/repositories/PostgresRepository.ts
  - src/server/routes/v1.ts
  - tests/server/ai-providers.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - git diff --check main..HEAD
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - npm run agent:check (executado; depende apenas do REVIEW.md do QA)
backend_afetado: sim
delegado_para_revisao: qa
---

# Manifesto — fix/provedores-edicao-modelos

**Branch:** `fix/provedores-edicao-modelos` (criada de `main` em `20a8578`)
**Base:** `main` (`20a8578`)
**Data:** 2026-11-28
**Autor:** agente developer (OpenCode)

## Objetivo

Corrigir três bugs relatados na área **Configurações > IA**:

1. **Edição com chave salva:** “Buscar modelos” exigia uma chave digitada mesmo quando o provedor já tinha credencial cifrada gravada.
2. **Lista de modelos invisível:** o seletor era um `datalist`, que não mostra a lista de forma clicável/rolável quando a busca encontra vários modelos.
3. **URL de preset bloqueada:** provedores instalados a partir de preset exibiam a URL base como texto fixo (“Vem do preset selecionado”), sem possibilidade de ajuste.

Nenhuma mudança de schema, nenhum endpoint novo e nenhuma alteração nos presets ou na allowlist anti-SSRF (ADR-0013).

## Bug 1 — descoberta com credencial já salva

### Diagnóstico

`AiProviderFormModal.loadModels` enviava apenas `form.apiKey`, que é sempre vazio na edição (campo write-only). `discoverProviderModels` (`src/server/ai/router.ts`) exigia chave quando o preset ou a regra geral a pediam, sem consultar a credencial cifrada do provedor.

### Correção

- `IAiProvidersRepository.discoverModels` aceita `providerId?: string | null` (`src/repositories/contracts.ts`). O adaptador cliente serializa o campo via `apiFetch`; o adaptador servidor repassa ao mesmo `discoverProviderModels`. A rota `/admin/providers/models/discover` continua a mesma — o parâmetro é opcional no corpo e a guarda `requireRole('admin')` permanece.
- No modal, **edição sem chave digitada** envia `providerId`. Se o admin cola outra chave, o pedido segue o caminho antigo (sem `providerId`), usado apenas para testar essa chave; nada é gravado sem o save explícito.
- No servidor, com `providerId`: a chave vem de `resolveProviderApiKey` sobre o registro gravado; tipo, preset e URL base também vêm do registro (com fallback da URL para o preset, mesma regra de `normalizeProviderInput`). Chave e URL enviadas pelo cliente são rejeitadas/ignoradas, para que a chave cifrada não possa ser redirecionada a uma origem escolhida pelo cliente.
- `secretRef` legado continua sendo **apenas metadado**: se não há ciphertext, a descoberta falha com mensagem explícita e não tenta `GEMINI_API_KEY`. O campo de chave e a ajuda no modal documentam esse comportamento.
- A assinatura do cache de descoberta inclui `providerId` (digest SHA-256 truncado), separando “chave salva” de “chave digitada”. Segredo continua fora de `Map`, logs, resposta e testes; erros Passam por `redactSecrets`.

### Como reproduzir / validar

1. Abrir **Configurações > IA** como admin, editar provedor com chave salva (por exemplo, Groq).
2. Clicar em **Buscar modelos** com o campo de chave vazio: deve preencher a lista, sem pedir chave.
3. Confirmar que a requisição ao servidor contém `providerId` e `apiKey: ''`, e que a resposta não contém a chave.
4. Testes de regressão em `tests/server/ai-providers.test.ts`: chave cifrada salva usada no `Authorization`; chave/URL do cliente ignoradas; URL herdada do preset quando a linha não tem URL; recusa de chave do cliente com `providerId`; erro claro quando só existe `secretRef`; redação da chave salva em mensagem de erro da API.

## Bug 2 — combobox de modelos visível

### Diagnóstico

`input` com `list="ai-provider-model-options"` + `<datalist>` depende de comportamento do navegador e não exibe a lista de forma confiável quando há vários modelos.

### Correção

- `datalist` removido. O campo de texto continua livre para digitar o identificador e agora tem `role="combobox"`, `aria-expanded`, `aria-controls` e `aria-autocomplete="list"`.
- Lista visível logo abaixo (`role="listbox"`), com `max-h-40 overflow-y-auto`, um botão por modelo (`role="option"`, `aria-selected`, `type="button"` para não submeter o formulário) e contagem de opções.
- Estados: carregando (`aria-live="polite"` + spinner), erro (texto vermelho no bloco, além do `role="alert"` global), vazio (mensagem orientando a buscar ou digitar) e preenchido (modelos descobertos + sugeridos pelo preset, sem duplicatas).
- pt-BR, dark mode e grid responsiva (`sm:col-span-2`) preservados.

### Como reproduzir / validar

1. Cadastrar/editar provedor com chave válida e clicar em **Buscar modelos**.
2. Enquanto busca: indicador “Buscando modelos…”. Depois: lista rolável com todos os modelos retornados e os sugeridos do preset.
3. Clicar em um modelo: o campo assume o identificador e a opção fica marcada. Digitar manualmente continua funcionando.
4. SemModelos/erro: conferir mensagem de estado vazio e de falha, sem quebrar o formulário.
5. O projeto não tem testing-library/jsdom; este item é verificado por leitura de código e registrado nos riscos.

## Bug 3 — URL base editável com preset

### Diagnóstico

O campo era renderizado somente quando `!activePreset`; com preset, a URL era um `<div>` com texto “Vem do preset selecionado”.

### Correção

- O `input` de URL base é renderizado para todo provedor `openai_compatible`, com ou sem preset, pré-preenchido por `initial.baseUrl || preset.baseUrl` na edição e por `preset.baseUrl` na criação a partir de preset.
- `handleSubmit` usa `form.baseUrl.trim() || activePreset?.baseUrl || null`, espelhando `normalizeProviderInput` — nunca apaga a URL do preset só porque o campo ficou vazio.
- Ajuda contextual avisa que o valor veio do preset e pode ser ajustado. A revalidação no servidor (`isAllowedProviderBaseUrl` em `normalizeProviderInput` e `isAllowedBaseUrl` antes de cada chamada/descoberta) permanece intacta; URLs arbitrárias continuam fora da allowlist.
- Na edição, “Buscar modelos” com chave salva usa a URL **gravada**; para testar uma URL alterada é preciso salvar antes. Isso evita o envio da chave cifrada para uma origem apenas digitada no formulário.

### Como reproduzir / validar

1. Instalar um preset (por exemplo, OpenCode Zen) e editar o provedor: a URL `https://opencode.ai/zen/v1` aparece em um campo editável, não como texto fixo.
2. Alterar a URL para origem não allowlistada (ex.: `http://169.254.169.254/latest/meta-data`) e salvar: servidor rejeita com “URL base não autorizada”.
3. Alterar para outra origem HTTPS permitida, salvar e confirmar que a descoberta e as chamadas usam a nova URL.

## Mudanças por arquivo

| Arquivo | Mudança | Motivo |
|---|---|---|
| `src/components/AiProviderFormModal.tsx` | `providerId` no contrato de descoberta e no digest do cache; `loadModels` usa chave salva na edição; combobox visível com estados vazio/carregando/erro; URL base editável com preset e fallback no submit; ajuda sobre `secretRef` e chave salva | Corrigir os três bugs sem expor segredo e manter acessibilidade/responsividade |
| `src/components/AiSettingsView.tsx` | `handleDiscoverModels` repassa `providerId` opcional | Manter o contrato único via `getRepositories()` |
| `src/repositories/contracts.ts` | `providerId?: string | null` e `preset?: string | null` em `discoverModels` | Contrato único entre cliente e servidor |
| `src/server/ai/router.ts` | `discoverProviderModels` resolve chave/tipo/preset/URL do registro quando há `providerId`; recusa chave do cliente nesse caminho; erro explícito para `secretRef` sem ciphertext; redaction da chave salva | Bug 1, sem exfiltração e sem fallback de env em linhas do banco |
| `src/server/repositories/PostgresRepository.ts` | Assinatura de `discoverModels` alinhada ao contrato | Adaptador servidor |
| `src/server/routes/v1.ts` | Comentário explicitando `providerId` como parâmetro opcional do corpo; rota e permissão inalteradas | Documentar a extensão sem novo endpoint |
| `tests/server/ai-providers.test.ts` | 5 testes de regressão da descoberta com chave salva, fallback de URL do preset, recusa de chave do cliente, `secretRef` sem ciphertext e redação de erro | Proteger a correção no servidor |

## Segurança e invariantes preservados

- Chave continua write-only e cifrada com AES-256-GCM; nunca em resposta, log, cache em claro ou teste.
- Nenhuma credencial nova é gravada pela descoberta: a rota permanece somente leitura.
- Permissão `requireRole('admin')` mantida na rota; UI restrita a admin.
- Ordem da UI igual à do roteador; presets e allowlist intactos; nenhuma mudança de schema; nenhum endpoint novo.

## Verificações executadas

| Comando | Resultado |
|---|---|
| `npm run typecheck` | ✅ zero erros |
| `npm run check` | ✅ exit 0 |
| `npm test` | ✅ suíte completa aprovada |
| `npm run build` | ✅ build concluído |
| `git diff --check main..HEAD` | ✅ sem erros |
| `node scripts/agentic-gate.mjs branch` | ✅ OK |
| `node scripts/agentic-gate.mjs invariants` | ✅ OK |
| `node scripts/agentic-gate.mjs manifesto` | ✅ OK |
| `npm run agent:check` | ⚠️ executado; falha apenas pelo `REVIEW.md` do QA (parecer pendente, não escrito pelo autor). O script já roda `all`; não passar `all` como argumento extra. |

Teste direcionado: `npx vitest run tests/server/ai-providers.test.ts` → 31 testes aprovados.

## Riscos residuais

- **UI sem teste automatizado:** o projeto não usa `@testing-library`/jsdom; combobox, dark mode, responsividade, clipboard e o fluxo real do modal foram verificados por leitura de código.
- **Descoberta na edição usa a configuração gravada:** uma URL recém-digitada só passa a valer para “Buscar modelos” depois de salva. Isso é deliberado para não enviar a chave cifrada para uma origem ainda não validada/gravada.
- **`secretRef` legado:** permanece metadado sem fallback; provedores antigos sem ciphertext exigem colar e salvar a chave antes de usar a descoberta.
- **Navegador real:** dark mode, responsividade e comportamento do `role="listbox"` não foram exercitados em navegador.

## Itens para QA / revisor independente

1. Editar provedor com chave salva e clicar em “Buscar modelos” sem digitar chave: deve listar modelos sem erro de credencial.
2. Confirmar que a requisição com `providerId` não aceita substituir chave ou URL pelo cliente e que o segredo não aparece em resposta, log ou erro.
3. Conferir que o `providerId` com `secretRef` legado e sem ciphertext falha com mensagem explícita, sem consultar `GEMINI_API_KEY`.
4. Verificar lista clicável/rolável de modelos, estados de carregamento, erro e vazio, e que o campo continua aceitando digitação manual.
5. Editar provedor com preset e confirmar que a URL base aparece editável e pré-preenchida, que salvar URL fora da allowlist é rejeitado e que a descoberta usa a URL gravada.

---

*Este manifesto não é um relatório de revisão. O parecer independente é de responsabilidade do QA/revisor (read-only, sem editar artefatos). Nenhum merge, push, tag ou alteração no GitHub foi realizado nesta entrega.*
