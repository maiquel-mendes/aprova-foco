# Desenvolvimento Local Offline no Debian com Podman + PostgreSQL

O **AprovaFoco** tem **um único backend**: Express + Drizzle + PostgreSQL, com API REST em `/api/v1/*` e autenticação pelo Better Auth em `/api/auth/*` (e-mail/senha e Google OAuth opcional). A camada de **Repositórios de Dados** (`src/repositories/`) e o **Provedor de Autenticação** (`IAuthProvider`) isolam os componentes React do transporte HTTP; não há mais modo Firebase/Firestore nem variável de seleção de driver (ADR-0001).

Todo o stack roda 100% local no Debian com Podman + PostgreSQL.

---

## 1. Pré-requisitos no Debian

Instale o Podman e o suporte a `podman compose` (ou `podman-compose`):

```bash
sudo apt update
sudo apt install -y podman podman-compose nodejs npm
```

---

## 2. Subir o PostgreSQL em Container (Podman)

Na raiz do projeto, suba apenas o banco de dados:

```bash
podman compose up -d db
```

Verifique se o container está saudável (`healthy`):

```bash
podman ps
podman logs aprovafoco-postgres
```

> **Dica Debian / Rootless Podman**: O volume `aprovafoco_pgdata` em `compose.yaml` usa `:Z` para compatibilidade com SELinux/AppArmor e persiste os dados entre reinicializações do container.

> **Compatibilidade com `podman-compose` 1.3.0**: o `compose.yaml` usa variáveis `COMPOSE_DB_USER`, `COMPOSE_DB_PASSWORD` e `COMPOSE_DB_NAME` (com defaults de dev local) em vez de reutilizar `POSTGRES_*`. Isso evita a autorreferência que fazia o container receber literais como `${POSTGRES_USER:-aprovafoco}` e falhar na inicialização. Se seu `.env` ainda contiver `POSTGRES_USER`, `POSTGRES_PASSWORD` ou `POSTGRES_DB`, renomeie essas chaves para `COMPOSE_DB_*` — as antigas não têm mais efeito. Após alterar qualquer valor, recrie o container com `podman compose up -d --force-recreate db` e ajuste `DATABASE_URL`.

---

## 3. Configurar o `.env`

Crie ou edite o arquivo `.env` na raiz do projeto:

```env
DATABASE_URL="postgres://aprovafoco:aprovafoco_dev_local@localhost:5432/aprovafoco"
AUTH_SECRET="gere_um_segredo_aleatorio_com_openssl_rand_hex_32"
# Obrigatório para usar o painel Admin > Providers (mínimo 32 caracteres)
AI_PROVIDER_ENCRYPTION_SECRET="gere_outro_segredo_aleatorio_com_openssl_rand_hex_32"
BOOTSTRAP_ADMIN_EMAIL="seu-email@dominio.com"
APP_URL="http://localhost:3000"

# Opcional: habilita o botão "Continuar com Google"
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""

# Opcional: fallback legado do provedor sintético `gemini-env`; não é necessário
# para provedores cadastrados no painel (suas chaves ficam cifradas no Postgres)
GEMINI_API_KEY=""

# Opcional: lista exata de URLs de loopback exibidas como dica no painel (ADR-0013).
# Omniroute e outros serviços locais já são aceitos com caminho /v1, /api/v1,
# /api ou /openai/v1, sem precisar desta variável nem reiniciar. Somente
# localhost/127.0.0.1/::1, sem curinga; edições do .env exigem reinício para releitura.
AI_PROVIDER_LOCAL_BASE_URLS="http://127.0.0.1:8080/v1"
```

`AUTH_SECRET` é obrigatório (mínimo 32 caracteres): o servidor falha no start se estiver ausente. `AI_PROVIDER_ENCRYPTION_SECRET` também é obrigatório para cadastrar provedores/chaves: a chave mestra é derivada com SHA-256 desse secret e não há fallback inseguro. Sem as duas variáveis do Google, o botão de login com Google não aparece.

Para gerar cada secret forte no terminal Debian:

```bash
openssl rand -hex 32
```

