---
agente: developer
session_id: "ses_ddbd65e7effeAZE2tr9WyOEydS"
branch: feature/gestao-provedores-ia
base: main
arquivos_alterados:
  - docs/adr/0015-gestao-provedores-ia.md
  - docs/adr/README.md
  - specs/gestao-provedores-ia-openbot.md
  - src/App.tsx
  - src/components/AiConnectionBadge.tsx
  - src/components/AiCredentialsTable.tsx
  - src/components/AiProviderCard.tsx
  - src/components/AiProviderFormModal.tsx
  - src/components/AiProviderList.tsx
  - src/components/AiSettingsView.tsx
  - src/components/PdfAndScraperView.tsx
  - src/lib/ai-provider-ordering.ts
  - src/server/ai/provider-config.ts
  - src/server/ai/router.ts
  - src/server/repositories/postgres.ts
  - src/server/routes/v1.ts
  - src/types.ts
  - tests/client/ai-provider-ordering.test.ts
  - tests/server/admin-providers-routes.test.ts
  - tests/server/ai-providers.test.ts
  - tests/server/ai-providers-repository.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npm run build
  - git diff --check
  - node scripts/agentic-gate.mjs branch
  - node scripts/agentic-gate.mjs invariants
  - node scripts/agentic-gate.mjs manifesto
  - npm run agent:check (all — executado; falha apenas por REVIEW.md pendente, ver abaixo)
backend_afetado: sim
delegado_para_revisao: qa
---

# Manifesto — feature/gestao-provedores-ia

**Branch:** `feature/gestao-provedores-ia` (criada de `main` em `6971eee`)
**Base:** `main` (`6971eee`)
**Data:** 2026-11-28
**Autor:** agente developer (OpenCode)

## Objetivo

Extrair a gestão de provedores de IA de `PdfAndScraperView.tsx` para uma área dedicada **Configurações > IA**, inspirada no modelo mental do OpenBot: um **modelo principal**, uma fila ordenada de **modelos de backup** e uma tabela de **chaves e credenciais**. A tela mostra o estado de conexão de cada provedor, mantém a chave write-only cifrada e oferece apenas o nome da variável legada para cópia. A ordem exibida é exatamente a ordem efetiva usada pelo roteador, sem mudanças no comportamento de custo (gratuito antes de pago).

**Complemento solicitado pelo produto:** incluir na lista todos os provedores autoconfiguráveis no estilo OpenCode — provedores/gateways em que o admin só cola a chave (ou nenhuma, nos servidores locais). A lista "Provedores prontos" passa a exibir 20 presets e abre o formulário já pré-preenchido com `baseUrl`, modelo, aplicações e flag de agregador do preset escolhido.

## Divergência de caminho do manifesto

O pedido original indicava `docs/deliveries/gestao-provedores-ia/MANIFESTO.md`. O gate `scripts/agentic-gate.mjs` deriva o diretório de `branch.replaceAll('/', '-')`, o que exige `docs/deliveries/feature-gestao-provedores-ia/MANIFESTO.md`. O caminho canônico do gate prevaleceu; a divergência está registrada aqui para auditoria. Nenhum artefato foi criado no caminho alternativo.

## Decisões aplicadas (Q1–Q6)

