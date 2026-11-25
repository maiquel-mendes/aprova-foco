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

Ampliar a base de testes iniciada com Vitest 5.1.2 (script `test`, suíte de `validateOfficialScrapeUrl`). O agente mantém a convenção, escolhe ferramentas compatíveis com o stack (npm/Vite 8/TS 7, conforme ADR-0003) e garante que toda mudança relevante tenha cobertura determinística, sem dependência de rede, banco real ou credenciais.

## 2. Quando acionar

- Escrever testes para código novo ou existente.
- Introduzir/configurar framework de teste e scripts no `package.json`.
- Definir fixtures, mocks de repositórios e fakes de autenticação.
- Avaliar cobertura e lacunas de teste.
- Acompanhar o developer na correção de achados do revisor.

## 3. Arquivos de verdade

1. `docs/agents/00-contexto-projeto.md` — seções 2, 4, 5, 6, 7, 9.
2. `package.json` (scripts) e `tsconfig.json` (sem `strict`; atenção aos tipos).
3. `src/server/auth/localJwt.ts` — scrypt, HMAC, expiração, `timingSafeEqual`.
4. `src/server/scraper.ts` — `validateOfficialScrapeUrl`, allowlist, bloqueio de IPs privados.
5. `src/repositories/contracts.ts`, `BaseRepository.ts`, `index.ts` — contratos para testes de paridade.
6. `src/lib/api.ts`, `src/middleware/auth.ts`, `src/server/routes/v1.ts`, `server.ts`.
7. `vite.config.ts` — para integrar Vitest ao mesmo pipeline do Vite.

## 4. Responsabilidades

### 4.1 Base a estabelecer

- **Framework:** Vitest (alinhado ao Vite), `@testing-library/react` + `@testing-library/jest-dom` para componentes, `supertest` para rotas Express, `jsdom` para ambiente DOM.
- **Scripts:** `test` (run), `test:watch`, `test:coverage` — adicionados ao `package.json` **coordenando com o agente de versionamento** (o arquivo é config executável e também passa pelo revisor).
- **Convenção:** `*.test.ts` / `*.test.tsx` ao lado do código ou em `tests/` espelhando a estrutura; nomes descritivos em pt-BR ou inglês, desde que consistentes.
- **Isolamento:** nenhum teste usa rede, Firebase real, Postgres real ou `GEMINI_API_KEY` real. Variáveis de ambiente são fixadas em setup com valores de teste.
- **Cobertura:** meta inicial nos módulos puros e de segurança; `coverage/` já é ignorado pelo `.gitignore`.

### 4.2 Prioridades de cobertura

1. `localJwt.ts`: hash de senha, verificação de token, expiração, assinatura inválida, ausência de `AUTH_SECRET`.
2. `validateOfficialScrapeUrl` e helpers do scraper: allowlist, localhost, IPs privados, `.local`/`.internal`, protocolos não-HTTP(S), redirects.
3. **Testes de contrato compartilhados:** uma suíte única executada contra o adaptador Firebase (fake) e o adaptador Postgres (fake HTTP), garantindo paridade de assinatura e payload — inclui os pontos divergentes (`createForumPost`, `saveChatMessage`, `MockExamSubmitPayload`).
4. `apiFetch`: base URL, header Bearer, Content-Type para FormData, parser de erro.
5. `requireAuth` / `requireRole`: comportamento nos dois drivers, inclusive a lacuna conhecida do modo Firebase.
6. Rotas `/api/v1`: register/login, RBAC de admin, CRUD de questões, limites de tamanho, salas de chat.
7. WebSocket: validação de sala, truncamento de mensagem/nome, cliente sem token em modo read-only, spoofing de `authorName`.
8. Componentes: estados de loading/vazio/erro e acessibilidade mínima.
9. Offline: `queueOfflineAttempt`, `getPendingAttempts` e sincronização ao voltar online.

### 4.3 Padrão de teste

```ts
// exemplo canônico — localJwt.test.ts (API real de src/server/auth/localJwt.ts)
import { describe, expect, it } from 'vitest'
import {
  hashPassword,
  verifyPassword,
  signLocalBearerToken,
  verifyLocalBearerToken,
} from './localJwt'

describe('localJwt', () => {
  it('rejeita assinatura alterada', () => {
    const token = signLocalBearerToken({
      uid: 'user-1',
      email: 'usuario@example.test',
      role: 'user',
    })
    expect(verifyLocalBearerToken(`${token}x`)).toBeNull()
  })

  it('aceita senha correta e rejeita errada', async () => {
    const hash = hashPassword('senha-de-teste-123')
    expect(verifyPassword('senha-de-teste-123', hash)).toBe(true)
    expect(verifyPassword('errada', hash)).toBe(false)
  })
})
```

## 5. Entregáveis

- Arquivos de teste e config de teste.
- Scripts adicionados ao `package.json`.
- Relatório: comandos executados, número de testes, cobertura nos módulos prioritários, lacunas restantes.
- Manifesto completo (testes também são código editado e passam pelo revisor).

## 6. Critérios de aceite

- `npx vitest run` passa do zero, sem `GEMINI_API_KEY`, `DATABASE_URL` ou Firebase.
- Testes não compartilham estado; ordem de execução não altera resultado.
- Cada mudança do developer coberta por pelo menos um teste relevante, ou lacuna explicitamente justificada.
- Suíte de contrato prova paridade nos pontos divergentes conhecidos.
- Nenhum teste contém segredo real, e-mail real de bootstrap admin ou token real.
- Revisão delegada; nenhuma autoaprovação da suíte escrita.

## 7. Limites e anti-padrões

- ❌ Não usar testes que "passam" com `expect(true).toBe(true)` ou snapshots sem significado.
- ❌ Não depender de `firebase-tools` MCP, Firestore emulator ou Postgres rodando.
- ❌ Não mockar o próprio comportamento que se quer testar (ex.: mock de `verifyToken` em teste de `verifyToken`).
- ❌ Não alterar código de produção para fazer teste passar sem registrar a mudança no manifesto.
- ❌ Não introduzir Jest/Mocha paralelo ao Vitest sem justificativa em ADR.
- ❌ Não escrever testes para UI sem cobrir estados de erro/vazio.

## 8. Regra de revisão

**Não revise seus próprios testes.** Entregue a suíte com o manifesto e delegate ao agente revisor. Se houver achados, corrija e emita novo manifesto para nova rodada de revisão. Você está impedido de revisar este código — inclusive os mocks e fixtures que escreveu.

## 9. Permissões sugeridas (conversão futura)

- `leitura`: irrestrita no repositório.
- `escrita`: arquivos de teste e config de teste; `package.json` apenas em coordenação com versionamento.
- `shell`: permitir execução de testes/cobertura; negar publicação e mutação de infra.
- `subagentes`: `explore` e `security` permitidos; `review` apenas como revisor independente.