> **Atenção à rotação:** se `AI_PROVIDER_ENCRYPTION_SECRET` mudar, as chaves já salvas deixam de ser descriptografáveis (`configured=false`) e precisam ser recoladas no painel. Não é preciso reiniciar o servidor ao cadastrar ou atualizar provedores/chaves: o cache de 15 s é invalidado nas escritas (a troca do secret, sim, exige reinício).

---

## 4. Criar as Tabelas no PostgreSQL (Drizzle Kit)

Com o container `aprovafoco-postgres` rodando:

```bash
npm install
npx drizzle-kit migrate
```

As migrações versionadas também criam as tabelas do Better Auth (`sessions`, `accounts`, `verifications`), as colunas de papel/banimento em `users` e, em `0002_provider_key_ciphertext.sql`, as colunas `api_key_ciphertext` e `key_hint` de provedores de IA (ADR-0005). Para experimentar alterações de schema sem gerar uma migração, use `npx drizzle-kit push` apenas neste ambiente local. Na primeira execução da aplicação, o backend (`ensurePostgresSeeded()`) popula automaticamente as questões iniciais comentadas caso o banco esteja vazio.

---

## 5. Rodar a Aplicação em Desenvolvimento Offline

```bash
npm run dev
```

Acesse `http://localhost:3000`.
- Na tela de entrada, o sistema exibirá **Entrar** e **Criar conta** com e-mail e senha; **Continuar com Google** aparece apenas se as credenciais OAuth estiverem configuradas.
- O primeiro usuário cadastrado (ou o e-mail definido em `BOOTSTRAP_ADMIN_EMAIL`) recebe automaticamente o papel `admin`.
- **Banco existente:** a aplicação falha no start se o Postgres já tiver usuários do auth antigo e `BOOTSTRAP_ADMIN_EMAIL` não apontar para um usuário real. A Branch B não converte hashes legados (parâmetros scrypt diferentes): use um banco novo ou recrie as contas com o Better Auth após backup.
- Requisições que alteram estado exigem `Origin` confiável (ou `Sec-Fetch-Site: same-origin`); o WebSocket usa a mesma allowlist no handshake.
- A sessão fica em cookie HttpOnly; não é necessário copiar tokens para o front nem para o WebSocket do chat.
- No painel `Administração > Providers`, cole a chave no formulário: ela é cifrada no servidor (AES-256-GCM) e nunca volta na API. A API devolve apenas `configured` e `keyHint`. A descoberta de modelos usa a chave do request; quando encontra modelos, o campo **Modelo** é preenchido com o primeiro e aparece uma lista selecionável acima do campo (o `<datalist>` sozinho não atualiza o popup em alguns navegadores). Se falhar, digite o modelo manualmente.
- O botão **Testar** faz uma sonda mínima (sem JSON schema, `response_format` ou limite artificial de tokens): verifica apenas se a chave/modelo respondem com texto. Falhas com `HTTP 400/401` incluem um trecho curto e redacionado da resposta do provedor para diagnóstico; nenhuma chave é devolvida.
- Cadastrar ou atualizar provedores/chaves não exige reiniciar o servidor (o cache de 15 s é invalidado nas escritas); reinicie ao trocar `AI_PROVIDER_ENCRYPTION_SECRET` (e recole as chaves) ou ao alterar `AI_PROVIDER_LOCAL_BASE_URLS`.
- **Omniroute/serviço local rejeitado com `URL base não autorizada`:** use uma URL de loopback com caminho `/v1`, `/api/v1`, `/api` ou `/openai/v1` (ex.: `http://127.0.0.1:8080/v1`); não é preciso reiniciar. `AI_PROVIDER_LOCAL_BASE_URLS` é opcional e apenas fixa/exibe URLs locais conhecidas como dica no formulário. Se o app roda em container, o `localhost` é o próprio container — use rede host ou um endereço de loopback dentro dele.
- **`Failed query: select count(*)::int from "ai_providers"` ao criar provedor:** a tabela `ai_providers` não existe no banco apontado por `DATABASE_URL`. Aplique as migrações versionadas com `npx drizzle-kit migrate` usando o mesmo `.env` do `npm run dev` (a migração `0001` cria a tabela e a `0002`, as colunas de chave cifrada). Se o banco foi criado só com `drizzle-kit push`, o histórico em `drizzle.__drizzle_migrations` pode estar incompleto — confirme com `select id from drizzle.__drizzle_migrations`.
- **`lastTestError: "Unexpected end of JSON input"`:** era o teste antigo tentando `JSON.parse` de uma resposta vazia com limite de 16 tokens. Atualize para a versão atual; se persistir, o erro agora diz explicitamente que o provedor respondeu sem texto — troque o modelo para um que aceite saída simples.
- **`lastTestError: "Provedor respondeu HTTP 400."` em agregador local:** o detalhe da resposta (redacionado) passa a aparecer na mensagem. Causa confirmada com Omniroute: `openrouter/auto` não está no catálogo ativo (`Model 'auto' is not available...`). Use **Buscar modelos** e escolha um ID listado (ex.: `auto/best-chat`, `auto/best-coding`).
- **`Buscar modelos` falhava com `Unterminated string in JSON at position 256000`:** catálogos grandes eram cortados antes do `JSON.parse`; o limite passou para 2 MB e o JSON é parseado por completo. Se exceder o limite, a mensagem é explícita.

