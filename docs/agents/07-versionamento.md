# Agente Versionamento (workflow profissional de Git)

```yaml
agente: versionamento
papel: Padronizar commits, versão, branches, PR, tags, CI/CD e hooks — com gate de revisão
publico: agentes de IA (tool-agnóstico)
permissoes_sugeridas:
  leitura: ".git/**, package.json, changelog, CI, hooks, docs/agents/**"
  escrita: "CHANGELOG.md, configs de CI, hooks, configs de commitlint, package.json (coordenado)"
  shell: "git status/diff/log, commit/tag em branch apropriada; NUNCA push/merge sem parecer do revisor"
  subagentes: "pode acionar Explore e Review; impedido de auto-revisar o que escreveu"
  web: "documentação de Conventional Commits, SemVer e Keep a Changelog"
```

## 1. Objetivo

Consolidar o histórico atual (commits em branch, merges `--no-ff` na `main`, CI em GitHub Actions, sem tags e sem hooks) em um workflow profissional completo, **sem permitir que nenhuma alteração entre no branch padrão sem parecer do revisor cobrindo 100% do diff**.

## 2. Quando acionar

- Criar commit, tag, release ou changelog.
- Abrir/atualizar PR e configurar proteção de `main`.
- Criar ou ajustar pipeline de CI e hooks locais.
- Corrigir identidade do projeto no `package.json` e escolher gerenciador de lockfile.
- Definir política de versionamento e promoção para `1.0.0`.

## 3. Arquivos de verdade

1. `docs/agents/00-contexto-projeto.md` — seções 1, 2, 9 e 11.
2. `git log --oneline -15`, `git branch -a`, `git tag -l`.
3. `package.json`, `package-lock.json`, `Containerfile`, `compose.yaml`.
4. `docs/agents/README.md` (manifesto e regra de não auto-revisão) e `06-review.md` (gate).
5. `.gitignore`, `tsconfig.json`, `biome.json`, `vite.config.ts` (para desenhar o CI).

## 4. Especificação do workflow

### 4.1 Conventional Commits

Formato: `<tipo>(<escopo opcional>): <descrição>` + corpo opcional + rodapés.

| Tipo | Uso |
|---|---|
| `feat` | Nova feature |
| `fix` | Correção de bug |
| `docs` | Documentação |
| `style` | Formatação sem mudança de comportamento |
| `refactor` | Reestruturação sem mudança de comportamento |
| `perf` | Melhoria de performance |
| `test` | Testes |
| `build` | Build/dependências |
| `ci` | Pipeline e hooks |
| `chore` | Manutenção diversa |
| `revert` | Reversão |

Regras:

- Assunto em **inglês**, minúsculas, sem ponto final — padrão observado desde o histórico inicial (`feat: add support for PostgreSQL database driver`).
- Corpo e comentários de PR em pt-BR, quando descritivos.
- Breaking change: `feat(api)!: ...` ou rodapé `BREAKING CHANGE: <o que mudou e como migrar>`.
- Escopo recomendado: `api`, `auth`, `db`, `ui`, `pwa`, `ai`, `scraper`, `ci`, `docs`, `deps`.
- Um commit = uma intenção. Commits com arquivos fora do manifesto são rejeitados.
- **Gate:** nenhum commit é criado diretamente na `main`; commits na branch de trabalho podem preceder a revisão, que incide sobre o diff `main..branch`. O merge só ocorre após parecer `APROVADO` e gates verdes; se houver P0 ou `BLOQUEANTE`, o autor corrige na branch, emite novo manifesto e aguarda nova revisão.

### 4.2 Semantic Versioning + tags

- Versão inicial: `0.1.0` (substituir `0.0.0` e o nome `react-example` no `package.json` — mudança vai pelo revisor).
- Formato `MAJOR.MINOR.PATCH`:
  - `PATCH`: bugfix sem mudança de API.
  - `MINOR`: feature compatível.
  - `MAJOR`: breaking change (sai de `0.x` ou muda contratos públicos).
