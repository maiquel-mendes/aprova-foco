# 0006 — URLs locais de provedores por opt-in explícito

- Status: **Aceito**
- Data: 2026-11-27
- Relacionados: [0005](./0005-chaves-provedores-criptografadas.md), `../agents/00-contexto-projeto.md`, `../agents/05-security.md`

## Contexto

A ADR-0005 manteve, por segurança, apenas o preset `http://127.0.0.1:11434/v1` (Ollama) como origem local aceita no painel de provedores. Serviços legítimos que rodam no próprio host — por exemplo Omniroute em `http://127.0.0.1:8080/v1` — eram rejeitados com `URL base não autorizada`, obrigando o administrador a expor o serviço publicamente ou a alterar código.

Liberar `localhost`/`127.0.0.1` de forma irrestrita transformaria o painel em um proxy SSRF: qualquer porta local (inclusive serviços de administração e metadata em cenários de proxy) poderia ser consultada com a chave do provedor. A Allowlist precisa continuar exata e auditável.

## Decisão

1. Uma variável opcional `AI_PROVIDER_LOCAL_BASE_URLS` aceita uma lista separada por vírgula de URLs **exatas** de loopback autorizadas no painel, até 20 entradas. Exemplo: `http://127.0.0.1:8080/v1,http://localhost:11434/v1`.
2. Só são aceitos `localhost`, `127.0.0.1` e `::1`, com protocolo `http:` ou `https:`, sem userinfo, query, fragment ou path fora de `/v1`, `/api/v1`, `/api` e `/openai/v1`. Curingas, hostnames públicos e valores como `0.0.0.0` são ignorados.
3. A origem configurada aparece como dica no formulário (texto livre, sem combo), é validada no cadastro e **revalidada em cada chamada** ao provedor e na descoberta de modelos, como qualquer outra origem.
4. No compose, o repasse é `COMPOSE_AI_PROVIDER_LOCAL_BASE_URLS`, sem valor fixo. O preset Ollama continua disponível sem configuração adicional.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Aceitar qualquer URL `http://localhost:*` | Abriria SSRF para serviços internos e portas arbitrárias. |
| Usar o hostname digitado sem validar | Formas numéricas/octais e DNS rebinding burlariam a proteção. |
| Expor o serviço local publicamente | Aumenta superfície de ataque e exige TLS/credenciais apenas para usar o painel. |
| Alterar o código para cada novo serviço local | Não escala e cria forks locais difíceis de auditar. |

## Consequências

- Administradores de serviços locais precisam definir a variável no ambiente e reiniciar o processo uma vez para que a lista seja lida; cadastrar/atualizar provedores continua sem restart.
- A lista é lida do ambiente em cada validação, então correções não exigem rebuild, apenas reinício do processo para nova leitura do `.env`.
- Erros de configuração são ignorados individualmente; uma entrada inválida não derruba o servidor nem autoriza outras origens.
- O campo `baseUrl` continua sendo digitado livremente, mas apenas valores da allowlist são persistidos.

## Segurança

- Opt-in explícito mantém o princípio de menor privilégio da ADR-0005: a UI nunca transforma texto digitado em origem automaticamente confiável.
- Revalidação no roteador impede que uma linha alterada diretamente no banco vire SSRF.
- `redirect: 'error'` continua aplicado nas chamadas compatíveis e na descoberta de modelos.

## Verificação de aceite

- Sem a variável, `http://127.0.0.1:8080/v1` continua rejeitado.
- Com `AI_PROVIDER_LOCAL_BASE_URLS=http://127.0.0.1:8080/v1`, o cadastro e a descoberta de modelos funcionam para essa URL exata.
- `http://169.254.169.254/latest/meta-data`, `http://0.0.0.0:8080/v1`, curingas (`http://127.0.0.1:8080/*`), userinfo/query e paths fora da lista continuam rejeitados.
