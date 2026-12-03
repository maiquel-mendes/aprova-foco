---
agente: developer
branch: feat/sidebar-nav-role-separation
base: fa38e8a
arquivos_alterados:
  - src/App.tsx
  - src/components/AppHeader.tsx
  - src/components/SideNav.tsx
  - tests/client/jogos-hub.test.ts
verificacoes_executadas:
  - npm run typecheck
  - npm run check
  - npm test
  - npx biome check --write src/App.tsx src/components/AppHeader.tsx src/components/SideNav.tsx tests/client/jogos-hub.test.ts
backend_afetado: nao
delegado_para_revisao: review
---

# Manifesto — feat/sidebar-nav-role-separation

## Objetivo

Separar visual e funcionalmente o que o **user comum** vê do que **admin/editor** vê, através de uma **sidebar lateral recolhível** no desktop, mantendo o bottom nav no mobile. A navegação é filtrada por papel de usuário (`userRole`) obtido do perfil já carregado no `App.tsx`.

## Mudanças

### `src/components/SideNav.tsx` (novo)

Barra lateral de navegação renderizada apenas em telas `lg+` (desktop). Lista de itens filtrada por papel:

- **user comum**: Questões, Painel IA, Simulados, Jogos, Comunidade, Perfil
- **editor**: tudo do user + Editorial PDFs
- **admin**: tudo do editor + Configurações

O rodapé mostra nome, e-mail, nível, XP e um chip de papel (user/editor/admin). Contém botão de colapsar/expandir (`w-16` ↔ `w-64`), item Perfil e botão Sair. Estados ativo/hover com suporte a dark mode.

### `src/components/AppHeader.tsx` (novo)

Top bar extraída do `App.tsx`. Contém logo AprovaFoco, navegação principal por papel (mesma regra do SideNav) e menu da conta com: Assinatura, Perfil, Painel e Sair. Menu fecha ao clicar em uma opção. Acessível: `aria-expanded`, `aria-controls`, teclado com Escape.

### `src/App.tsx`

- Remove o header inline (substituído por `AppHeader`).
- Adiciona `SideNav` antes do `<main>`.
- Novo estado `isNavCollapsed` para controlar a colapso da sidebar.
- Remove variáveis não usadas (`accountTriggerRef`, `openProfile`, `profileFocus`, `userInitials`).
- O botão Sair da sidebar chama `handleSignOut`; seleção de seção chama `goToSection(id as ActiveSection)`.
- Bottom nav mobile mantido inalterado (usa `navItems` já existente).

### `tests/client/jogos-hub.test.ts`

Ajuste da contagem de linhas de `src/App.tsx` (550 → 459) após a extração do header para `AppHeader.tsx`.

## Por que sidebar no desktop e bottom nav no mobile

O AGENTS.md define "topbar com 3 zonas no desktop e bottom nav com altura ≤15% no mobile". A sidebar lateral é uma camada acima da top bar no desktop, não substitui o bottom nav mobile, respeitando o contrato de navegação já estabelecido.

## Limitações declaradas

- A colapso da sidebar não persiste em localStorage; reabre exposta ao recarregar.
- O menu da conta fecha programaticamente ao selecionar uma opção, mas não fecha ao clicar fora (poderia ser adicionado em entrega futura).
- Não há testes unitários dedicados aos novos componentes (SideNav/AppHeader); cobertura vem do snapshot de linhas no `jogos-hub.test.ts`.
