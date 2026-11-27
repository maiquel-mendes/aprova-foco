# 0004 — Provedores de IA configuráveis, prioridade gratuita e fallback

> **SUPERSTADO pela [ADR-0005](./0005-chaves-provedores-criptografadas.md).** A decisão env-only abaixo descreve o estado inicial e é mantida como histórico. Para o estado atual — chave colada no painel, ciphertext no Postgres e descoberta de modelos — leia a ADR-0005.

- Status: **Supersetado por 0005**
- Data: 2026-11-26
- Relacionados: [0001](./0001-backend-unico-better-auth.md), [0003](./0003-lockfile-e-ci.md), [0005](./0005-chaves-provedores-criptografadas.md), `../agents/00-contexto-projeto.md`, `../agents/05-security.md`

## Contexto

Hoje o AprovaFoco chama `@google/genai` diretamente em dois módulos (`src/server/gemini.ts` e `src/server/scraper.ts`), ambos com cliente singleton, modelo fixo `gemini-4-hydrogen`, apenas `GEMINI_API_KEY`, sem timeout, retry ou caminho alternativo. Isso impede usar provedores gratuitos/cust-effective, agregadores (OpenRouter) ou modelos locais (Ollama), e faz qualquer indisponibilidade do Gemini quebrar extração de PDF, diagnóstico adaptativo, tutor e coleta em portais.

O painel admin já separa Coleta e Administração em menu lateral, mas não expõe configuração de IA. A política de segurança do projeto (`05-security.md`, anti-padrão "nova superfície de credencial sem ADR") exige decisão formal antes de aceitar chaves pela UI.

## Decisão