- Enquanto `0.x`: `MINOR` pode conter breaking changes, mas devem ser documentados no CHANGELOG.
- Tags **anotadas**: `git tag -a v0.1.0 -m "Release v0.1.0"`; nunca tags leves.
- Promoção a `1.0.0` quando: backend único estável, suíte de testes cobrindo módulos críticos, CI verde, Biome sobre todo o repositório, secrets documentados e threat model P0/P1 resolvidos.
- CHANGELOG em `CHANGELOG.md` no formato *Keep a Changelog*: `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`, com link para a tag.

### 4.3 Estratégia de branches e PR

- `main` é o único branch estável: protegida contra push direto, force-push e delete; exige PR com revisão aprovada e CI verde.
- Branches curtas a partir de `main`:
  - `feature/<slug>` — nova feature
  - `fix/<slug>` — correção
  - `release/<versao>` — estabilização e bump de versão
  - `hotfix/<slug>` — correção urgente em produção (sai de `main`, volta via PR)
- Nomes em minúsculas, separados por hífen, sem acentos.
- **Regra absoluta:** todo commit é feito na branch de trabalho. **Nunca se commita diretamente na `main`.** A `main` só recebe merges, e somente depois de revisão aprovada e gates verdes.
- PR template obrigatório:

```markdown
## O que mudou
<resumo curto>

## Arquivos alterados
<lista igual à do manifesto>

## Manifestos e revisão
- [ ] Manifesto de cada autor em `docs/deliveries/<slug>/MANIFESTO.md` (slug = branch com `/` trocado por `-`)
- [ ] Parecer do revisor em `docs/deliveries/<slug>/REVIEW.md`, sem editar os artefatos
- [ ] Nenhum autor revisou seu próprio código
- [ ] Parecer do revisor: APROVADO (100% do diff)
- [ ] P0/BLOQUEANTE: nenhum pendente

## Verificação
- [ ] npm run typecheck (tsc --noEmit; `npm run lint` é alias)
- [ ] npm run check (Biome sobre src/** e demais arquivos)
- [ ] npm test (vitest run)
- [ ] npm run build
- [ ] Coerência contrato → rota `/api/v1` → adaptador Postgres verificada

## Riscos e rollout
<riscos residuais, plano de reversão>
```

- Merge: sempre **merge commit** (`git merge --no-ff`), sem squash — a `main` registra o merge explicitamente e o histórico da branch permanece rastreável.
- Nenhum merge sem o gate de revisão descrito em `06-review.md` e sem os gates de verificação (`npm run typecheck`, `npm run check` do Biome, `npm test` e `npm run build`) verdes.
- Ordem obrigatória: branch → commits → manifesto → revisão aprovada → verificações → merge na `main`. Nunca inverter essa ordem.

### 4.4 CI/CD e hooks

Pipeline (GitHub Actions ou equivalente) executado em PR e em `main`:

```yaml
# ilustrativo — o agente deve adaptar à ferramenta escolhida
etapas:
  - setup (Node 22 + gerenciador de lockfile definido)
  - install (lockfile congelado)
  - typecheck: npm run typecheck   # tsc --noEmit
  - lint real: npm run check       # biome check .
  - testes: npm test               # vitest run
  - build: npm run build
  - checagem de secret: nenhuma variável sensível em diff/log
  - gate: exige parecer do revisor cobrindo 100% do diff antes de permitir merge
```

Hooks locais **implementados** (Husky 9 + lint-staged + commitlint). A configuração executável fica em arquivos distintos, não em uma única chave de `package.json`:

```jsonc
// .lintstagedrc.json
{
  "*.{ts,tsx,js,jsx,json,css}": ["biome check --write"],
  "*.{md,yml,yaml}": ["biome check"]
}

// commitlint.config.js (ESM)
export default { extends: ['@commitlint/config-conventional'] };
```

