# Changelog

Todas as mudanças notáveis deste projeto são documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), e o projeto adota [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Botão “Refazer como treino” em questões já respondidas: apaga a resposta visível, preserva histórico e bookmark e não credita XP na nova tentativa (ADR-0012).
- Rota `POST /questions/:id/reset-answer`, migração 0004 e testes HTTP do ciclo responder → reset → responder sem XP.

### Changed

- XP passa a ser creditado no máximo uma vez por questão, inclusive em reenvios sem reset; o banner de feedback distingue treino de resposta pontuada.
- Submit, reset e simulado usam transação com locks advisory e mantêm uma única tentativa corrente por questão; simulado após reset volta a exibir a resposta, e a migração 0004 normaliza o histórico legado.

## [0.2.1] - 2026-11-27

### Added

- Página de perfil com dados, preferências, editais e assinatura; menu do avatar com Assinatura, Perfil, Painel e Sair (ADR-0011).

### Changed

- `admin` e `editor` podem curar itens de qualquer autor, inclusive os próprios; regra de independência removida, com auditoria e lock otimista preservados (ADR-0011).
- Fila de curadoria passa a exibir as alternativas e o enunciado completo.
- Acessibilidade e feedback de UI: diálogos com Escape/foco, navegação anunciada, estados de erro com nova tentativa e métricas de tempo corrigidas.

## [0.2.0] - 2026-11-27

### Added

- Backend único com Express, Drizzle, Postgres 16 e Better Auth; migrações determinísticas com npm e CI (ADRs `0001`–`0003`).
- Roteador de provedores de IA configurável, com prioridade de provedores gratuitos, fallback e salvaguardas (ADRs `0004` e `0005`).
- Chaves de provedores cifradas no banco, descoberta do catálogo completo de modelos e opt-in explícito para URLs base locais (ADRs `0005` e `0006`).
- Logs de front e backend em tempo real no desenvolvimento, com persistência em arquivo ignorado pelo Git e redação de segredos (ADR `0007`).
- Extração de PDF em lote com prévia editável e fila de múltiplos arquivos, com gabarito opcional ou doutrina.
- Hooks Husky, lint-staged e commitlint para padronizar commits e verificações locais.
- Migração `0003` com tabelas editoriais, estado consolidado do aluno, coluna gerada `search_vector` com índice GIN e deduplicação por `canonical_key`.
- Busca textual nativa em português com paginação por cursor `(created_at, id)`, preservando microsegundos, e `includeTotal=0` para evitar `COUNT(*)`.
- Pipeline de curadoria: lotes e origens idempotentes, fila de revisão, decisões com auditoria, controle de duplicatas, painel administrativo e lock otimista por versão.
- Rotas v1 para curadoria e bookmark explícito, além do benchmark de escala opt-in (`ALLOW_BENCHMARK=1`).
- ADRs `0004`–`0010`; documentação de modelo de dados, curadoria, busca, API, segurança e runbook operacional.
- Fábrica da aplicação HTTP para testabilidade, com cobertura de bootstrap de autenticação e segurança HTTP/WebSocket.
- Cobertura automatizada com PGlite para FTS, cursor, migração, pontuação autorizada, ingestão, rotas de curadoria e concorrência editorial.

### Changed

- bootstrap de autenticação passou a distinguir claims explícitas das automáticas e a proteger bancos legados.
- Painel editorial reorganizado em seções de navegação lateral; envio de gabarito em PDF alinhado ao design da aplicação.
- Configuração de provedores tornou-se resiliente e detectável; a seleção de modelos passou a analisar o catálogo completo antes de escolher.
- Gabarito enviado prevalece sobre a resposta inferida pela IA; divergência gera aviso e exige revisão. Sem gabarito, a inferência só entra em simulados e XP após aprovação humana.
- Bookmark passou a ser intenção explícita do aluno: é persistido sem exigir resposta, pode ser desfeito e não é criado automaticamente por erro em simulado.
- Estado do aluno consolidado em `user_question_state`, com backfill a partir de tentativas legadas; sincronização offline preserva perfil e bookmark e remove apenas a tentativa enviada com sucesso.
- Itens em curadoria ficam visíveis somente para `admin`/`editor`; metadados internos da IA não são devolvidos ao aluno.
- Exemplos locais de `podman-compose` alinhados com os nomes de variáveis e a senha documentada.

### Fixed

- Busca sem acento voltou a funcionar com o mapa de 36 caracteres alinhado entre migração, runtime e documentação.
- Upsert em índice parcial (`canonical_key`, `file_hash`) não perde a origem vencedora nem duplica questões.
- Cursor não perde microsegundos e não repete nem omite linhas entre páginas.
- Edição de questão não burla a independência da revisão e invalida a aprovação anterior preservando a proveniência de gabarito oficial.
- Decisões editoriais e edições passaram a ser atômicas, com lock otimista e auditoria na mesma transação; a decisão de duplicata pendente voltou a funcionar.
- Responder ou favoritar um item em curadoria por UUID não divulga mais gabarito nem comentário a alunos.
- Scraper, redirecionamentos e dados não confiáveis foram endurecidos, incluindo revisão de achados de prompt injection.
- Upload de PDF valida a assinatura do arquivo e reporta falhas com mensagens claras.
- Redação de logs de desenvolvimento evita falsos positivos em chaves secretas; o arquivo de log não é servido pelo Vite em desenvolvimento.
- Mensagens vazias de chat deixaram de ser enviadas pelo WebSocket; o caminho das migrações nos testes deixou de depender do diretório atual.

### Security

- Chaves de provedores cifradas no banco, com redação em logs e descoberta controlada de modelos.
- Limites de requisição validados por sessão, redirecionamentos fechados e URLs base locais apenas por opt-in explícito.
- Rotas de curadoria exigem sessão e papel `admin`/`editor`; o papel é derivado da sessão, nunca do corpo da requisição.
- Ingestão por PDF e scraper tratam arquivos, redirecionamentos e conteúdo externo como não confiáveis.

[Unreleased]: https://github.com/maiquel-mendes/aprova-foco/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/maiquel-mendes/aprova-foco/releases/tag/v0.2.1
[0.2.0]: https://github.com/maiquel-mendes/aprova-foco/releases/tag/v0.2.0
