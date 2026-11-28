# Spec: Atualização da gestão de provedores de IA (modelo OpenBot)

- **Autor:** PM
- **Status:** Proposta (aguarda decisão do Arquiteto)
- **Escopo:** UX e organização da gestão de provedores de IA. Não define implementação.
- **Referência de UX:** OpenBot — painel lateral do chat em agent settings, com a linha **Agent model** (provedor + modelo + reasoning effort) e a seção **Backup models** (modelos usados quando o principal atinge limite ou falha); chaves de API no **Vault do servidor** (Server settings > Vault, filtro API keys), acessível só ao dono/admin, com ações de copiar chave e copiar nome da variável.

---

## 1. Problemas atuais e objetivos

### 1.1 Problemas atuais

1. **Admin de providers embutido em uma tela de produto.** A gestão de provedores vive dentro de `src/components/PdfAndScraperView.tsx` (~2.300 linhas), que mistura importação de PDF/scraping com configuração de infraestrutura de IA. Não existe uma área de configuração dedicada.
2. **Conceito de "prioridade" em vez de "modelo principal + backups".** Hoje a tabela `ai_providers` ordena por `tier` (free → paid) e `priority`, e o roteador (`src/server/ai/router.ts`) faz fallback sequencial nessa ordem. Isso funciona, mas o admin não entende o modelo mental: não há distinção explícita entre "modelo principal" e "modelos de backup" — a ordem implícita é o que decide.
3. **Estado de conexão pouco visível.** `lastTestStatus`, `lastTestedAt` e `lastTestError` existem no banco, mas não há uma apresentação clara tipo "conectado / falhou em X / nunca testado" na interface.
4. **Chave mascarada sem affordance clara.** `keyHint` guarda o sufixo da chave, mas a UI não apresenta de forma consistente o estado "chave configurada (termina em …xyz)" com ação de substituição — e não há equivalente ao "copiar nome da variável" do OpenBot.
5. **Formulário monolítico.** `AiProviderFormModal.tsx` expõe todos os campos de uma vez (slug, preset, tier, priority, timeout, tokens, baseUrl, chave) sem agrupar o que importa: qual modelo atende, com qual chave e o que acontece se falhar.
6. **`isRouter` e `applications` sem explicação na UI.** Campos potentes (roteador dedicado, escopo por aplicação) aparecem como flags soltas, sem ajuda contextual.

### 1.2 Objetivos

- **O1.** Uma área de configuração dedicada ("IA / Provedores"), separada das telas de produto, com os mesmos padrões de UI do projeto (pt-BR, dark mode, responsiva, loading/erro/vazio).
- **O2.** Experiência no modelo OpenBot: um **provedor/modelo principal** claramente identificável, uma lista ordenada de **modelos de backup** com editação direta, e estado de conexão visível por provedor.
- **O3.** Gestão de chave com mascaramento: mostrar que existe, mostrar o sufixo, permitir substituir/remover, nunca devolver a chave. Inspirar-se no Vault do OpenBot apenas como padrão de affordance (mascarado + copiar hint/nome de variável); **não** introduzir um vault no projeto.
- **O4.** Manter todas as regras de segurança atuais intactas: chave write-only e cifrada (AES-256-GCM), baseUrl revalidada no servidor, loopback só com caminho de API seguro (ADR-0013), sem segredos reais em testes, contrato único em `src/repositories/contracts.ts` com acesso por `getRepositories()`/`apiFetch`.
- **O5.** Simplificar o modelo mental de fallback: a ordem de fallback continua existindo no servidor, mas passa a ser **explicitamente visível e editável** como "Principal → Backup 1 → Backup 2 …" na UI.

---

## 2. Proposta de organização da experiência (inspirada no OpenBot)

### 2.1 Área dedicada: "Configurações > IA"

Nova área de configuração no app (rota/painel próprio, fora de `PdfAndScraperView`), acessível apenas a admin, com três blocos:

#### Bloco A — "Modelo principal" (equivalente à linha *Agent model* do OpenBot)

Um card único e destacado mostrando o provedor/modelo que atende as gerações por padrão:

- **Linha do modelo:** `Provedor (preset ou custom) · Modelo · esforço de raciocínio*, se aplicável ao provedor`.
  - *Nota:* o projeto hoje não tem campo de "reasoning effort". A spec propõe exibi-lo só se o Arquiteto aprovar adicioná-lo como campo opcional por provedor (ver Perguntas em aberto, Q3). Sem esse campo, a linha mostra `Provedor · Modelo`.
