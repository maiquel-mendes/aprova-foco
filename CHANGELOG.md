# Changelog

Todas as mudanças notáveis deste projeto são documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), e o projeto adota [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-11-27

### Added

- Migração `0003` com tabelas editoriais, estado consolidado do aluno, coluna gerada `search_vector` com índice GIN e deduplicação por `canonical_key`.
- Busca textual nativa em português com paginação por cursor `(created_at, id)`, preservando microsegundos, e `includeTotal=0` para evitar `COUNT(*)`.
- Pipeline de curadoria: lotes e origens idempotentes, fila de revisão, decisões com auditoria, controle de duplicatas, painel administrativo e lock otimista por versão.
- Ingestão de questões por PDF (com gabarito opcional ou doutrina), scraper e cadastro manual, com rótulos de origem e avisos editoriais.
- Rotas v1 para curadoria e bookmark explícito, além do benchmark de escala opt-in (`ALLOW_BENCHMARK=1`).
- ADRs `0008`, `0009` e `0010`; documentação de modelo de dados, curadoria, busca, API e runbook operacional.
- Cobertura automatizada com PGlite para FTS, cursor, migração, pontuação autorizada, ingestão, rotas de curadoria e concorrência editorial.

### Changed

- Gabarito enviado prevalece sobre a resposta inferida pela IA; divergência gera aviso e exige revisão. Sem gabarito, a inferência só entra em simulados e XP após aprovação humana.
- Bookmark passou a ser intenção explícita do aluno: é persistido sem exigir resposta, pode ser desfeito e não é criado automaticamente por erro em simulado.
- Estado do aluno consolidado em `user_question_state`, com backfill a partir de tentativas legadas; sincronização offline preserva perfil e bookmark e remove apenas a tentativa enviada com sucesso.
- Itens em curadoria ficam visíveis somente para `admin`/`editor`; metadados internos da IA não são devolvidos ao aluno.

### Fixed

- Busca sem acento voltou a funcionar com o mapa de 36 caracteres alinhado entre migração, runtime e documentação.
- Upsert em índice parcial (`canonical_key`, `file_hash`) não perde a origem vencedora nem duplica questões.
- Cursor não perde microsegundos e não repete nem omite linhas entre páginas.
- Edição de questão não burla a independência da revisão e invalida a aprovação anterior preservando a proveniência de gabarito oficial.
- Decisões editoriais e edições passaram a ser atômicas, com lock otimista e auditoria na mesma transação; a decisão de duplicata pendente voltou a funcionar.
- Responder ou favoritar um item em curadoria por UUID não divulga mais gabarito nem comentário a alunos.

### Security

- Rotas de curadoria exigem sessão e papel `admin`/`editor`; o papel é derivado da sessão, nunca do corpo da requisição.

[Unreleased]: https://github.com/maiquel-mendes/aprova-foco/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/maiquel-mendes/aprova-foco/releases/tag/v0.2.0