### Acompanhar logs em tempo real (ADR-0007)

Em desenvolvimento (sem `NODE_ENV=production`), faça login como **admin** e abra `http://localhost:3000/dev/logs`. A página mostra, ao vivo e com filtros, eventos de três origens:

- **backend**: `console.error`/`warn`, respostas `4xx/5xx` (inclusive os `catch` das rotas) e exceções de processo;
- **browser**: `error`, `unhandledrejection`, falhas de `apiFetch`, `console.error/warn` e erros de render capturados pelo `ErrorBoundary`;
- **test**: erros e warnings do Vitest quando `DEV_LOG_INGEST_URL` está definido.

Para ver os testes no mesmo painel, mantenha o servidor de dev rodando em outro terminal e execute:

```bash
DEV_LOG_INGEST_URL=http://127.0.0.1:3000/api/v1/dev/logs npm run test:watch
```

Mensagens e contextos passam por redação de segredos; chaves de provedores, ciphertext e tokens nunca aparecem. O buffer do painel é volátil e o botão **Limpar** esvazia apenas a visão global — a ação vale para todos os viewers, mas não apaga o arquivo.

Os eventos `warn`/`error` também são gravados em `.dev-logs/errors.ndjson` (NDJSON, uma linha por evento), dentro do projeto e **gitignored**. Agents de IA e humanos podem ler o histórico mesmo após reiniciar o servidor:

```bash
tail -n 50 .dev-logs/errors.ndjson
# ou, com jq:
tail -n 20 .dev-logs/errors.ndjson | jq -r '[.ts, .source, .level, .message] | @tsv'
```

O arquivo rotaciona em até 3 cópias de 2 MB (`.1`, `.2`, `.3`). Use `DEV_LOG_FILE` no `.env` para outro caminho. Para desligar o recurso, defina `DEV_LOGS=false` no `.env` (servidor) e, se quiser silenciar o browser, `VITE_DEV_LOGS=false`. No perfil `full` do compose o app roda com `NODE_ENV=production`, então as rotas de log e a gravação em disco não existem.

### Rodar tudo containerizado (App + PostgreSQL)

Se preferir rodar tanto o servidor Node quanto o Postgres dentro do Podman:

```bash
podman compose --profile full up --build -d
```

Nesse perfil, `AUTH_SECRET` do `.env` **não** é reaproveitado automaticamente: defina `COMPOSE_AUTH_SECRET` com o mesmo valor. O mesmo vale para o secret do painel de provedores: defina `COMPOSE_AI_PROVIDER_ENCRYPTION_SECRET` com o valor de `AI_PROVIDER_ENCRYPTION_SECRET` (sem valor fixo no compose; obrigatório para salvar chaves) e, opcionalmente, `COMPOSE_AI_PROVIDER_LOCAL_BASE_URLS` com URLs de loopback conhecidas para exibi-las como dica no painel (não é pré-requisito para provedores locais). `COMPOSE_APP_URL`, `COMPOSE_CORS_ORIGIN`, `COMPOSE_BOOTSTRAP_ADMIN_EMAIL`, `COMPOSE_GOOGLE_CLIENT_ID`, `COMPOSE_GOOGLE_CLIENT_SECRET` e `COMPOSE_GEMINI_API_KEY` (fallback legado `gemini-env`) são opcionais e equivalem às variáveis de mesmo nome sem o prefixo. A `DATABASE_URL` do app é montada pelo compose com o host `db` e as variáveis `COMPOSE_DB_*`.