- **Estado de conexão:** badge `Conectado` (último teste ok), `Falhou` (com erro resumido e data), `Nunca testado` — alimentado por `lastTestStatus` / `lastTestedAt` / `lastTestError`.
- **Chave:** `Chave configurada · termina em …<keyHint>` com ações **Substituir chave** (abre campo write-only) e **Remover chave**. Ação adicional **Copiar nome da variável** (o `secretRef` legado, quando existir), espelhando o "copiar nome da variável" do Vault do OpenBot.
- **Ações:** Trocar modelo principal (abre o formulário filtrado a esse papel), Testar agora, Desativar.

#### Bloco B — "Modelos de backup" (equivalente a *Backup models* do OpenBot)

Lista ordenada e editável dos provedores que assumem quando o principal atinge limite ou falha:

- Cada item mostra: ordem (`1º backup`, `2º backup`…), provedor, modelo, tier (`gratuito`/`pago`), estado de conexão e chave mascarada.
- Ações por item: mover para cima/baixo (reordena), editar, testar, ativar/desativar, remover da lista de backup.
- Ação de adicionar backup: formulário com preset (ex.: openrouter, gemini, custom) + modelo + chave + baseUrl opcional.
- **Regra mantida:** a ordem de fallback no servidor continua sendo `gratuito → pago → prioridade → slug`. A UI precisa garantir que a ordem exibida seja **exatamente** a ordem efetiva do roteador; se a ordem editável da UI não conseguir expressar essa regra, o Arquiteto deve decidir entre (a) a UI só reordena dentro do mesmo tier, ou (b) o critério de ordenação do roteador muda (ver Q1).

#### Bloco C — "Chaves e credenciais" (inspirado no Vault do OpenBot, sem criar um vault)

Seção que lista todos os provedores com o estado da credencial:

- Colunas: Provedor · Estado da chave (`Configurada (…xyz)` / `Ausente (usa env: GEMINI_API_KEY)` / `Sem chave`) · Último teste · Ações (Substituir, Testar).
- Ação **Copiar nome da variável** copia o `secretRef` (nome da env legada), nunca a chave.
- A chave **nunca** é exibida, devolvida ou logada — nem colada no clipboard pela UI. O valor colado pelo admin vai direto para cifragem e volta mascarado.

### 2.2 Formulário de provedor (refatoração do modal)

O modal `AiProviderFormModal` passa a ter seções curtas, com ajuda contextual em pt-BR:

1. **Identidade:** nome de exibição, slug (gerado, editável, validado), preset.
2. **Modelo e atendimento:** `kind`/modelo (com descoberta de modelos existente em `/models/discover`), aplicações atendidas (`applications`, vazio = qualquer), flag de roteador (`isRouter`) com explicação ("este provedor atende chamadas de roteamento de outros provedores").
3. **Conexão e limites:** `baseUrl` (com a validação de servidor atual, incluindo a regra de loopback do ADR-0013), `timeoutMs`, `maxOutputTokens`.
4. **Credencial:** colar nova chave (write-only, opcional se usar env), com preview mascarado após salvar.
5. **Papel na fila:** principal ou backup (posição na lista), tier (gratuito/pago), prioridade — ocultando "prioridade" bruta quando a edição for por posição na lista.

### 2.3 O que permanece como regra de segurança (inalterado)

- Chave write-only, cifrada com AES-256-GCM em `provider-key.ts`; `keyHint` é o único eco permitido.
- `secretRef` legado mantido apenas para o provedor padrão via env durante a transição.
- `baseUrl` revalidada no servidor; loopback só com caminho de API seguro (ADR-0013).
- Teste de provedor (`:id/test`) nunca usa segredos reais fora do caminho já previsto.
- Limites de provedores e de tentativas do roteador mantidos.
- Contrato único em `src/repositories/contracts.ts`; a nova área de UI só fala com `getRepositories()`/`apiFetch`.
- Todos os endpoints atuais em `src/server/routes/v1.ts` (`/admin/providers`, presets, reorder, models/discover, `:id/test`) continuam válidos; a spec não exige novos endpoints (ver Q4).

### 2.4 Migração da tela atual

- A gestão de provedores **sai** de `PdfAndScraperView.tsx` e passa à nova área. A tela de PDF/scraping mantém apenas um atalho "Configurar IA" para admins.
- Nenhum dado é migrado: a tabela `ai_providers` continua a fonte única; só a apresentação muda.

---

## 3. Critérios de aceitação (testáveis por cenário)

### Cenário A — Área dedicada

