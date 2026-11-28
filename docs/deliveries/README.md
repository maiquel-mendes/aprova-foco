# Registro de entregas

Cada entrega é identificada pelo diretório `docs/deliveries/<slug>/`, com o slug igual ao nome da branch com `/` substituído por `-`. Por exemplo, `docs/readme-raiz` vira `docs/deliveries/docs-readme-raiz/`.

Dentro do diretório, os artefatos têm nomes fixos:

- `MANIFESTO.md` — declaração do autor, comparada pelo gate com o `git diff` real.
- `REVIEW.md` — parecer de um revisor independente, com veredito por arquivo.

Os artefatos ficam fora do inventário de arquivos alterados e são imutáveis depois do merge: correções de processo viram uma nova entrega, nunca reescrita do registro. A raiz do repositório não pode conter artefatos com os formatos antigos `MANIFESTO_<branch>.md` ou `REVIEW_<branch>.md`; o gate rejeita qualquer um deles.

Entregas antigas podem ter apenas `MANIFESTO.md`, sem `REVIEW.md`. São exceções históricas, preservadas como estão — não se inventa parecer retroativo.

Slugs diferentes podem colidir quando uma branch literal com hífen e outra com barra geram o mesmo diretório. A colisão já existia com os nomes achatados na raiz e continua documentada na ADR-0014.