- **Q1 — Reordenação restrita ao mesmo tier.** `moveProviderWithinTier` e `promoteProviderWithinTier` em `src/lib/ai-provider-ordering.ts` só trocam vizinhos de `tier` igual. O comparador `compareProvidersForRouter` replica `orderAiProviders` (`gratuito → pago → prioridade → slug`); a UI usa `sortProvidersForRouter` para exibir a mesma ordem do roteador, inclusive para provedores inativos/sem credencial.
- **Q2 — `secretRef` legado preservado.** `AiProviderItem.secretRef` passou a ser devolvido por `publicProvider` (apenas o nome da variável). A UI oferece "Copiar nome da variável"; nunca copia, exibe ou registra o valor. A remoção de chave cifrada usa `apiKey: null` explícito no PATCH e mantém o `secretRef` como origem alternativa.
- **Q3 — Reasoning effort fora do ciclo.** Nenhuma coluna, payload ou controle de UI foi adicionado.
- **Q4 — Endpoints existentes bastam.** `/admin/providers` (list/create/patch/delete/reorder), presets, `models/discover` e `:id/test` reaproveitados; nenhuma rota nova.
- **Q5 — Acesso admin.** Nova seção, item de navegação, atalho "Configurar IA" e guarda de renderização restritos a `role === 'admin'`; as rotas já usavam `requireRole('admin')`.
- **Q6 — Concorrência último-que-salva-ganha.** Sem versão, sem lock otimista; documentado como risco.

## Provedores autoconfiguráveis (complemento)

Critério adotado: preset com `baseUrl` e modelos conhecidos, protocolo já suportado pelo roteador (Chat Completions ou Gemini) e URL base aceita pela allowlist anti-SSRF. Não foi criado campo `autoConfigurable`: **todos** os presets de `PROVIDER_PRESETS` são autoconfiguráveis por definição, e `PROVIDER_PRESETS_WITHOUT_KEY` continua marcando os que dispensam credencial.

- **Já existentes (10):** `openrouter`, `groq`, `cerebras`, `openai`, `anthropic`, `mistral`, `deepseek`, `gemini`, `ollama`, `omniroute`.
- **Adicionados (10):** `opencode` (OpenCode Zen, agregador), `xai`, `together`, `fireworks`, `moonshot`, `dashscope`, `nvidia`, `huggingface` (agregador), `lmstudio` e `vllm` (locais, sem chave).
- **Segurança inalterada:** a chave continua write-only/AES-256-GCM; o formulário pré-preenchido não grava nem expõe credencial. A descoberta de modelos reusa `/models/discover`, revalidando a origem no servidor. Nenhum segredo real em teste, log ou resposta de API.
- **Escopo deliberado:** provedores que exigem OAuth de dispositivo ou credenciais compostas (GitHub Copilot, Azure, Bedrock, Vertex) ficaram de fora — não são "colar chave" e exigiriam protocolo novo no roteador.

## Mudanças por arquivo