| # | Cenário | Critério de aceitação |
|---|---------|----------------------|
| A1 | Admin abre a nova área | Dado um admin autenticado, ao navegar para "Configurações > IA", a área abre com os três blocos (Modelo principal, Modelos de backup, Chaves e credenciais) sem depender de `PdfAndScraperView`. |
| A2 | Não-admin não acessa | Dado um usuário autenticado sem papel admin, a área não é acessível (rota bloqueada ou oculta) e a API responde com o erro de permissão existente. |
| A3 | Tela de PDF/scraping mantém atalho | Dado um admin na tela de PDF/scraper, existe o atalho "Configurar IA" que leva à nova área; a tela não contém mais nenhum formulário de provider. |
| A4 | Estados de UI | Em cada bloco, quando a lista está vazia, carregando ou com erro da API, a UI mostra estado de vazio, loading e erro em pt-BR, dark mode e responsivo. |

### Cenário B — Modelo principal (padrão OpenBot)

| # | Cenário | Critério de aceitação |
|---|---------|----------------------|
| B1 | Card do principal | Dado pelo menos um provedor habilitado, o Bloco A exibe provedor + modelo do item efetivamente primeiro na ordem do roteador, e essa exibição coincide com a ordem retornada pela API. |
| B2 | Badge de conexão | Dado um provedor com `lastTestStatus = ok`, o badge mostra "Conectado" com a data do último teste; com `erro`, mostra "Falhou" + resumo do `lastTestError` + data; com `untested`, mostra "Nunca testado". |
| B3 | Testar agora | Dado um admin que clica "Testar agora" no principal, após a conclusão o badge reflete o novo `lastTestStatus` sem recarregar a página. |
| B4 | Trocar modelo principal | Dado um admin que usa "Trocar modelo principal" e escolhe outro provedor/modelo, após salvar a nova ordem é persistida e a chamada de geração subsequente usa o novo principal (verificável pelo resultado/roteamento). |

### Cenário C — Backups / fallback

| # | Cenário | Critério de aceitação |
|---|---------|----------------------|
| C1 | Lista de backups ordenada | Dado dois ou mais provedores além do principal, o Bloco B exibe cada um com sua posição (`1º backup`, `2º backup`…) na **mesma ordem** do fallback efetivo do roteador. |
| C2 | Reordenar | Dado um admin que move um backup para cima, após salvar a ordem persistida muda e a próxima leitura da lista (recarregar) mantém a nova ordem. |
| C3 | Fallback em falha | Dado um principal que responde erro/limite na geração, a próxima geração usa o primeiro backup ativo; a UI não precisa mostrar isso em tempo real, mas o resultado da geração deve sair pelo backup sem erro ao usuário. |
| C4 | Backup desativado é pulado | Dado um backup desativado entre dois ativos, na falha do principal a geração pula o desativado e usa o próximo ativo. |

### Cenário D — Chaves mascaradas

| # | Cenário | Critério de aceitação |
|---|---------|----------------------|
| D1 | Chave nunca retornada | Dada qualquer leitura da API da nova área (lista, detalhe, teste), nenhuma resposta contém `apiKeyCiphertext` nem a chave em claro; só `keyHint` mascarado. |
| D2 | Substituir chave | Dado um admin que cola uma nova chave e salva, após salvar a UI mostra "termina em …<novo hint>" e nenhuma parte da chave colada permanece em campo algum do formulário. |
| D3 | Remover chave | Dado um admin que remove a chave, após confirmar o estado passa a "Ausente (usa env: `<secretRef>`)" quando `secretRef` existir, ou "Sem chave"; o provedor desabilitado para geração se não houver credencial alternativa (comportamento atual do roteador preservado). |
| D4 | Copiar nome da variável | Dado um provedor com `secretRef`, a ação "Copiar nome da variável" copia exatamente o valor de `secretRef` para a área de transferência; nenhum outro dado vai junto. |
| D5 | Sem log de segredo | Dada a substituição de chave, nenhum log de servidor/roteiro de teste contém a chave em claro (verificável por inspeção/grep nos pontos de log existentes). |

### Cenário E — Formulário

| # | Cenário | Critério de aceitação |
|---|---------|----------------------|
| E1 | Seções do formulário | O modal de provedor apresenta as 5 seções da spec (identidade, modelo e atendimento, conexão e limites, credencial, papel na fila), com ajuda contextual em pt-BR para `isRouter` e `applications`. |
| E2 | Descoberta de modelos | Dado um admin escolhendo um preset, a descoberta de modelos existente lista opções; escolher um preenche o campo modelo. Sem resposta da API, mostra estado de erro e permite digitar manualmente. |
| E3 | baseUrl inválida | Dado um admin que salva uma `baseUrl` rejeitada pela validação do servidor (incl. loopback fora da regra do ADR-0013), o formulário mostra o erro do servidor e não salva. |
| E4 | Papel na fila | Dado um novo provedor salvo como "backup", ele aparece no Bloco B na posição definida; salvo como "principal", substitui o principal atual (com confirmação). |