1. **Nenhuma chave de API entra no banco ou no navegador (decisão original, superada pela ADR-0005).** O cadastro guardava apenas `secretRef`, o nome de uma variável de ambiente lida somente no servidor (`GEMINI_API_KEY` ou `AI_PROVIDER_<NOME>_API_KEY`). A API devolve `configured: boolean`, nunca o valor. Manter a opção de colar chave no formulário exigiria cofre criptografado e um ADR posterior — fora deste escopo. A ADR-0005 reverteu este ponto: a chave pode ser colada no formulário e é cifrada no servidor antes de persistir.
2. **Tabela `ai_providers`** com metadados: `slug`, `displayName`, `kind` (`gemini` | `openai_compatible`), `model`, `baseUrl`, `secretRef`, `tier` (`free` | `paid`), `priority`, `enabled`, `isRouter` (agregador), `timeoutMs`, `maxOutputTokens`, `lastTestStatus`, `lastTestedAt`, `lastTestError` e auditoria. `secretRef` aceitava apenas `GEMINI_API_KEY` ou `AI_PROVIDER_*` e hoje é coluna legada do fallback `gemini-env` (ADR-0005). O `slug` era imutável nesta decisão; a ADR-0005 passou a gerá-lo automaticamente a partir do nome exibido (normalização Unicode, minúsculas, hífen e sufixo numérico em colisão), sem edição pelo usuário. A migração `0002_provider_key_ciphertext.sql` acrescentou `api_key_ciphertext` e `key_hint`.
3. **Ordem de uso:** habilitados e com chave presente primeiro; `tier = free` antes de `paid`; depois `priority` crescente; desempate por `slug`. Assim os gratuitos têm preferência, mas o admin pode priorizar dentro de cada faixa. Agregadores são provedores `openai_compatible` com `isRouter = true` e não ganham prioridade automática.
4. **Roteador único no servidor** (`src/server/ai/router.ts`) normaliza duas formas de chamada — Gemini SDK e Chat Completions compatível com OpenAI — preservando `prompt-safety.ts`, os parsers e os schemas já existentes. `gemini.ts` e `scraper.ts` passam a chamar o roteador, sem clientes próprios.
5. **Fallback por tentativa:** a cada requisição, o roteador tenta os provedores elegíveis em ordem; erro de rede, timeout, 429 ou 5xx avança para o próximo. Não há retry interno no mesmo provedor. Erro de configuração (401/403/404) também avança, mas é registrado com o `slug` do provedor. Logs nunca incluem chaves, apenas `slug`, `model` e status.
6. **Teste de conexão:** rota admin-only `POST /api/v1/admin/providers/:id/test` executa uma geração mínima (JSON de 1 campo, poucos tokens) com timeout curto e grava `lastTestStatus`, `lastTestedAt` e mensagem sanitizada. A resposta contém `ok`, `latencyMs`, `model` e `error` — nunca a chave.
7. **Segurança de rede:** `baseUrl` de provedor compatível era limitado a uma allowlist fixa de hosts HTTPS conhecidos (OpenRouter, Groq, Cerebras, OpenAI) e a `http://127.0.0.1:11434/v1` para Ollama local. Qualquer outra origem era rejeitada na validação, evitando SSRF a partir de um formulário administrativo. A ADR-0005 manteve o bloqueio e passou a aceitar texto digitado pelo admin desde que revalidado no servidor: HTTPS público em `/v1`, `/api/v1`, `/api` ou `/openai/v1`, além dos presets explícitos (inclusive Ollama local). IP privado, localhost arbitrário, credenciais na URL, query/fragment e portas não-443 continuam proibidos.
8. **Compatibilidade:** quando não há `DATABASE_URL` ou a tabela está vazia, o roteador usa um provedor Gemini implícito baseado em `GEMINI_API_KEY`, com o modelo atual. Instalações existentes continuam funcionando sem migração/imediata configuração; desde a ADR-0005 esse caminho é o fallback legado `gemini-env`.
9. **Endurecimento após revisão independente:** (a) o rate limit tem duas camadas — teto agregado por IP antes do parser de 4 MB e do Better Auth (cobrindo `/api/auth/*`), e cota por sessão validada depois do CSRF; o caminho é normalizado em minúsculas (o Express roteia sem diferenciar caixa) e `X-Forwarded-For` só é aceito com `TRUST_PROXY_HOPS > 0`. A identidade vem do `uid` autenticado, nunca do cookie cru: rotacionar `Cookie` não renova cota, e a consulta da sessão é reaproveitada por `requireAuth`. (b) Sob pressão, o mapa usa evicão LRU que preserva buckets bloqueados, em vez de `clear()`; (c) `reorder` exige no máximo 30 IDs, o conjunto exato dos cadastrados e usa uma única `UPDATE ... CASE` (com retorno antecipado para lista vazia); (d) cache de configuração de 15 s é invalidado em toda escrita; (e) PDF sem camada de texto só usa provedores Gemini (compatíveis não recebem `inlineData`); (f) schemas com raiz `array` são embrulhados em `{items: [...]}` para `response_format: json_object` e desembrulhados antes do parser; (g) chamadas compatíveis usam `redirect: 'error'`, para uma origem permitida não redirecionar o POST para serviço interno; (h) o Gemini implícito de `GEMINI_API_KEY` continua disponível quando os provedores cadastrados não têm chave — hoje restrito ao fallback legado `gemini-env` da ADR-0005. Limites por sessão em janela de 60 s: 240 requisições globais, 20 de IA, 30 de escrita de providers e 8 de teste de conexão, mais 6 para descoberta de modelos (ADR-0005); o teto agregado por IP é 10x maior. O contador é local por instância; em múltiplas réplicas, migrar para contador compartilhado se a pressão exigir.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Salvar chaves CRUDáveis no banco em texto claro | Vazamento em backup/log/API; exige ADR de cofre e criptografia. A ADR-0005 adota ciphertext AES-256-GCM, nunca texto claro. |
| Deixar cada módulo Instanciar seu cliente (status quo) | Duplicação, sem fallback, sem timeout, modelo fixo. |
| Usar apenas OpenRouter (terceiro agregador) | Dependência externa adicional e não atende Ollama local nem Gemini direto. |
| Ordenar apenas por `priority` sem `tier` | Não cumpre a preferência explícita por provedores gratuitos. |
| Permitir `baseUrl` arbitrário | Superfície de SSRF a partir de painel admin; allowlist é mais segura. |

## Consequências

- Todas as chamadas de IA passam a ter timeout e fallback; uma falha transitória de um provedor não derruba a feature.
- Na decisão original, adicionar provedor exigia configurar variável de ambiente e reiniciar o servidor. Desde a ADR-0005, a chave é colada no painel, gravada criptografada e não exige restart: o cache de 15 s é invalidado nas escritas.
- A migração `0001_ai_providers.sql` precisa ser aplicada (`npx drizzle-kit migrate`) antes de usar o painel em produção; para chaves pela UI, aplicar também `0002_provider_key_ciphertext.sql` e definir `AI_PROVIDER_ENCRYPTION_SECRET` (ADR-0005).
- Testes seguem sem rede real e sem segredos: roteador é testado com mocks e banco PGlite com as migrações 0000/0001/0002 e secret determinístico de teste; teste de conexão real só ocorre por ação administrativa explícita.
