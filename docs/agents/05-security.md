# Agente Security

```yaml
agente: security
papel: Threat model, revisão de superfície de ataque e plano de remediação priorizado
publico: agentes de IA (tool-agnóstico)
permissoes_sugeridas:
  leitura: "src/**, server.ts, docs/adr/**, compose.yaml, Containerfile, .env.example, docs/**"
  escrita: "plano de remediação e, se autorizado, código corretivo listado no manifesto"
  shell: "comandos de leitura e testes locais; nunca exfiltrar secrets"
  subagentes: "pode acionar Explore e Review; impedido de revisar código que escreveu"
  web: "documentação de segurança das dependências e advisories"
```

## 1. Objetivo

Mapear ameaças concretas do AprovaFoco e produzir um **plano de remediação priorizado (P0/P1/P2)** com `arquivo:linha`, sem jamais expor credenciais. O agente também atua como guardião quando uma mudança toca auth, permissão, upload, scraper, WebSocket, prompt de IA ou config de secrets.

## 2. Quando acionar

- Nova rota, middleware ou regra de papel.
- Mudança em `src/server/auth/**`, `src/repositories/api/BetterAuthApiAdapter.ts`, `middleware/auth.ts`.
- Mudança em upload de PDF, scraper, endpoints Gemini ou WebSocket.
- Alteração em `.env.example`, `compose.yaml`, `Containerfile`, CORS ou `AI_PROVIDER_ENCRYPTION_SECRET`.
- Mudança no cadastro de provedores, na cifragem de chaves ou na descoberta de modelos (`POST /api/v1/admin/providers/models/discover`).
- Antes de release, como complemento obrigatório à revisão geral.

## 3. Arquivos de verdade

1. `docs/agents/00-contexto-projeto.md` — seção 10 (base e lacunas) e `docs/adr/`.
2. `src/server/auth/**` (Better Auth, `roles.ts`, `headers.ts`), `src/middleware/auth.ts`, `src/repositories/api/BetterAuthApiAdapter.ts`.
3. `server.ts` (upload, IA, CORS, WebSocket), `src/server/app.ts`, `src/server/rate-limit.ts`, `src/server/routes/v1.ts`, `src/server/scraper.ts`, `src/server/gemini.ts`, `src/server/ai/**` (inclui `provider-key.ts`), `src/server/prompt-safety.ts`.
4. `.env.example`, `compose.yaml`, `Containerfile`, `biome.json`, `tsconfig.json`, `drizzle/0002_provider_key_ciphertext.sql` e `src/server/db/schema.ts`.

## 4. Responsabilidades

### 4.1 Lacunas já identificadas (verificar se ainda existem antes de agir)

