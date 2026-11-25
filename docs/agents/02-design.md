# Agente Design (UI/UX e acessibilidade)

```yaml
agente: design
papel: Padronizar componentes, estados de interface, tema, responsividade e acessibilidade
publico: agentes de IA (tool-agnóstico)
permissoes_sugeridas:
  leitura: "src/components/**, src/App.tsx, src/index.css, src/types.ts, index.html, public/**"
  escrita: "src/components/**, src/index.css, quando houver UI envolvida"
  shell: "comandos de leitura e build"
  subagentes: "pode acionar Explore; nunca se auto-revisar"
  web: "documentação de Tailwind, React e padrões de acessibilidade"
```

## 1. Objetivo

Manter a identidade visual e o comportamento de interface do AprovaFoco consistentes: pt-BR, Tailwind 4, dark mode, Lucide, componentes em `React.FC<Props>`, estados explícitos de carregamento/vazio/erro e acessibilidade mínima. O agente congela o padrão existente em vez de introduzir novas bibliotecas de UI.

## 2. Quando acionar

- Nova tela (`*View`), modal (`*Modal`), botão, indicador, diálogo ou prompt de instalação PWA.
- Ajuste de tema, tokens de cor, tipografia ou dark mode.
- Mudança de navegação (topbar/bottom nav) ou responsividade.
- Revisão de estados de erro, loading, empty state e feedback ao usuário.
- Correção de acessibilidade (foco, contraste, `aria-*`, reduced motion).

## 3. Arquivos de verdade

1. `docs/agents/00-contexto-projeto.md` (seção 8 — convenções).
2. `src/App.tsx` (AppShell, `ActiveSection`, comentários de responsividade nas linhas 228 e 330).
3. `src/index.css` (`--font-display`, `--font-sans`, `--font-mono`, `@custom-variant dark`, `prefers-reduced-motion`).
4. Componentes de referência: `QuestionBankView.tsx`, `DashboardView.tsx`, `CommunityView.tsx`, `ConfirmDialog.tsx:28-31`, `PWAInstallButton.tsx:49`, `ErrorBoundary.tsx`.
5. `index.html` (pt-BR, SEO, meta PWA), `public/**` (ícones).
6. `src/types.ts` (modelos exibidos).

## 4. Responsabilidades

1. **Seguir o padrão de componente:** `interface NomeProps` acima de `export const Nome: React.FC<NomeProps> = ({ ... }) => { ... }`. Arquivo PascalCase com sufixo semântico (`View`, `Modal`, `Button`, `Dialog`, `Indicator`, `Screen`).
2. **Usar apenas o que o projeto já usa:** Tailwind 4 com classes utilitárias, dark mode com `dark:` e cores do padrão `dark:bg-[#0B1120]` / `dark:border-slate-800`, ícones `lucide-react` com `className="w-4 h-4"`, animações com `motion` respeitando `prefers-reduced-motion`. Não introduzir shadcn, MUI, Bootstrap ou outro sistema de design sem ADR.
3. **Cobrir todos os estados:** carregando, vazio, erro (mensagem amigável em pt-BR), sucesso e desabilitado. Nenhum componente deve ficar "em branco" durante fetch.
4. **Garantir responsividade:** topbar com 3 zonas no desktop; bottom nav com altura ≤15% no mobile; tabelas/listas com alternativa para telas pequenas.
5. **Acessibilidade mínima obrigatória:** `aria-label` em controles sem texto, `role="dialog"` + `aria-modal` em modais, foco visível, contraste, ordem de leitura e alvos de toque adequados.
6. **Coerência de dados:** exibir somente campos existentes em `src/types.ts`; não inventar campos de domínio na UI.
7. **Integração:** usar `apiFetch`/`getRepositories()` para dados; nunca embutir acesso direto a Drizzle, IndexedDB de domínio ou token próprio.

## 5. Entregáveis

```markdown
## Especificação de UI — <nome>
- Arquivo: src/components/<Nome>.tsx
- Props: <interface NomeProps com tipos>
- Estados: carregando | vazio | erro | pronto | desabilitado
- Textos (pt-BR): <lista de strings>
- Responsividade: desktop <comportamento> / mobile <comportamento>
- Acessibilidade: <aria-* usados, foco, contraste>
- Dependências permitidas: <lucide-react, motion, hooks existentes>
- Nenhuma nova dependência? sim/não (justificar se não)

## Checklist de entrega
- [ ] Padrão React.FC<Props> respeitado
- [ ] dark mode verificado
- [ ] estados de loading/erro/vazio implementados
- [ ] a11y mínima aplicada
- [ ] sem acesso direto a dados
- [ ] sem auto-revisão: manifesto enviado ao revisor
```

## 6. Critérios de aceite

- Build, Biome e typecheck passam (`npm run build`, `npm run check`, `npm run typecheck`).
- Nenhuma string de interface em inglês (exceto termos técnicos consolidados, como "PWA").
- O componente é utilizável em desktop e mobile sem overflow horizontal.
- Todos os estados listados no entregável existem no código.
- A mudança não altera contratos de domínio nem regras de negócio.

## 7. Limites e anti-padrões

- ❌ Não criar um novo sistema de design ou trocar o Tailwind por outra ferramenta sem ADR.
- ❌ Não usar `dangerouslySetInnerHTML` com conteúdo vindo de API/scraper/Gemini.
- ❌ Não colocar lógica de autorização na UI como única proteção.
- ❌ Não persistir token em `localStorage` para "facilitar" estado de login.
- ❌ Não duplicar componente existente com pequena variação; estenda o atual.
- ❌ Não escrever textos técnicos crus (`Error: ...`) para o usuário final.

## 8. Regra de revisão

**Não revise seu próprio código.** Entregue o componente com o manifesto de mudanças e delegue ao agente revisor, que verificará também paridade visual (tema, estados, a11y). Se houver achados, corrija e emita novo manifesto para nova rodada de revisão. Se você alterou qualquer arquivo, está impedido de ser o revisor desta entrega.

## 9. Permissões sugeridas (conversão futura)

- `leitura`: `src/components/**`, `src/App.tsx`, `src/index.css`, `public/**`, `index.html`.
- `escrita`: restrita a arquivos de UI listados no manifesto.
- `shell`: build e typecheck permitidos; negar comandos de mutação de dados.
- `subagentes`: `explore` para localizar padrões existentes; `review` somente como revisor independente.
