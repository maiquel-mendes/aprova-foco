# 0015 — Gestão de provedores de IA em área dedicada "Configurações > IA"

- **Status:** Aceito
- **Data:** 2026-11-28
- **Relacionados:** [0001](./0001-backend-unico-better-auth.md), [0004](./0004-provedores-ia-e-fallback.md) (supersetada), [0005](./0005-chaves-provedores-criptografadas.md), [0006](./0006-local-base-urls-opt-in.md) (supersetada), [0013](./0013-loopback-com-caminho-seguro.md), [0014](./0014-artefatos-entrega-por-branch.md), `../agents/00-contexto-projeto.md`, `../agents/04-testing.md`, `../agents/05-security.md`, `../../specs/gestao-provedores-ia-openbot.md`

---

## Contexto

A gestão de provedores de IA estava embutida em `src/components/PdfAndScraperView.tsx` (~2.300 linhas), uma tela de produto que mistura importação de PDF/scraping com configuração de infraestrutura de IA. Não existia uma área de configuração dedicada. O modelo mental anterior era "prioridade + tier" (gratuito → pago → prioridade → slug, em `orderAiProviders` no roteador `src/server/ai/router.ts`), sem distinção explícita entre "provedor principal" e "modelos de backup".

A tabela `ai_providers` já armazena `slug`, `secretRef`, `apiKeyCiphertext`, `keyHint`, `tier`, `priority`, `enabled`, `lastTestStatus`, `lastTestedAt`, `lastTestError`. Os endpoints existentes em `src/server/routes/v1.ts` (`/admin/providers`, presets, list, :id, models/discover, create, patch, delete, reorder, :id/test) são todos protegidos por `requireRole('admin')`, e `publicProvider` nunca expõe `apiKeyCiphertext`. A chave é write-only e cifrada AES-256-GCM (ADR-0005); `baseUrl` é revalidada no servidor com regra de loopback do ADR-0013.

O produto solicitou uma área dedicada inspirada no OpenBot (principal + backups ordenados, estado de conexão visível, chave mascarada, "copiar nome da variável"), sem criar um vault, sem mudar o algoritmo de cifragem, sem múltiplos modelos por provedor, sem reasoning effort por padrão, sem novos endpoints e sem mudança de schema.

---

## Decisão

1. **Nova área de UI "Configurações > IA"**, acessível apenas a admin (`requireRole('admin')` nos mesmos endpoints atuais), fora de `PdfAndScraperView.tsx`, com três blocos:
   - **Bloco A — Modelo principal:** card destacado com provedor + modelo, badge de conexão (Conectado / Falhou / Nunca testado, alimentado por `lastTestStatus`/`lastTestedAt`/`lastTestError`), credencial mascarada (`keyHint`) com ações Substituir/Remover chave e Copiar nome da variável (`secretRef`), Testar agora, Trocar modelo principal, Ativar/Desativar.
   - **Bloco B — Modelos de backup:** lista ordenada (1º backup, 2º backup…) com mover para cima/baixo, editar, testar, ativar/desativar, tornar principal e excluir. Provedores fora da fila (desativados ou sem credencial) aparecem sinalizados, com posição `null`.
   - **Bloco C — Chaves e credenciais:** tabela provedor × estado da chave (Configurada …xyz / Ausente usa env / Sem chave) × último teste × ações Substituir, Testar, Copiar nome da variável.

2. **Ordem exibida = ordem efetiva do roteador** (`orderAiProviders`: gratuito → pago → prioridade → slug). A UI reordena **apenas dentro do mesmo tier** (Q1, opção a). O algoritmo do roteador não muda. Promoção a principal ocorre dentro do tier e pode não vencer tiers anteriores por causa dessa regra.

3. **Endpoints existentes bastam** (Q4). Nenhum novo endpoint no primeiro ciclo. A combinação `reorder` + `enabled` + `patch`/`create` é suficiente para definir principal e backups. Remoção explícita de chave usa `apiKey: null` no PATCH; ausência do campo continua significando "manter a atual".

4. **Permissão:** mesma dos endpoints atuais, `requireRole('admin')` (Q5). Sem papel separado de gerenciador de IA. A navegação e o atalho "Configurar IA" também são restritos a admin.

5. **Concorrência:** último-que-salva-ganha, sem bloqueio/versão (Q6).

6. **`secretRef` legado mantido para o provedor padrão via env durante a transição; sem migração imediata** (Q2). UI mostra a origem da credencial (env vs cifrada) e copia apenas o nome da variável — nunca o valor.

7. **Reasoning effort fora do primeiro ciclo** (Q3).

8. **Não criar vault, não mudar cifragem (AES-256-GCM), não múltiplos modelos por provedor, não telemetria/billing, não mudança de schema.** Chave write-only, nunca devolvida nem logada; `baseUrl` revalidada no servidor (ADR-0013).

9. **A gestão de providers sai de `PdfAndScraperView.tsx`**, que mantém apenas um atalho "Configurar IA" para admins. Nenhum dado migrado; a tabela `ai_providers` continua a fonte única.