| Arquivo | Mudança | Motivo |
|---|---|---|
| `docs/adr/0015-gestao-provedores-ia.md` | ADR aceito, movido de `plans/` (gitignored) para o caminho canônico; decisão 10 sobre presets autoconfiguráveis | Registra a decisão de arquitetura no mesmo diff do código |
| `docs/adr/README.md` | Indexação do ADR 0015 como Aceito | Invariante do gate: todo ADR em `docs/adr/` precisa constar no índice |
| `specs/gestao-provedores-ia-openbot.md` | Spec de comportamento e critérios de aceite do recurso | Documentação da entrega, contabilizada pelo gate como arquivo novo |
| `src/App.tsx` | Novo `ActiveSection` `settings`, item "Configurações" (admin-only), guarda de acesso, render de `AiSettingsView`, atalho passado a `PdfAndScraperView` e nav inferior com colunas dinâmicas | Integração da nova área sem quebrar a navegação responsiva |
| `src/components/AiSettingsView.tsx` | Nova view com carga via `getRepositories()`, três blocos, estados loading/erro/vazio, feedback, confirmações, teste, troca de principal e cópia de `secretRef`; bloco "Provedores prontos" com 20 presets e cadastro pré-preenchido | Centro da entrega e lista visível de provedores autoconfiguráveis |
| `src/components/AiProviderCard.tsx` | Card do modelo principal com ações editar/testar/substituir/remover chave/copiar nome da variável/ativar | Bloco A |
| `src/components/AiProviderList.tsx` | Lista de backups com posição na fila, setas de reordenação (mesmo tier), promover, editar, testar, ativar e excluir | Bloco B |
| `src/components/AiCredentialsTable.tsx` | Tabela de credenciais mascaradas, último teste e ações write-only | Bloco C |
| `src/components/AiConnectionBadge.tsx` | Badge unificado de conexão a partir de `lastTestStatus`/`lastTestedAt`/`lastTestError` | Consistência entre os três blocos |
| `src/components/AiProviderFormModal.tsx` | Formulário reorganizado em 5 seções (Identidade; Modelo e atendimento; Conexão e limites; Credencial; Papel na fila), ajuda contextual pt-BR, callback `onSave(payload, role)` e prop `initialPreset` para abrir pré-preenchido | Atende E1–E4, permite escolher principal/backups e agiliza o cadastro dos presets |
| `src/lib/ai-provider-ordering.ts` | Helpers puros de ordenação, elegibilidade, rótulos de credencial, mascaramento e movimentação dentro do tier | Evita duplicar a regra do roteador no cliente |
| `src/components/PdfAndScraperView.tsx` | Removidos estado/handlers/JSX/modal de providers; mantido apenas o botão "Configurar IA" para admin | Extração completa da gestão para a nova área |
| `src/types.ts` | `AiProviderItem.secretRef: string \| null` | Contrato expõe o nome da variável legada sem segredo |
| `src/server/routes/v1.ts` | `publicProvider()` devolve `secretRef` na whitelist pública | Habilita a UI sem expor `apiKeyCiphertext` |
| `src/server/repositories/postgres.ts` | `mapAiProvider()` inclui `secretRef`; `pgUpdateAiProvider()` trata `apiKey === null` como remoção explícita de ciphertext e `keyHint` | Suporte à remoção de chave sem afetar o "manter atual" |
| `src/server/ai/provider-config.ts` | `normalizeProviderInput()` aceita `allowClearApiKey`, retorna `clearApiKey` e não exige chave quando a remoção é explícita; `PROVIDER_BASE_URLS` e `PROVIDER_PRESETS` ampliados para 20 presets autoconfiguráveis | Validação server-side do PATCH e lista única de provedores prontos (inclui `opencode`) |
| `src/server/ai/router.ts` | `envProvider()` inclui `secretRef: 'GEMINI_API_KEY'` | Metadado do provedor legado coerente com o contrato |
| `tests/client/ai-provider-ordering.test.ts` | Testes de ordem, limites de tier, elegibilidade, promoção e rótulos sem segredos reais | Cobre a lógica nova sem dependência de DOM |
| `tests/server/admin-providers-routes.test.ts` | Asserção de que `secretRef` é devolvido e ciphertext nunca vaza | Regressão de segurança da whitelist |
| `tests/server/ai-providers.test.ts` | Teste do conjunto completo de 20 presets, URLs base permitidas, modelos sugeridos, presets sem chave e `opencode` como agregador | Regressão da lista de provedores autoconfiguráveis |
| `tests/server/ai-providers-repository.test.ts` | Teste de remoção explícita com `apiKey: null` preservando `secretRef` | Regressão da remoção de chave |

## Segurança

- Chave continua write-only, cifrada com AES-256-GCM; `keyHint`/`secretRef` são os únicos ecos permitidos.
- Nenhum segredo real em testes, logs, estado global, cache ou área de transferência. O clipboard recebe somente o nome da variável.
- `baseUrl` permanece revalidada no servidor pela regra de loopback do ADR-0013 — nenhuma validação foi relaxada.
- Nenhuma migração de schema, nenhum novo endpoint, nenhum vault e nenhuma mudança no algoritmo de cifragem.

## Verificações executadas

