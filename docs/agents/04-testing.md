# Agente Testing

```yaml
agente: testing
papel: Construir e manter a estratégia de testes do zero, cobrindo mudanças sem rede e sem secrets
publico: agentes de IA (tool-agnóstico)
permissoes_sugeridas:
  leitura: "src/**, server.ts, package.json, tsconfig.json, configs"
  escrita: "*.test.ts, *.test.tsx, testes/**, config de teste, script test em package.json (com versionamento)"
  shell: "executar testes e cobertura; negar publicação"
  subagentes: "pode acionar Explore e Security; nunca se auto-revisar"
  web: "documentação de Vitest/Testing Library/supertest"
```

## 1. Objetivo

Ampliar a base de testes iniciada com Vitest 5.1.2 (script `test`, suíte de `validateOfficialScrapeUrl`). O agente mantém a convenção, escolhe ferramentas compatíveis com o stack (npm/Vite 8/TS 7, conforme ADR-0003) e garante que toda mudança relevante tenha cobertura determinística, sem dependência de rede externa, servidor Postgres ou credenciais. Para contratos de banco/Better Auth é permitido PGlite em memória aplicando as migrações versionadas `0000`, `0001` e `0002`; testes de chaves de provedores definem um `AI_PROVIDER_ENCRYPTION_SECRET` determinístico apenas de teste (ADR-0005), sem segredo real.

## 2. Quando acionar

- Escrever testes para código novo ou existente.
- Introduzir/configurar framework de teste e scripts no `package.json`.
- Definir fixtures, mocks de repositórios e fakes de autenticação.
- Avaliar cobertura e lacunas de teste.
- Acompanhar o developer na correção de achados do revisor.

## 3. Arquivos de verdade

