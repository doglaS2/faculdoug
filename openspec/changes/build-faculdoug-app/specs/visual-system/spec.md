## ADDED Requirements

### Requirement: Dual Theme Tokens

A interface SHALL usar exclusivamente os tokens de cor de `design.md` §8.3, nos temas claro e escuro, com `tokens.ts` como fonte da verdade e `tokens.css` como espelho idêntico. Todo par de contraste listado em §8.3 MUST ter razão ≥ 4.5:1. Os valores prescritos foram calculados (WCAG 2.x): por exemplo, accent claro `#C2306F` sobre branco dá ≈ 5.3:1.

#### Scenario: Contraste verificado por teste

- **WHEN** `pnpm test` roda o teste de tokens
- **THEN** cada par listado em §8.3, nos dois temas, tem razão de contraste ≥ 4.5:1
- **AND** cada variável de `tokens.css` tem o mesmo valor que `tokens.ts`

#### Scenario: Texto sobre o gradiente

- **WHEN** o teste compõe o painel de vidro de §8.3 sobre cada cor do mesh do tema
- **THEN** o texto do painel tem razão ≥ 4.5:1 contra cada resultado, nos dois temas

### Requirement: Theme Selection Without Flash

O usuário SHALL escolher entre os temas Claro, Escuro e Sistema. A escolha SHALL persistir em `localStorage['faculdoug-theme']` e SHALL ser aplicada antes da primeira pintura.

#### Scenario: Tema persistido

- **GIVEN** o usuário escolheu Escuro
- **WHEN** recarrega a página
- **THEN** `<html>` já tem a classe `dark` no primeiro frame
- **AND** o alternador mostra Escuro

#### Scenario: Seguir o sistema

- **GIVEN** a opção Sistema e o SO em modo escuro
- **WHEN** a página abre
- **THEN** o tema escuro é aplicado

### Requirement: Typography And Shape

A interface SHALL usar Geist Variable para texto de interface e Instrument Serif para títulos de destaque, servidos localmente via Fontsource, com os raios e sombras de §8.3.

#### Scenario: Fontes locais

- **WHEN** a aplicação carrega sem acesso à internet
- **THEN** as duas famílias renderizam a partir de arquivos servidos pelo próprio servidor local

### Requirement: Motion Discipline

Dentro de `/app`, as animações SHALL usar somente `motion/react`, com as durações de §8.3, e MUST NOT ter animação ligada ao scroll. GSAP, ScrollTrigger, SplitText e Lenis SHALL existir somente nas rotas de login e landing. Toda animação SHALL respeitar `prefers-reduced-motion`.

#### Scenario: Movimento reduzido

- **GIVEN** o navegador com `prefers-reduced-motion: reduce`
- **WHEN** o usuário abre `/login` e `/app`
- **THEN** não há SplitText, flutuação, stagger nem transição de página com deslocamento

#### Scenario: GSAP fora do app

- **WHEN** `pnpm --filter web check:chunks` roda após o build
- **THEN** nenhum chunk alcançável a partir das rotas `/app/*` importa `gsap`, `lenis` ou `@paper-design`

### Requirement: Application Shell

As rotas `/app/*` SHALL usar o shell de §8.4: sidebar a partir de 1024 px, barra inferior abaixo disso, topbar com estado de sincronização, botão Sincronizar e sino de notificações.

#### Scenario: Estado de sincronização visível

- **GIVEN** uma sincronização em andamento
- **WHEN** o usuário olha a topbar
- **THEN** a pill mostra spinner e "Sincronizando…"
- **AND** ao terminar com sucesso, mostra "Atualizado há {x}"

#### Scenario: Layout móvel

- **WHEN** a largura da janela é 390 px
- **THEN** a sidebar some e a barra inferior mostra Início, Cadeiras, Calendário e Mais
- **AND** a partir da Fase 3 mostra Início, Cadeiras, Calendário, Anotações e Mais

### Requirement: Animated Login Screen

A tela `/login` SHALL seguir §8.5 (Login): painel com gradiente mesh do tema ativo, título revelado por SplitText, três cards fictícios flutuando, formulário com matrícula e senha, e as mensagens de erro exatas por código de resposta.

#### Scenario: Erro de senha

- **WHEN** o login retorna 401
- **THEN** o formulário mostra "Matrícula ou senha incorretas." e mantém a matrícula digitada

#### Scenario: Sessão existente

- **GIVEN** o usuário autenticado
- **WHEN** acessa `/login`
- **THEN** é redirecionado para `/app`

#### Scenario: Reautenticação

- **GIVEN** o usuário autenticado com `authProblem.moodle = 'invalid_credentials'`
- **WHEN** clica "Entrar de novo" e chega em `/login?reauth=1`
- **THEN** a tela de login permanece, com a matrícula preenchida
- **AND** um login bem-sucedido limpa o aviso

### Requirement: Accessibility Baseline

Toda página SHALL passar no axe sem violações `serious` ou `critical`, nos dois temas, e todo controle interativo SHALL ser operável por teclado com foco visível usando `--ring`.

#### Scenario: Auditoria axe

- **WHEN** o E2E roda o axe em cada rota da fase
- **THEN** zero violações `serious` e zero `critical` são reportadas