10. **Presets autoconfiguráveis ampliados.** A lista de "Provedores prontos" passa a cobrir todos os provedores/gateways que o OpenCode conecta com uma única credencial (OpenCode Zen, OpenRouter, xAI, Together, Fireworks, Moonshot, DashScope, NVIDIA NIM, Hugging Face) e os servidores locais sem chave (Ollama, Omniroute, LM Studio, vLLM). Critério: `baseUrl` e modelos conhecidos, protocolo Chat Completions ou Gemini já suportado pelo roteador, URL base na allowlist anti-SSRF. A UI mostra a lista e abre o formulário já pré-preenchido pelo preset; a chave continua write-only e os modelos podem ser descobertos pelo endpoint existente. Nenhum campo novo de schema, nenhum endpoint novo e nenhuma credencial é presumida ou armazenada automaticamente.

---

## Alternativas consideradas

| Alternativa | Motivo da não adoção |
|---|---|
| **(b) Roteador respeita a ordem definida pelo admin** (Q1 opção b) | Mudança de comportamento com custo: provider pago poderia ser usado antes do gratuito, violando a regra gratuito → pago. Requeriria novo endpoint de "definir principal" e alteração no `orderAiProviders`. |
| **(c) Manter como está, apenas nomear principal/backups sobre a ordem existente** | Não resolve O2/O5: o modelo mental OpenBot exige ordem explícita e editável. |
| **Novo endpoint "definir principal" atômico** (Q4) | Endpoints existentes (reorder + enabled) bastam; evita superfície nova. |
| **Papel separado "gerenciador de IA"** (Q5) | Não há demanda nem precedente; reutiliza `admin`. |
| **Bloqueio/versão para concorrência** (Q6) | Último-que-salva-ganha é aceitável para o primeiro ciclo; mantém o diff revisável. |
| **Adicionar coluna `reasoning_effort` ao schema** (Q3) | Fora do primeiro ciclo; requer mudança de schema e decisão do Arquiteto. |
| **Migrar `secretRef` para chave cifrada imediatamente** (Q2) | Requer migração de dados e incentivo de UX; deixado para ciclo posterior. |
| **Criar vault de servidor** | Não-objetivo explícito da spec. |

---

## Consequências

### Positivas
- Área dedicada, separada de telas de produto (O1).
- Modelo mental claro: principal → backups ordenados, estado de conexão visível (O2, O5).
- Chave write-only cifrada, nunca devolvida/logada; `keyHint` como único eco (O4, ADR-0005).
- `baseUrl` revalidada no servidor com regra de loopback do ADR-0013 (O4).
- Sem mudança de schema, sem novos endpoints, sem vault: diff pequeno e revisável.
- Reutiliza permissões, contratos e adaptador Postgres existentes.

### Negativas / trade-offs
- A UI só reordena dentro do mesmo tier: o admin não pode promover um pago acima de um gratuito na exibição, mesmo que queira (decisão de Q1, opção a).
- `secretRef` legado continua coexistindo com credencial cifrada; a UI precisa mostrar a origem para evitar confusão (mitigação: badge "usa env" vs "cifrada").
- Último-que-salva-ganha pode sobrescrever edições concorrentes de dois admins (aceitável no primeiro ciclo; documentado como risco).
- Reasoning effort, migração de `secretRef`, múltiplos modelos por provedor e vault ficam para ciclos futuros.

### Estado de implementação
- Implementada na branch `feature/gestao-provedores-ia` (sem merge na data deste ADR).
- Spec: `../../specs/gestao-provedores-ia-openbot.md`; plano: `../../plans/implementacao-gestao-provedores-ia.md` (diretório `plans/` ignorado pelo git).
- Manifesto: `../../docs/deliveries/feature-gestao-provedores-ia/MANIFESTO.md`.

---

## Critérios de aceitação vinculados (da spec)

| Cenário | Critério | Onde é atendido |
|---|---|---|
| A1–A4 | Área dedicada, não-admin bloqueado, atalho, estados UI | Bloco A/B/C + `requireRole('admin')` + atalho em `PdfAndScraperView` |
| B1–B4 | Card do principal, badge de conexão, Testar agora, Trocar principal | Bloco A + `:id/test` + `reorder` |
| C1–C4 | Lista de backups ordenada, reordenar, fallback em falha, backup desativado pulado | Bloco B + `orderAiProviders` + `generateWithFallback` |
| D1–D5 | Chave nunca retornada, substituir/remover, copiar nome da variável, sem log | Bloco C + `publicProvider` sem ciphertext + `secretRef` |
| E1–E4 | Formulário 5 seções, descoberta, baseUrl inválida, papel na fila | `AiProviderFormModal` refatorado + endpoints existentes |
| F1–F3 | Contrato único, testes sem segredos, limites do roteador | contratos existentes + suíte ampliada + `router.ts` inalterado |