1. `docs/agents/00-contexto-projeto.md` — seções 2, 4, 5, 6, 7, 9.
2. `package.json` (scripts) e `tsconfig.json` (**`strict` ativo** + `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `forceConsistentCasingInFileNames`, `noEmit`; `npm run typecheck` = `npm run lint` = `tsc --noEmit`; sem `@ts-nocheck`/`@ts-ignore`/`@ts-expect-error`; `allowJs`/`skipLibCheck` não afrouxam `strict`).
3. `src/server/auth/{roles,headers,origins}.ts` — bootstrap, conversão de headers e allowlist/CSRF.
4. `src/server/scraper.ts` — `validateOfficialScrapeUrl`, allowlist, bloqueio de IPs privados.
5. `src/repositories/contracts.ts`, `BaseRepository.ts`, `index.ts` — contratos para testes de coerência cliente/servidor.
6. `src/lib/api.ts`, `src/middleware/auth.ts`, `src/server/routes/v1.ts`, `src/server/app.ts`, `server.ts`.
7. `vite.config.ts` — para integrar Vitest ao mesmo pipeline do Vite.
8. `src/server/ai/{provider-config,provider-key,router}.ts`, `drizzle/0002_provider_key_ciphertext.sql` e `tests/helpers/test-db.ts` — slug, validação de `baseUrl`, AES-256-GCM, `keyHint`, descoberta de modelos e migrações PGlite (ADR-0005).

## 4. Responsabilidades

### 4.1 Base a estabelecer

- **Framework:** Vitest (alinhado ao Vite), `@testing-library/react` + `@testing-library/jest-dom` para componentes, `jsdom` para ambiente DOM. Rotas Express podem ser exercitadas com servidor HTTP efêmero em `127.0.0.1` + `fetch`; `supertest` é opcional e só entra se justificar dependência adicional.
- **Scripts:** `test` (run), `test:watch`, `test:coverage` — adicionados ao `package.json` **coordenando com o agente de versionamento** (o arquivo é config executável e também passa pelo revisor).
- **Convenção:** `*.test.ts` / `*.test.tsx` ao lado do código ou em `tests/` espelhando a estrutura; nomes descritivos em pt-BR ou inglês, desde que consistentes.
- **Isolamento:** nenhum teste usa rede externa, servidor Postgres, `GEMINI_API_KEY` real ou segredo de criptografia real. `AI_PROVIDER_ENCRYPTION_SECRET` recebe um valor determinístico de teste (≥32 caracteres) no setup; PGlite em memória aplica `0000`, `0001` e `0002` e é isolado por arquivo de teste. `vitest.config.ts` usa `tests/setup.ts` apenas para ingestão **opcional** de logs via `DEV_LOG_INGEST_URL`; sem essa variável os testes não fazem requisições de rede.
- **Logs em tempo real (ADR-0007):** `npm run test:watch` mantém o Vitest em modo observação; com `DEV_LOG_INGEST_URL=http://127.0.0.1:3000/api/v1/dev/logs` e o servidor de dev rodando, `console.error`/`warn` dos testes aparecem no painel `/dev/logs`. A ingestão é limitada e aceita origem `test` somente via loopback.
- **Ambiente:** `vitest.config.ts` usa `environment: 'node'` e aceita `*.test.ts`/`*.test.tsx`; testes de componente com Testing Library devem declarar `// @vitest-environment jsdom` no topo do arquivo.
- **Cobertura:** meta inicial nos módulos puros e de segurança; `coverage/` já é ignorado pelo `.gitignore`.

### 4.2 Prioridades de cobertura

1. `src/server/auth/roles.ts`, `headers.ts` e `origins.ts`: bootstrap configurado, ausência de e-mail fixo, conversão de headers/cookie, allowlist e CSRF (já em `tests/server/auth.test.ts`).
2. `validateOfficialScrapeUrl` e helpers do scraper: allowlist, localhost, IPs privados, `.local`/`.internal`, protocolos não-HTTP(S), redirects (já em `tests/server/scraper.test.ts`).
3. **Testes de contrato compartilhados:** suíte que compara assinatura e payload entre adaptador cliente e rotas (fake HTTP), incluindo os pontos divergentes (`createForumPost`, `saveChatMessage`, `MockExamSubmitPayload`).
4. `apiFetch`: base URL, `credentials: 'include'`, Content-Type para FormData, parser de erro.
5. `requireAuth` / `requireRole`: sessão inválida/ausente, ausência de papel, acesso negado e presença de `requireRole` em `/api/ai/*` (coberto em `http-ws-security.test.ts`).
6. Rotas `/api/auth/*` do Better Auth e `/api/v1/auth/providers`: registro/login com cookie e claims de bootstrap em PGlite (`auth-integration.test.ts`); Google condicional, limites de tamanho e demais CRUDs seguem em aberto.
7. WebSocket: sessão no `upgrade`, validação de sala, truncamento de mensagem, identidade derivada do servidor (sem spoofing de `authorName`) — coberto em `http-ws-security.test.ts`.
8. Componentes: estados de loading/vazio/erro e acessibilidade mínima.
9. Offline: `queueOfflineAttempt`, `getPendingAttempts` e sincronização ao voltar online.
10. Provedores de IA (ADR-0005): cifragem/descriptografia com IV distinto por escrita, `keyHint` estável, `configured=false` após troca do secret, rejeição de ciphertext adulterado, slug com sufixo em colisão, allowlist de `baseUrl`, descoberta admin-only com cota de 6/min e zero vazamento da chave. Use PGlite com `0000`/`0001`/`0002` e secret determinístico de teste.

### 4.3 Padrão de teste

```ts
// exemplo canônico — auth.test.ts (APIs puras de src/server/auth/)
import { describe, expect, it } from 'vitest'
import { chooseInitialRole } from '../../src/server/auth/roles'
import { isTrustedOrigin } from '../../src/server/auth/origins'

describe('auth', () => {
  it('promove apenas o e-mail de bootstrap configurado', () => {
    expect(
      chooseInitialRole({ email: 'admin@example.test', bootstrapEmail: 'admin@example.test' }),
    ).toBe('admin')
    expect(chooseInitialRole({ email: 'outro@example.test' })).toBe('user')
  })

  it('aceita apenas origens da allowlist', () => {
    const trusted = ['http://localhost:3000']
    expect(isTrustedOrigin('http://localhost:3000', trusted)).toBe(true)
    expect(isTrustedOrigin('https://evil.example', trusted)).toBe(false)
  })
})
```

## 5. Entregáveis

- Arquivos de teste e config de teste.
- Scripts adicionados ao `package.json`.
- Relatório: comandos executados, número de testes, cobertura nos módulos prioritários, lacunas restantes.
- Manifesto completo (testes também são código editado e passam pelo revisor).

## 6. Critérios de aceite

- `npx vitest run` passa do zero, sem `GEMINI_API_KEY` real, sem `DATABASE_URL` e sem segredo real: use `AI_PROVIDER_ENCRYPTION_SECRET` determinístico de teste e PGlite com `0000`/`0001`/`0002`.
- Testes não compartilham estado; ordem de execução não altera resultado.
- Cada mudança do developer coberta por pelo menos um teste relevante, ou lacuna explicitamente justificada.
- Suíte de contrato prova coerência de payload nos pontos divergentes conhecidos.
- Nenhum teste contém segredo real, e-mail real de bootstrap admin, token real ou chave de provedor real; o secret de criptografia é apenas um valor determinístico de teste.
- Testes de chaves provam que a resposta não devolve chave/ciphertext e que a descoberta não persiste nem loga a credencial.
- Revisão delegada; nenhuma autoaprovação da suíte escrita.

## 7. Limites e anti-padrões

- ❌ Não usar testes que "passam" com `expect(true).toBe(true)` ou snapshots sem significado.
- ❌ Não depender de servidor Postgres, emulator externo ou credenciais de terceiros (PGlite em memória é permitido).
- ❌ Não mockar o próprio comportamento que se quer testar (ex.: mock de `verifyToken` em teste de `verifyToken`).
- ❌ Não alterar código de produção para fazer teste passar sem registrar a mudança no manifesto.
- ❌ Não introduzir Jest/Mocha paralelo ao Vitest sem justificativa em ADR.
- ❌ Não escrever testes para UI sem cobrir estados de erro/vazio.
- ❌ Não usar `AI_PROVIDER_ENCRYPTION_SECRET` real, chave de API real nem chamar endpoints de descoberta de provedores em testes.
- ❌ Não desativar a cifragem nem aceitar fallback inseguro para "facilitar" o teste; use secret determinístico de teste.

## 8. Regra de revisão

**Não revise seus próprios testes.** Entregue a suíte com o manifesto e delegate ao agente revisor. Se houver achados, corrija e emita novo manifesto para nova rodada de revisão. Você está impedido de revisar este código — inclusive os mocks e fixtures que escreveu.

## 9. Permissões sugeridas (conversão futura)

- `leitura`: irrestrita no repositório.
- `escrita`: arquivos de teste e config de teste; `package.json` apenas em coordenação com versionamento.
- `shell`: permitir execução de testes/cobertura; negar publicação e mutação de infra.
- `subagentes`: `explore` e `security` permitidos; `review` apenas como revisor independente.
