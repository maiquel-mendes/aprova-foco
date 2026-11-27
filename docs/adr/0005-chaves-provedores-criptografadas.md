# 0005 — Chaves de provedores criptografadas no banco e descoberta de modelos

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0004](./0004-provedores-ia-e-fallback.md) (supersetada), `../agents/00-contexto-projeto.md`, `../agents/04-testing.md`, `../agents/05-security.md`

## Contexto

A ADR-0004 definiu que nenhuma chave entraria no banco ou no navegador: o painel cadastrava apenas `secretRef`, exigia variáveis de ambiente no servidor (`GEMINI_API_KEY` ou `AI_PROVIDER_<NOME>_API_KEY`) e um restart para cada alteração. Na prática isso torna o painel de provedores dependente de acesso ao ambiente e impede que um administrador valide rapidamente um provedor gratuito, um agregador ou um modelo local.

Ao mesmo tempo, colar a chave em um formulário cria uma nova superfície de credencial: ela não pode aparecer em resposta da API, snapshot, log, mensagem de erro, URL ou storage do navegador; em repouso, precisa de criptografia com chave mestra fora do banco. Também é necessário descobrir os modelos disponíveis sem pedir ao administrador que adivinhe identificadores — e sem transformar a descoberta em um proxy SSRF ou em um vazamento da chave.

Esta decisão revisa apenas o ponto env-only da ADR-0004. O roteador único, a preferência por provedores gratuitos, o fallback por tentativa, o teste de conexão e o endurecimento de rate limit permanecem válidos.

## Decisão

1. **Chave write-only no formulário administrativo.** O admin cola `apiKey` no cadastro/edição; o valor trafega uma vez no request e é imediatamente cifrado no servidor, antes de qualquer persistência. A coluna `ai_providers.api_key_ciphertext` guarda `afkey01.<iv>.<tag>.<ciphertext>` em base64url: AES-256-GCM, IV aleatório de 12 bytes e tag de autenticação de 16 bytes. O prefixo identifica o formato para futuras versões. A coluna `key_hint` guarda apenas uma dica curta e não reversível — SHA-256 da chave, 4 bytes em hexadecimal (ex.: `•••• A1B2`). Nenhuma resposta da API devolve chave ou ciphertext: o snapshot expõe somente `configured: boolean` e `keyHint`.
2. **`AI_PROVIDER_ENCRYPTION_SECRET` é obrigatório, com no mínimo 32 caracteres, e não há fallback inseguro.** A chave mestra é derivada com SHA-256 desse secret; `AUTH_SECRET` não é reutilizado. O valor fica fora do repositório, documentado no `.env.example` e repassado pelo compose apenas via `COMPOSE_AI_PROVIDER_ENCRYPTION_SECRET`, sem valor fixo. Se o secret mudar, a descriptografia falha: provedores salvos passam a reportar `configured=false` e as chaves precisam ser recoladas no painel.
3. **Slug gerado pelo servidor.** O slug deriva do nome exibido com normalização Unicode (NFD, remoção de acentos), minúsculas e hífen; colisões recebem sufixo numérico (`-2`, `-3`, ...). O usuário não edita o slug; na atualização, uma mudança de nome recalcula o candidato mantendo o slug atual quando possível.
4. **`baseUrl` é campo de texto, revalidado no servidor.** São aceitos URLs HTTPS públicos em `/v1`, `/api/v1`, `/api` ou `/openai/v1`, além dos presets explícitos (OpenRouter, Groq, Cerebras, OpenAI e Ollama local `http://127.0.0.1:11434/v1`). São bloqueados IP privado, `localhost` arbitrário e sufixos `.local`/`.internal`, credenciais na URL, query/fragment, portas diferentes de 443 (exceto o preset Ollama) e redirects. A origem é revalidada novamente em cada chamada ao provedor, preservando a proteção anti-SSRF da ADR-0004.
5. **Descoberta de modelos administrativa e sem retenção da chave.** `POST /api/v1/admin/providers/models/discover` exige `requireAuth` + `requireRole('admin')` e tem cota própria de 6 requisições/minuto. A chave colada no request é usada apenas na consulta: Gemini em `https://generativelanguage.googleapis.com/v1beta/models` com header `x-goog-api-key`, ou `${baseUrl}/models` com `Authorization: Bearer`, com timeout e `redirect: 'error'`. A chave nunca é gravada, logada ou devolvida; a resposta traz apenas a lista de modelos e a origem sanitizada. Se a consulta falhar, o admin digita o modelo manualmente.
6. **Sem restart para cadastrar ou atualizar provedores e chaves.** O cache de configuração de 15 s é invalidado em toda escrita administrativa, então a nova chave entra em vigor imediatamente.
7. **Fallback legado preservado.** `GEMINI_API_KEY` continua servindo somente ao provedor sintético `gemini-env`, que nunca persiste chave no banco; não é necessário para provedores cadastrados pela UI. `secretRef` permanece como coluna legada para compatibilidade.
8. **Migração versionada.** `drizzle/0002_provider_key_ciphertext.sql` adiciona `api_key_ciphertext` e `key_hint` e mantém o default legado de `secret_ref`.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Manter o modelo env-only da ADR-0004 | Exige acesso ao ambiente e restart para cada provedor; fricção incompatível com o painel administrativo. |
| Guardar a chave em texto claro no Postgres | Vazamento em backup, log, API ou snapshot; sem autenticidade do ciphertext. |
| Deixar a chave em `localStorage`, query string ou resposta JSON | Qualquer script da página e qualquer log de requisição passaria a ter a credencial. |
| Derivar a chave mestra de `AUTH_SECRET` ou de valor curto/fixo | Reutilização de segredo entre domínios e chave fraca; o secret de ciframento precisa de rotação independente. |
| Aceitar `baseUrl` arbitrário digitado pelo admin | Superfície de SSRF para IPs internos e serviços de metadata; a revalidação no servidor é obrigatória. |
| Buscar modelos no navegador com a chave salva no cliente | Exporia a credencial e transformaria a descoberta em chamada não autenticada; a rota permanece no servidor. |