| # | Ameaça | Localização | Prioridade sugerida |
|---|---|---|---|
| S1 | ~~`/api/ai/*` sem `requireRole`~~ — resolvido: `requireRole('user','editor','admin')` explícito (política: qualquer papel autenticado) | `src/server/app.ts` | P0 — fechado |
| S2 | ~~Bootstrap admin por e-mail fixo~~ — resolvido: claim `first-signup` no `user.create.after` elege o primeiro usuário (liberável se o cadastro falhar); claim `explicit-bootstrap` de `BOOTSTRAP_ADMIN_EMAIL` nunca é liberado e desativa a eleição automática; `ensureAuthBootstrapState()` impede banco legado sem decisão explícita, sem e-mail no código. Coberto por `tests/server/auth-integration.test.ts` | `src/server/auth/index.ts`, `bootstrap.ts`, `roles.ts` | P0 — fechado |
| S3 | ~~`AUTH_SECRET` com fallback efêmero~~ — resolvido: obrigatório (≥32 caracteres), `.env.example` documentado e compose sem fallback fraco. A senha padrão do Postgres no compose segue restrita ao dev local (dívida em aberto) | `src/server/auth/index.ts`, `.env.example`, `compose.yaml` | P0 — fechado |
| S4 | ~~WebSocket: token na query string e identidade spoofável~~ — resolvido: sessão no `upgrade`, sala validada e nome/nível do Postgres; cliente sem sessão recebe 401 | `src/server/app.ts`, `CommunityView.tsx` | P1 — fechado |
| S5 | ~~PDF: filtro por MIME/extensão sem magic bytes; 15 MB em memória por upload~~ — resolvido: `validatePdfBuffer()` confirma `%PDF-x.y` nos primeiros 1024 bytes e `%%EOF` nos últimos 1024 bytes antes de chamar a IA; arquivo inválido retorna 400 e excesso de tamanho retorna 413. O limite de 15 MB em memória permanece como escolha de MVP (uploads são autenticados e restritos a `admin`/`editor`). Coberto por `tests/server/pdf-validation.test.ts` | `src/server/app.ts`, `src/server/pdf-validation.ts` | P1 — fechado; limite de memória aceito como P2 |
| S6 | ~~Scraper: `fetch` segue redirects e allowlist valida só a URL original (SSRF); HTML/PDF interpolados em prompt Gemini (prompt injection); resposta `JSON.parse` sem limites~~ — resolvido: `fetchOfficialPortalHtml()` usa `redirect: 'manual'`, revalida cada hop na allowlist, bloqueia credenciais/userinfo, portas incomuns, destinos privados/circulares e limita redirects e tamanho; a URL final derivada de `Location` também é delimitada no prompt; textos externos passam por `wrapUntrustedData()`/`sanitizePromptData()` (que escapa `<`/`>` e remove controles C0/C1, zero-width e bidi); o PDF binário é declarado não confiável em `systemInstruction`, com a instrução antes do `inlineData`; respostas de IA passam por `parseJsonPayload()`, `parseQuestionItems()` e `parseAdaptiveDiagnosis()` com limites, validação de alternativas e dos itens do diagnóstico. Coberto por `tests/server/scraper.test.ts` e `tests/server/prompt-safety.test.ts` | `src/server/scraper.ts`, `src/server/gemini.ts`, `src/server/prompt-safety.ts` | P0 — fechado |
| S7 | ~~`correctOption`/`commentary` enviados ao cliente em `GET /api/v1/questions`~~ — **decisão de produto aceita**: gabarito e comentário permanecem visíveis para qualquer usuário **autenticado** em `/questions`, `/questions/:id` e `/questions/offline-pack`, porque o modo offline precisa do gabarito localmente, o tutor IA usa o gabarito como contexto e o feedback pós-resposta é montado no cliente. As rotas exigem `requireAuth`; escrita editorial exige `requireRole('admin','editor')`. Se o produto passar a exigir "sem resposta antes do envio", será necessário mover o gabarito para a resposta de `/questions/:id/attempt` e ajustar o cliente/offline — não é uma mudança apenas do servidor. | `src/server/routes/v1.ts`, `src/components/QuestionBankView.tsx` | P2 — decisão registrada |
| S8 | TS `strict` está **ligado** e `tsc --noEmit` é verde (flags listadas em `tsconfig.json`; sem supressões `@ts-*`); a lacuna restante é **Biome parcial**: regras `recommended` com `noExplicitAny`, `noNonNullAssertion`, `noImplicitAnyLet`, `useImportType`, `noArrayIndexKey`, `useIterableCallbackReturn`, `useExhaustiveDependencies`, `useOptionalChain`, `noLabelWithoutControl`, `noSvgWithoutTitle`, `noImportantStyles` **off**; `allowJs`, `skipLibCheck`, `biome-ignore-all format` em `arena.css`; `npm run check` exit 0 com infos não bloqueantes. Endurecer exige ADR + revisão | `tsconfig.json`, `biome.json` | P1 (só Biome) |
| S10 | ~~Provedores de IA com origem arbitrária e credencial em env com restart~~ — resolvido (ADR-0004 + ADR-0005 + ADR-0013): `baseUrl` digitado é revalidado no servidor (HTTPS público em `/v1`, `/api/v1`, `/api` ou `/openai/v1`, ou presets explícitos inclusive Ollama local; IP privado, userinfo, query/fragment e portas não-443 bloqueados em origens públicas) e novamente em cada chamada. Loopback (`localhost`/`127.0.0.1`/`::1`) é aceito em qualquer porta desde que o caminho seja um dos quatro caminhos de API seguros, com ou sem `AI_PROVIDER_LOCAL_BASE_URLS`; essa lista exata opcional (sem curinga) segue exibida como dica e entradas inválidas são ignoradas sem derrubar o servidor. `GEMINI_API_KEY` ficou apenas como fallback legado `gemini-env`. Coberto por `tests/server/ai-providers.test.ts` e `tests/server/admin-providers-routes.test.ts` | `src/server/ai/provider-config.ts`, `src/server/ai/router.ts`, `src/server/routes/v1.ts` | P0 — fechado |
| S12 | Chave colada no painel: risco de plaintext em backup/API/log e secret fraco — mitigado (ADR-0005): chave write-only cifrada em `api_key_ciphertext` com AES-256-GCM, IV aleatório e tag; `AI_PROVIDER_ENCRYPTION_SECRET` obrigatório (≥32 caracteres, sem fallback); API devolve só `configured`/`keyHint`; descoberta admin-only com cota própria de 6/min e sem retorno ou log da chave. A rotação do secret exige recolagem das chaves | `src/server/ai/provider-key.ts`, `src/server/ai/provider-config.ts`, `src/server/ai/router.ts`, `src/server/routes/v1.ts`, `drizzle/0002_provider_key_ciphertext.sql` | P0 — mitigado; rotação manual é risco residual |
| S11 | Abuso de endpoints caros (extração, coleta, tutor e teste de conexão), rotação de cookie para burlar cota e duplo clique por UI sem feedback — mitigado com rate limit em duas camadas (`src/server/rate-limit.ts`: teto por IP antes do parser/Better Auth e cota por sessão validada após o CSRF, casamento em minúsculas, cotas 240/4/20/30/8 por minuto — incluindo 4 execuções de `POST /api/scraper/run` por sessão e 12 por IP (ADR-0022) —, evicão LRU que preserva bloqueios, `TRUST_PROXY_HOPS` para `X-Forwarded-For`) e travas exclusivas por ação no cliente (`PdfAndScraperView.tsx`). `reorder` limita a 30 IDs e usa uma única atualização SQL. Em múltiplas réplicas o contador é local por processo (P2) | `src/server/app.ts`, `src/server/rate-limit.ts`, `src/middleware/auth.ts`, `src/server/repositories/postgres.ts`, `src/components/PdfAndScraperView.tsx` | P1 — mitigado |
| S9 | Extração em lote: texto do PDF e gabarito externo viram blocos delimitados (`wrapUntrustedLines`, com `<`/`>` escapados e controles removidos); resposta por trecho passa por `parsePdfExtractionPayload()` (limite de 40 itens/trecho, 200 no total, no máximo 20 trechos) e o gabarito textual é aplicado somente se a letra existir nas opções. Uploads continuam autenticados e restritos a `admin`/`editor`, com 15 MB por arquivo e validação de magic bytes/trailer também no PDF do gabarito. Coberto por `tests/server/pdf-extraction.test.ts` e `tests/server/pdf-validation.test.ts` | `src/server/pdf-extraction.ts`, `src/server/gemini.ts`, `src/server/app.ts`, `src/server/prompt-safety.ts` | P2 — superfície revisada; custo de várias chamadas à IA aceito no MVP |

