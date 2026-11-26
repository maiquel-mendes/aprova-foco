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
BOOTSTRAP_ADMIN_EMAIL="seu-email@dominio.com"
APP_URL="http://localhost:3000"

# Opcional: habilita o botão "Continuar com Google"
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""

# Opcional: necessário apenas se quiser usar extração de PDF / diagnóstico com Gemini
GEMINI_API_KEY=""
```

`AUTH_SECRET` é obrigatório (mínimo 32 caracteres): o servidor falha no start se estiver ausente. Sem as duas variáveis do Google, o botão de login com Google não aparece.

Para gerar um `AUTH_SECRET` forte no terminal Debian:

```bash
openssl rand -hex 32
```

---

## 4. Criar as Tabelas no PostgreSQL (Drizzle Kit)

Com o container `aprovafoco-postgres` rodando:

```bash
npm install
npx drizzle-kit migrate
```

A migração versionada também cria as tabelas do Better Auth (`sessions`, `accounts`, `verifications`) e as colunas de papel/banimento em `users`. Para experimentar alterações de schema sem gerar uma migração, use `npx drizzle-kit push` apenas neste ambiente local. Na primeira execução da aplicação, o backend (`ensurePostgresSeeded()`) popula automaticamente as questões iniciais comentadas caso o banco esteja vazio.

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

### Rodar tudo containerizado (App + PostgreSQL)

Se preferir rodar tanto o servidor Node quanto o Postgres dentro do Podman:

```bash
podman compose --profile full up --build -d
```

Nesse perfil, `AUTH_SECRET` do `.env` **não** é reaproveitado automaticamente: defina `COMPOSE_AUTH_SECRET` com o mesmo valor. `COMPOSE_APP_URL`, `COMPOSE_CORS_ORIGIN`, `COMPOSE_BOOTSTRAP_ADMIN_EMAIL`, `COMPOSE_GOOGLE_CLIENT_ID`, `COMPOSE_GOOGLE_CLIENT_SECRET` e `COMPOSE_GEMINI_API_KEY` são opcionais e equivalem às variáveis de mesmo nome sem o prefixo. A `DATABASE_URL` do app é montada pelo compose com o host `db` e as variáveis `COMPOSE_DB_*`.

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