| Comando | Resultado |
|---|---|
| `npm run typecheck` | ✅ zero erros (strict mode) |
| `npm run check` | ✅ exit 0 (1 warning e 31 infos pré-existentes, sem erros) |
| `npm test` | ✅ 26 arquivos, 195 testes aprovados (uma execução anterior teve dois timeouts intermitentes em `rate-limit` e `practice-retake-migration`, ambos verdes na repetição) |
| `npm run build` | ✅ build concluído (Vite + PWA) |
| `git diff --check` | ✅ sem erros |
| `node scripts/agentic-gate.mjs branch` | ✅ OK |
| `node scripts/agentic-gate.mjs invariants` | ✅ OK |
| `node scripts/agentic-gate.mjs manifesto` | ✅ OK |
| `npm run agent:check` (`all`) | ⚠️ executado; falha **apenas** porque `REVIEW.md` ainda não existe (pendência do QA). Autor não escreve parecer. |

Testes direcionados também foram executados: `npx vitest run tests/client/ai-provider-ordering.test.ts tests/server/ai-providers-repository.test.ts tests/server/admin-providers-routes.test.ts` → 3 arquivos, 25 testes aprovados. Durante a sessão, uma execução isolada de `tests/server/practice-retake-migration.test.ts` expirou por timeout no contexto da suíte completa e passou sozinha; a suíte final rodou verde por completo.

## Riscos residuais

- **Concorrência:** último-que-salva-ganha pode sobrescrever edições simultâneas de dois admins (Q6, aceito para o primeiro ciclo).
- **Modelo mental:** promover um provedor pago não o coloca à frente de um gratuito; o feedback avisa quando isso ocorre, mas o admin pode interpretar "principal" como prioridade absoluta.
- **`secretRef` legado:** continua coexistindo com a chave cifrada; a UI sinaliza a origem, mas a migração completa ficou fora do escopo.
- **Clipboard:** o fallback para contextos sem Clipboard API usa `document.execCommand('copy')`; APIs mais recentes são preferidas quando disponíveis.
- **Catálogos externos:** modelos sugeridos para os novos presets são pontos de partida; catálogos de provedores mudam com o tempo. A descoberta via `/models/discover` e a edição manual do modelo são o caminho de atualização, sem dependência de deploy.

## Itens para QA / revisor independente

1. Confirmar que a ordem exibida nos três blocos é idêntica à do roteador (`gratuito → pago → prioridade → slug`), inclusive com provedores desativados.
2. Tentar reordenar através de tiers diferentes e promover um pago: verificar bloqueio de movimento e aviso de preferência por gratuitos.
3. Remover a chave de um provedor com `secretRef`: confirmar PATCH com `apiKey: null`, ausência de ciphertext na resposta e rótulo "usa env".
4. Inspecionar respostas de `/api/v1/admin/providers` e logs: nenhuma chave em claro nem ciphertext devem aparecer; apenas `keyHint` e `secretRef`.
5. Verificar que usuário não-admin não vê o item "Configurações" nem o atalho "Configurar IA", e que as rotas continuam 403.
6. Validar loading, erro (com "Tentar novamente") e vazio nos três blocos, além do dark mode e do layout responsivo (inclusive nav inferior com 5 itens para admin).
7. Confirmar que o modal exibe as 5 seções, que a descoberta de modelos continua funcionando e que `baseUrl` inválida/loopback é rejeitada pelo servidor.
8. Conferir que `npm run agent:check` só fecha após `REVIEW.md` com `revisor != autor`, `resultado: APROVADO` e veredito para os 21 arquivos declarados.
9. Validar que os 20 provedores prontos aparecem na lista, que clicar em `opencode` abre o formulário com `https://opencode.ai/zen/v1`, modelo sugerido e flag de agregador, e que os locais (`ollama`, `lmstudio`, `vllm`, `omniroute`) não exigem chave.
10. Confirmar que a descoberta de modelos e a revalidação de `baseUrl` continuam rejeitando origens fora da allowlist, inclusive para os presets recém-adicionados.

---

*Este manifesto não é um relatório de revisão. O parecer independente é de responsabilidade do QA/revisor (read-only, sem editar os artefatos). Nenhum merge, push, tag ou alteração no GitHub foi realizado nesta entrega.*
