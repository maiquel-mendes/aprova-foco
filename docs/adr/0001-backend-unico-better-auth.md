# 0001 — Backend único: Express + Drizzle + Postgres + Better Auth; fim do Firebase

- Status: **Aceito**
- Data: 2026-11-25
- Relacionados: [0002](./0002-biome-tooling.md), [0003](./0003-lockfile-e-ci.md), `../agents/00-contexto-projeto.md`, `../agents/05-security.md`

## Contexto

O AprovaFoco nasceu com dois drivers de dados equivalentes: Firebase/Firestore no cliente e Postgres/Drizzle no servidor, ambos atrás de `src/repositories/contracts.ts`. A paridade é manual e cara: cada feature precisa de duas implementações, duas rotas de autorização e dois conjuntos de regras.

As divergências já apareceram três vezes (`createForumPost`/`saveChatMessage`, `MockExamSubmitPayload`, `VITE_DATA_DRIVER=api`), e o threat model registrou dois achados P0 que existem por causa do dual-driver: `requireRole` só efetivo no modo Postgres (S1) e bootstrap de admin por e-mail fixo em três lugares (S2).

O projeto está em MVP de custo zero e não há dados reais no Firestore. A manutenção de dois backends é o maior custo de atenção do projeto e a maior fonte de bugs silenciosos.

## Decisão

1. **Um único backend:** Express + Drizzle + Postgres. `src/repositories/contracts.ts` permanece como fronteira tipada HTTP entre a UI e o servidor, deixa de ser contrato de dois drivers. Haverá apenas um adaptador sobre a API HTTP (nome-alvo `ApiRepository`; o equivalente hoje é `HttpApiRepositories`, em `src/repositories/api/`).
2. **Autenticação própria com Better Auth**, usando o adaptador Drizzle (`provider: 'pg'`):
   - e-mail/senha com scrypt nativo do Node;
   - Google OAuth;
   - sessões no Postgres;
   - plugin `admin` para papéis `user`/`editor`/`admin`, substituindo o bootstrap por e-mail fixo.
3. **Apple adiado.** O Apple Developer Program custa US$ 99 por ano de assinatura ao programa (fonte: página oficial de inscrição da Apple), o que é incompatível com o MVP de custo zero. Reavaliar se houver receita ou publicação de app nativo iOS (onde o Sign in with Apple pode ser exigido).
4. **Verificação de e-mail desligada no MVP.** Não há provedor SMTP e `requireEmailVerification` exige `sendVerificationEmail`. Com a verificação desligada, não há e-mails de verificação; o link de **reset de senha** é logado no console em dev (callback `emailAndPassword.sendResetPassword`). Isto é dívida técnica explícita, não esquecimento: antes de qualquer release com usuários reais, adicionar provedor de e-mail ou reverter a decisão em novo ADR.
5. **Corte limpo do Firestore.** Não existe dado real a migrar. Remover `firebase`, `firebase-admin`, `@firebase/eslint-plugin-security-rules`, `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`, `src/lib/firestoreDb.ts`, `src/lib/workspace.ts`, `src/repositories/firebase/**`, `FirebaseAuthAdapter` e o modo `firebase` de `src/repositories/index.ts` e `src/server/db/client.ts`.
6. **WebSocket sem token na query string:** validar a sessão no `upgrade` com `auth.api.getSession({ headers: fromNodeHeaders(req.headers) })` (fecha o achado S4).
7. A feature "sincronização com Google Workspace" (botões de Calendar/Drive em `src/components/DashboardView.tsx`) depende do Firebase e será removida neste corte. O backup local em JSON permanece. Se a integração voltar, será implementada via Google OAuth em ADR próprio.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Manter dual-driver "por enquanto" | Custo de paridade cresce com cada feature; as divergências e os P0 já estão presentes no MVP. |
| Auth0 / Clerk / Firebase Auth como serviço | Dependência de vendor e custo de plano; contraria custo zero e backend próprio. |
| Escrever auth próprio do zero (JWT + sessões + OAuth) | Repete o que Better Auth resolve, com risco de segurança a cargo do projeto. |
| Implementar Apple desde já | US$ 99/ano sem usuários ou receita; adiar não bloqueia Google nem e-mail/senha. |
| Migrar dados do Firestore | Desnecessário: não há dado real. |

## Consequências

**Positivas**

- Fim das três divergências conhecidas e dos achados S1/S2 por construção.
- Redução de ~3,3 mil linhas, de duas dependências de runtime (`firebase`, `firebase-admin`) e de uma de desenvolvimento (`@firebase/eslint-plugin-security-rules`); uma única suíte de testes, sem paridade firebase/postgres.
- Autorização passa a existir em um só lugar (middleware + sessão do Better Auth), auditável de ponta a ponta.
- Estrutura de autenticação pedida (Google + Apple no futuro + e-mail/senha) fica pronta sem vendor lock-in.

**Negativas / riscos**

- `localJwt.ts` e `middleware/auth.ts` serão substituídos; testes escritos para eles hoje seriam descartados. A frente de testes começa por `validateOfficialScrapeUrl` e pelo middleware de sessão novo.
- A remoção do Firebase é uma mudança grande e atômica: exige revisão integral e CI verde antes do merge na `main`.
- Sem verificação de e-mail, recuperação de conta e prova de posse do e-mail ficam sem proteção até que um provedor de e-mail seja adotado. Aceito somente enquanto não houver usuários reais.
- O `Dashboard` perde a sincronização com Google Workspace até eventual reimplementação.

## Plano de implementação (fora deste ADR)

1. Branch A: Biome + lockfile + CI (ADR-0002 e 0003).
2. Branch B: Better Auth convivendo com o auth atual, schema/migração, e-mail/senha + Google, testes de sessão/RBAC.
3. Branch C: corte atômico do Firebase e do modo dual-driver.
4. Apple e verificação de e-mail: ADRs futuros, quando houver custo justificável.

## Estado de implementação (atualizado na Branch C)

- **Concluído na Branch A:** Biome, `package-lock.json`, CI e primeira suíte Vitest (ADR-0002 e ADR-0003).
- **Concluído na Branch C:** corte atômico do Firebase/Firestore e do dual-driver. Restam apenas Express + Drizzle + Postgres; `DATA_DRIVER`/`VITE_DATA_DRIVER`, `DataDriver`, `IAuthProvider.mode`, `signInWithGoogle`, `getWorkspaceAccessToken`, `supportsGoogleWorkspace` e a integração Google Calendar/Drive foram removidos. `requireRole` passa a valer em todas as rotas.
- **Ainda pendente (Branch B):** itens 2 e 6 da Decisão — Better Auth com Google, sessões no Postgres e validação da sessão no upgrade WebSocket. Até lá, `localJwt.ts` e `LocalApiAuthAdapter` continuam como auth provisória. O fallback efêmero de `AUTH_SECRET` e o token na query string do WebSocket seguem como dívida registrada em `../agents/05-security.md`.
- O plano original previa B antes de C; a execução real inverteu a ordem a pedido do operador. Nenhuma decisão arquitetural mudou: o corte preservou a auth local existente até a chegada do Better Auth.