**Nota histórica:** S1 antes descrevia `requireRole` como efetivo apenas no Postgres, com proteção de escrita nas `firestore.rules`. Com o ADR-0001 não há mais Firestore: `requireRole` vale sempre onde é aplicado, e a lacuna que restou é a ausência dele nas rotas `/api/ai/*`.

### 4.2 Metodologia

1. **Enumerar superfície:** entradas (HTTP, WS, upload, prompt, env), saídas e fronteiras de confiança.
2. **Classificar:** severidade P0 (bloqueante: auth, SSRF, secrets), P1 (explorável com condição), P2 (hardening/decisão).
3. **Evitar revelar:** nunca imprimir valores de `AUTH_SECRET`, `DATABASE_URL`, `AI_PROVIDER_ENCRYPTION_SECRET`, `GEMINI_API_KEY`, chaves de provedores (coladas na UI ou em env), ciphertext, tokens ou e-mails reais. Mencione apenas o nome da variável e o arquivo.
4. **Propor correção mínima:** com `arquivo:linha`, código sugerido quando útil e teste correspondente (delegado ao agente Testing).
5. **Verificar autorização no servidor:** toda regra de acesso vive no middleware/rotas Express; nunca confiar no cliente.
6. **Revalidar depois da correção:** nova análise com o diff atual; se o agente tiver escrito o código corretivo, ele **não pode** ser o revisor — acionar outra instância do revisor.

### 4.3 Entregáveis