## Consequências

- Usar o painel de provedores passa a exigir `AI_PROVIDER_ENCRYPTION_SECRET` configurado antes da primeira escrita; o servidor falha a escrita com erro explícito se ele estiver ausente ou curto.
- A rotação do secret é uma operação que exige recolagem das chaves: não há descriptografia com o secret antigo nem fallback silencioso. Planeje a janela de troca e mantenha os backups anteriores até confirmar os provedores.
- Backups do Postgres passam a conter ciphertext; eles só são legíveis com o secret da época em que as chaves foram gravadas.
- A UI mostra `configured` e `keyHint`, nunca a chave; o administrador não consegue recuperar uma chave já salva, apenas substituí-la.
- Testes usam PGlite com as migrações `0000`, `0001` e `0002` e um `AI_PROVIDER_ENCRYPTION_SECRET` determinístico apenas de teste; nenhum segredo real, servidor Postgres ou rede externa.

## Segurança

- **Em trânsito:** a chave aparece apenas no corpo do POST/PATCH administrativo, sobre HTTPS; rotas exigem sessão válida, papel `admin` e CSRF, e a redatora de segredos remove valores conhecidos de logs e mensagens de erro.
- **Em repouso:** AES-256-GCM com IV aleatório por escrita e tag verificada na leitura; ciphertext alterado ou secret trocado resulta em `configured=false`, nunca em plaintext corrompido aceito.
- **Na saída:** API, snapshots, erros e logs não contêm chave nem ciphertext; `keyHint` é um resumo SHA-256 de 4 bytes, insuficiente para reconstruir a credencial.
- **Contra SSRF:** `baseUrl` digitado é validado no cadastro e revalidado antes de cada chamada; a descoberta usa `redirect: 'error'`, bloqueia userinfo/query/fragment e mantém a allowlist da ADR-0004.
- **Contra abuso:** cotas por sessão/IP — 30 escritas de providers, 8 testes de conexão e 6 descobertas por minuto — além do teto agregado por IP e das demais regras de rate limit.
- **Modelo de ameaça residual:** o secret de criptografia é um segredo de aplicação em variável de ambiente; quem obtê-lo e o banco consegue descriptografar as chaves. Por isso ele não entra no compose com valor fixo nem no repositório, e a rotação deve ser documentada.

## Migração e rotação

1. Aplicar as migrações versionadas com `npx drizzle-kit migrate` (inclui `0002_provider_key_ciphertext.sql`) antes de usar o painel em produção.
2. Definir `AI_PROVIDER_ENCRYPTION_SECRET` com ao menos 32 caracteres (gere com `openssl rand -hex 32`) no `.env` do servidor e, no perfil `full` do compose, `COMPOSE_AI_PROVIDER_ENCRYPTION_SECRET` com o mesmo valor. Instalações que só usam `GEMINI_API_KEY` seguem funcionando pelo `gemini-env` sem cadastrar nada.
3. Para mover provedores antigos baseados em env para a UI, cadastrá-los novamente colando a chave. As colunas novas começam vazias; `configured` reflete a descriptografia efetiva.
4. Para rotacionar: gerar novo secret, atualizar o ambiente, reiniciar o processo (necessário apenas para trocar o secret) e recolocar as chaves no painel; confirmar `configured=true` e executar o teste de conexão de cada provedor. O cache é invalidado automaticamente pelas escritas, sem restart adicional.
5. Se uma chave ou o secret vazou, revogar a credencial também no provedor de IA — reencriptar com outro secret não invalida uma chave já exposta. Em caso de dúvida, preservar o secret antigo apenas até a recolagem ser concluída e os backups antigos serem descartados conforme a política de retenção.

## Verificação de aceite

- `npx vitest run` passa com `AI_PROVIDER_ENCRYPTION_SECRET` determinístico de teste e sem `GEMINI_API_KEY`, `DATABASE_URL`, rede ou segredos reais.
- Chave colada gera ciphertext com IV diferente a cada escrita e `keyHint` estável para a mesma chave.
- Trocar o secret de teste faz `configured` virar `false` até a recolagem.
- A resposta da API e os logs não contêm a chave nem o ciphertext; a descoberta respeita a cota de 6/min e rejeita origens fora da allowlist.
