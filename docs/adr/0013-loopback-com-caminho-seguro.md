# 0013 — Loopback com caminho de API seguro

- Status: **Aceito**
- Data: 2026-11-28
- Relacionados: [0005](./0005-chaves-provedores-criptografadas.md), [0006](./0006-local-base-urls-opt-in.md), `../agents/00-contexto-projeto.md`, `../agents/05-security.md`

## Contexto

A ADR-0006 exigia opt-in explícito em `AI_PROVIDER_LOCAL_BASE_URLS` para qualquer origem local fora do preset Ollama. O commit `c415176` passou a aceitar loopback digitado no painel desde que o caminho pertença a um dos caminhos de API já considerados seguros (`/v1`, `/api/v1`, `/api`, `/openai/v1`). Serviços locais como Omniroute deixaram de depender de variável de ambiente, mas os testes e as specs continuaram descrevendo a política antiga.

Esta ADR registra a política **já vigente no código**; a decisão da ADR-0006 permanece imutável e é aqui supersetada.

## Decisão

1. `localhost`, `127.0.0.1` e `::1` são aceitos com `http:` ou `https:`, em qualquer porta, **somente** quando o caminho normalizado é um dos caminhos de API seguros já usados para origens públicas.
2. `AI_PROVIDER_LOCAL_BASE_URLS` continua disponível como lista explícita de URLs exatas de loopback (até 20 entradas, sem userinfo/query/fragment/curinga) e como dica no formulário, mas **não é mais pré-requisito** para cadastrar ou chamar um provedor em loopback seguro.
3. Continuam bloqueados por **validação textual**: IPs literais privados ou de link-local (ex.: `169.254.169.254`), `0.0.0.0`, userinfo, query/fragment e caminhos fora da lista segura. O validador não resolve DNS: um hostname público que aponte para loopback não é detectado e, se usar caminho seguro, é aceito. Não há resolução nem checagem de IP em `src/server/ai/**`; reforçar esse ponto exigiria entrega separada com testes próprios.
4. A origem é revalidada no cadastro, em cada chamada do roteador e na descoberta de modelos. O timeout padrão do roteador é 60 s.

## Alternativas consideradas

| Alternativa | Por que não |
|---|---|
| Manter opt-in da ADR-0006 | Exigia reinício do servidor para cada novo serviço local, sem ganho de segurança sobre o caminho seguro. |
| Aceitar loopback em qualquer caminho | Transformaria o painel em proxy SSRF para portas administrativas locais. |
| Resolver DNS e rejeitar hostnames que apontam para loopback | Fora do escopo: exigiria revalidação na chamada e ainda sofre rebinding; a proteção vigente é textual e está registrada acima. |

## Consequências

- Novos serviços locais podem ser cadastrados sem tocar no ambiente e sem reiniciar o processo.
- A superfície de SSRF fica limitada aos caminhos de API seguros; o bénéficio de menor privilégio da ADR-0006 é preservado nos caminhos, não na origem.
- A variável de ambiente segue útil para documentar e fixar origens locais conhecidas; entradas inválidas continuam sendo ignoradas individualmente.
- A proteção é textual, baseada em literais de loopback e caminhos seguros; hostnames públicos que resolvem para loopback não são detectados.

## Verificação

`tests/server/ai-providers.test.ts` cobre: loopback com caminho seguro aceito com e sem a variável, porta arbitrária aceita, caminho inseguro (`/chat`) rejeitado no cadastro, no roteador e na descoberta, e metadata/IP privado rejeitado.