---

## 6. Como apontar o frontend para uma API separada

Toda a interface React consome exclusivamente os contratos em `src/repositories/contracts.ts`:
- `IAuthProvider` (login, registro, Google condicional, signOut — sessão em cookie HttpOnly)
- `IUserRepository`, `IQuestionRepository`, `IPdfImportRepository`, `IScraperRepository`, `IMockExamRepository`, `IDashboardRepository`, `ICommunityRepository`

Para apontar o frontend para uma API própria hospedada em outro servidor:

1. Implemente os endpoints esperados em `src/repositories/api/HttpApiRepositories.ts` (prefixo `/api/v1/*`) ou crie um novo adaptador implementando `IAppRepositories` em `src/repositories/`.
2. Defina no `.env` do frontend:
   ```env
   VITE_API_BASE_URL="https://api.seudominio.com"
   ```
3. Se servir o backend Node incluído em domínio separado, configure também `CORS_ORIGIN="https://app.seudominio.com"`.

---

## 7. Rodar no GitHub Codespace

O repositório traz `.devcontainer/devcontainer.json` e `.devcontainer/docker-compose.yml`. O overlay reaproveita o serviço `db` do `compose.yaml` da raiz (Postgres 16) e cria um workspace com **Node 22**. A raiz do repositório é montada em `/workspaces`, que é o `workspaceFolder` — é ali que os scripts de ciclo de vida e o terminal são executados. O serviço `app` do perfil `full` não é iniciado: o código roda em modo desenvolvimento dentro do Codespace.

1. No GitHub, abra o repositório e escolha **Code → Codespaces → Create codespace on main**.
2. O Codespace monta a raiz do repositório em `/workspaces`, instala as dependências (`npm ci`), sobe o Postgres e aplica as migrações versionadas (`npx drizzle-kit migrate`). A porta **3000** é encaminhada automaticamente. A migração usa a `DATABASE_URL` configurada no serviço `app-dev` do Compose, então não depende do `.env` para rodar.
3. Crie o `.env` na raiz do workspace (`/workspaces`) com os segredos e a URL pública encaminhada pelo Codespace:

   ```env
   DATABASE_URL="postgres://aprovafoco:aprovafoco_dev_local@db:5432/aprovafoco"
   AUTH_SECRET="gere_com_openssl_rand_hex_32"
   AI_PROVIDER_ENCRYPTION_SECRET="gere_outro_valor_com_openssl_rand_hex_32"
   APP_URL="https://NOME-DO-CODESPACE-3000.app.github.dev"
   CORS_ORIGIN="https://NOME-DO-CODESPACE-3000.app.github.dev"
   ```

   Substitua `NOME-DO-CODESPACE` pelo nome real exibido pelo GitHub e ajuste o domínio se a sua organização usar outro domínio de port forwarding. `AUTH_SECRET` e `AI_PROVIDER_ENCRYPTION_SECRET` são obrigatórios e nunca devem ser versionados — `.env*` está no `.gitignore`. Se o proxy do Codespace substituir o IP do cliente e você depender de rate limit por IP, defina `TRUST_PROXY_HOPS=1`.
4. Suba a aplicação:

   ```bash
   npm run dev
   ```

5. Acesse a URL encaminhada da porta 3000. O primeiro cadastro elege o administrador; para fixar outro e-mail, defina `BOOTSTRAP_ADMIN_EMAIL` no `.env` antes do primeiro cadastro.

As migrações já rodam no `postStartCommand` com a `DATABASE_URL` do container. Se você alterar o `.env` depois da criação, reinicie o Codespace (ou reaplique manualmente) para que o servidor releia os valores:

```bash
npx drizzle-kit migrate
```