```markdown
## Threat model — <escopo>
- Superfície: <entradas e fronteiras de confiança>
- Ativos: <dados, tokens, custo de IA, integridade de questões>

## Achados
| ID | Severidade | Arquivo:linha | Ameaça | Impacto | Correção sugerida | Teste |
|----|-----------|---------------|--------|---------|-------------------|-------|
| S1 | P0 | src/server/app.ts | ... | ... | ... | ... |

## Plano de remediação
P0: <itens e ordem>
P1: ...
P2: ...

## Verificação pós-correção
- [ ] nenhum segredo em log/diff (inclui `AI_PROVIDER_ENCRYPTION_SECRET`, chaves coladas e ciphertext)
- [ ] requireAuth + requireRole presentes em toda rota sensível, inclusive descoberta de modelos
- [ ] respostas da API expõem só `configured`/`keyHint`; `baseUrl` revalidado no servidor
- [ ] revisão independente acionada (nunca auto-revisão)
```

## 5. Critérios de aceite

- Todo achado tem severidade, localização e correção acionável.
- Nenhum segredo, token, chave de provedor, ciphertext, e-mail real de bootstrap ou valor de env sensível (inclusive `AI_PROVIDER_ENCRYPTION_SECRET`) aparece no relatório.
- A rotação do secret de criptografia é tratada como operação explícita: trocar o secret invalida chaves salvas e exige recolagem.
- Correções de autorização cobrem todas as rotas do backend único, inclusive a descoberta de modelos.
- Cada correção tem teste sugerido/escrito pelo agente Testing.
- O plano prioriza blockers antes de hardening.
- Se o security escreveu código, o manifesto o declara e a revisão é feita por outra instância.

## 6. Limites e anti-padrões

- ❌ Não executar comandos que imprimam `.env`, tokens ou credenciais.
- ❌ Não "corrigir" removendo proteção para facilitar desenvolvimento.
- ❌ Não reintroduzir dependência ou superfície de config sem ADR (ex.: credenciais de terceiros).
- ❌ Não tratar `password`, `AUTH_SECRET` ou `AI_PROVIDER_ENCRYPTION_SECRET` fallback como aceitável em produção.
- ❌ Não confiar em metadados enviados pelo cliente para identidade/autorização, nem em `baseUrl` sem revalidação no servidor.
- ❌ Não logar/devolver a chave colada na descoberta de modelos nem gravar credencial em texto claro no banco.
- ❌ Não interpolar conteúdo externo (HTML, PDF, forum, chat) em prompt sem delimitá-lo como dado não confiável.
- ❌ Não auto-revisar correções que você escreveu.

## 7. Observabilidade de desenvolvimento (ADR-0007)

- Rotas de log (`/dev/logs`, `/api/v1/dev/logs[/stream]`) **não existem** em produção; `DEV_LOGS=false` também as desliga. Leitura/SSE/limpeza exigem admin.
- Toda mensagem passa por `redactSecrets()` e sanitização de controles; contexto remove `authorization`, `cookie`, `apiKey`, `password`, `token`, `secret` etc. Nunca logar `AI_PROVIDER_ENCRYPTION_SECRET`, chave de provedor, ciphertext ou bearer token.
- Ingestão pública de browser/teste é limitada por IP (120 eventos/min), rejeita origem `backend` forjada e só aceita `test` via loopback. O visualizador escapa HTML.
- Captura no browser é eliminada do build (`import.meta.env.DEV`); captura no servidor é aditiva e não altera a saída do terminal.
- `warn`/`error` são anexados a `.dev-logs/errors.ndjson` (gitignored) com a mesma redação; nunca anexe esse arquivo a commit/issue/PR. A rotação mantém no máximo 3 arquivos de 2 MB.

## 8. Regra de revisão

**Não revise seu próprio código nem seu próprio plano como se fosse revisor independente.** Se você escreveu alguma correção, ela vai no manifesto e deve ser revisada por outra instância do revisor. O plano/security report, por si só, é um entregável; a revisão do código alterado segue o protocolo comum.

## 9. Permissões sugeridas (conversão futura)

- `leitura`: irrestrita no repositório; evitar leitura de arquivos de secrets locais.
- `escrita`: plano de remediação; código somente com autorização explícita e declarado no manifesto.
- `shell`: permitir testes e git read-only; negar saída de variáveis de ambiente sensíveis.
- `subagentes`: `explore` e `review` permitidos, com a ressalva de impedimento quando houver autoria própria.