### Cenário F — Regras de segurança preservadas

| # | Cenário | Critério de aceitação |
|---|---------|----------------------|
| F1 | Contrato único | Toda chamada da nova área passa por `getRepositories()`/`apiFetch` com tipos de `src/repositories/contracts.ts`; nenhum `fetch` direto à API fora desse caminho. |
| F2 | Testes sem segredos reais | A suíte de testes da nova área roda sem nenhuma chave real; testes de provedor usam os mecanismos existentes. |
| F3 | Limites do roteador | Os limites de provedores e de tentativas do roteador permanecem: criar provider além do limite mostra o erro atual; o fallback sequencial não muda de comportamento a menos que Q1 seja aprovado. |

---

## 4. Não-objetivos (explícitos)

1. **Não criar um "Vault" no projeto.** A inspiração é só de UX (mascarado + copiar variável). Credenciais continuam na tabela `ai_providers`, cifradas.
2. **Não mudar o algoritmo de cifragem** (`provider-key.ts`, AES-256-GCM) nem o formato do ciphertext.
3. **Não introduzir múltiplos modelos por provedor** (ex.: uma lista de modelos dentro de um provedor). Continua 1 linha = 1 modelo.
4. **Não alterar endpoints da API** além do mínimo para reordenar/exibir (se necessário — ver Q4). Nenhuma mudança de schema de banco é solicitada por esta spec.
5. **Não adicionar telemetria, billing, custos ou cotas por usuário.**
6. **Não implementar "reasoning effort" por padrão** — só se Q3 for aprovado.
7. **Não reescrever `PdfAndScraperView`** além de remover a parte de providers e colocar o atalho.
8. **Não alterar o fluxo de trabalho do repositório** (branch, manifesto, gate, revisão) — a entrega segue o processo existente.

---

## 5. Riscos e perguntas em aberto (para o Arquiteto)

### Riscos

| Risco | Impacto | Mitigação sugerida |
|-------|---------|--------------------|
| Ordem da UI divergir da ordem efetiva do roteador | Admin configura "backups" que não são usados na ordem esperada | Garantir que a ordem exibida venha da mesma função de ordenação do roteador (`orderAiProviders`), não de outra fonte. |
| Extração de providers de `PdfAndScraperView.tsx` | Regressão em uma tela de 2.300 linhas | Extrair sem alterar comportamento do resto da tela; testes de regressão na suíte atual. |
| Fuga de segredo em estado do front | Chave aparecendo em devtools/logs | Chave só existe como campo de formulário não persistido; nunca entra em estado global ou cache. |
| Exposição do `secretRef` legado | Confusão entre env e chave cifrada | Mostrar sempre de qual fonte a credencial vem (env vs. cifrada). |
| Escopo de `applications`/`isRouter` mal compreendido | Provider configurado não atende a geração esperada | Ajuda contextual + preview de "a quais gerações este provedor atende" (somente leitura). |

### Perguntas em aberto

- **Q1 — Ordem de fallback vs. ordem editável:** o modelo OpenBot (principal + backups ordenados) conflita com a regra atual `gratuito → pago → prioridade → slug`? Opções: (a) UI reordena apenas dentro do mesmo tier; (b) roteador passa a respeitar a ordem definida pelo admin (mudança de comportamento com risco de custo — provider pago pode ser usado antes do gratuito); (c) manter como está e apenas nomear "principal/backups" sobre a ordem existente. Recomendação do PM: (a) no primeiro ciclo.
- **Q2 — Migração de `secretRef`:** o provedor padrão via env (GEMINI_API_KEY) continua suportado por quanto tempo? A nova UI deve incentivar colar a chave cifrada?
- **Q3 — Reasoning effort:** vale adicionar campo opcional por provedor (ex.: `low/medium/high`), como no OpenBot? Implicaria coluna nova ou uso de campo existente — decisão do Arquiteto.
- **Q4 — Endpoints:** a nova área precisa de endpoint novo (ex.: "definir principal" atômico) ou a combinação atual de `reorder` + `enabled` basta?
- **Q5 — Permissões:** a área é só para o mesmo papel admin dos endpoints atuais, ou o projeto prevê um papel separado "gerenciador de IA"?
- **Q6 — Concorrência:** dois admins editando provedores ao mesmo tempo — precisa de bloqueio/versão ou o último-que-salva-ganha é aceitável?