> **Diferenças em relação ao Podman:** dentro do Codespace o host do banco é `db`, não `localhost`. URLs de provedores locais apontam para o próprio container `app-dev`; se quiser usar um serviço vizinho, use o nome do serviço na rede do compose. Google OAuth e `GEMINI_API_KEY` seguem opcionais. O log de dev (`DEV_LOGS`) funciona normalmente porque o container roda com `NODE_ENV` de desenvolvimento.

---

## 8. Deploy MVP Vercel + Neon (serverless)

O AprovaFoco suporta deploy em **Vercel + Neon** sem alterar o código da aplicação nem quebrar o desenvolvimento local (`npm run dev`, `server.ts`, `compose.yaml`, `Containerfile`).

### O que muda no deploy

- **Entrypoint serverless:** `api/index.ts` reutiliza o mesmo app HTTP (`createHttpApp`) do entrypoint local, sem WebSocket, sem `listen` e sem Vite. É um singleton em módulo; o bootstrap do Better Auth é idempotente e seguro a cada cold start.
- **Pool de banco pequeno:** `src/server/db/client.ts` detecta `VERCEL=1` e monta um pool pg com `max` de `PG_POOL_MAX` (default `1`), `idleTimeoutMillis` de 10 s e `allowExitOnIdle: true` para não exaurir conexões do Neon entre invocações. Em desenvolvimento local o default continua `max 15` e sem `allowExitOnIdle`.
- **Chat ao vivo desabilitado em produção:** o WebSocket `/ws` é anexado apenas quando `isChatEnabled()` é verdadeiro, que por padrão é `false` quando `VERCEL=1`. O Fórum de Dúvidas segue funcionando normalmente. Para reativar no Vercel, defina `CHAT_ENABLED=true` nas variáveis de ambiente do projeto.
- **`/api/health`:** expõe `chatEnabled` para que o cliente descubra se o chat está disponível (consulte `src/lib/chat-enabled.ts`).

### Variáveis de ambiente obrigatórias no Vercel

Defina no projeto da Vercel (ou em `.env` para testes locais de build):

| Variável | Valor sugerido | Obrigatória |
|---|---|---|
| `DATABASE_URL` | String pooled do Neon com `sslmode=require` | Sim |
| `AUTH_SECRET` | `openssl rand -hex 32` (≥ 32 chars) | Sim |
| `AI_PROVIDER_ENCRYPTION_SECRET` | `openssl rand -hex 32` (≥ 32 chars) | Sim (painel de provedores) |
| `APP_URL` | `https://SEU-PROJETO.vercel.app` | Sim (OAuth/callbacks) |
| `CORS_ORIGIN` | `https://SEU-PROJETO.vercel.app` | Sim (CORS com credenciais) |
| `TRUST_PROXY_HOPS` | `1` | Recomendado em Vercel |
| `CHAT_ENABLED` | `true` apenas se quiser reativar o WS no Vercel | Opcional, default `false` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth do Google | Opcional |

> **Atenção:** não versione valores reais. `.env*` está no `.gitignore`. Use o painel da Vercel para injetar os secrets.

### Como funciona o roteamento

`vercel.json` redireciona:

- `/api/*` → função serverless `api/index.ts` (Node.js runtime da Vercel)
- Qualquer outra rota (SPA) → `dist/index.html` (filesystem first; assets servidos normalmente)

O build é `npm run build` (`vite build`) e o output é `dist`.

### Preservação do dev local

Nada do fluxo local muda: `npm run dev` (via `scripts/dev-server.sh` → `tsx server.ts`) continua subindo Express + Vite middleware + WebSocket local na porta 3000, com `compose.yaml` e `Containerfile` intocados. O chat está ON por padrão localmente.

### Boas práticas Neon

- Use o endpoint **pooled** (por `:port` diferente ou `?sslmode=require` no pooled connection string) para não exaurir conexões serverless.
- `PG_POOL_MAX=1` é suficiente para a maioria das cargas do MVP; aumente só se houver concorrência real entre invocações simultâneas.
- A rotação de `AI_PROVIDER_ENCRYPTION_SECRET` exige recolher as chaves no painel Admin > Providers (a chave mestra é derivada com SHA-256 desse secret).