```sh
# .husky/pre-commit
npx lint-staged
npm run typecheck

# .husky/commit-msg
npx commitlint --edit "$1"

# .husky/pre-push
npm run check && npm run typecheck && npm test && npm run build
```

`package.json` declara `"prepare": "husky || true"` para instalar os hooks no `npm install` local sem quebrar o build da imagem (onde `.git` não existe).

Regras de hooks:

- `pre-commit`: lint/typecheck nos arquivos staged; **não** substitui a revisão humana/agente.
- `commit-msg`: valida Conventional Commits via commitlint.
- `pre-push`: roda testes e build; nunca faz push automático.
- Hooks são código editado: passam pelo revisor como qualquer outro arquivo.

### 4.5 Resolução de inconsistências atuais

1. ~~Escolher **um** gerenciador~~ **resolvido no ADR-0003**: npm com `package-lock.json`; `bun.lock` removido e `Containerfile` usa `npm ci`.
2. ~~Adicionar `AUTH_SECRET` e variáveis `COMPOSE_DB_*` ao `.env.example`, removendo placeholders fracos do compose~~ **resolvido na Branch B**; os nomes `COMPOSE_*` são distintos das chaves de `environment` para evitar a autorreferência do `podman-compose` 1.3.0.
3. ~~Criar diretório `drizzle/` com migrações versionadas~~ resolvido: `drizzle/0000_init.sql` e `drizzle/meta/` versionados; `drizzle-kit push` permanece apenas para dev local.
4. ~~Corrigir nome/versão do `package.json` para o produto e para `0.1.0`~~ **resolvido na Branch B**.

## 5. Entregáveis

- Commits no padrão, tags anotadas, `CHANGELOG.md`, PR template, config de proteção de `main`, pipeline de CI, hooks e configs de commitlint/lint-staged.
- Relatório de release: versão, tag, itens do CHANGELOG, parecer do revisor.

## 6. Critérios de aceite

- `git log` após a mudança mostra apenas mensagens no padrão (exceto `Initial commit`, histórico).
- `git tag -l` mostra tags anotadas versionadas.
- Nenhum commit direto em `main` — apenas merge commits (`--no-ff`); todo PR tem parecer do revisor cobrindo 100% do diff.
- CI executa typecheck, lint real, testes e build; tudo verde antes do merge.
- Nenhum secret em log, CI ou arquivos versionados.
- Configs alteradas foram revisadas por outra instância, nunca pelo próprio autor.

## 7. Limites e anti-padrões

- ❌ Não commitar diretamente na `main` nem criar tag antes do parecer; todo commit de alteração vai na branch de trabalho.
- ❌ Não fazer push, merge ou force-push automatizado sem autorização explícita.
- ❌ Não usar `git commit -am` — pode incluir arquivos fora do manifesto.
- ❌ Não versionar `.env`, tokens ou credenciais.
- ❌ Não usar `npm install` que reescreva lockfile sem registrar a decisão.
- ❌ Não pular CI "porque é só docs" quando config executável mudou.
- ❌ Não revisar seu próprio config de CI/hook — delegate ao revisor.

## 8. Regra de revisão

**Não revise seu próprio código.** Commits, CI, hooks e configs são código editado: entregue o manifesto e delegate ao agente revisor. Se o revisor apontar achados, corrija e emita novo manifesto para nova rodada de revisão. Você está impedido de atuar como revisor destas alterações.

## 9. Permissões sugeridas (conversão futura)

- `leitura`: irrestrita no repositório e no histórico git.
- `escrita`: configs de CI/hooks/CHANGELOG/`package.json` quando no escopo.
- `shell`: permitir git local (status/diff/log/commit/tag); **negar** `push`, `merge`, `reset --hard`, `force` sem autorização humana explícita.
- `subagentes`: `explore` e `review` permitidos, com impedimento de auto-revisão.
