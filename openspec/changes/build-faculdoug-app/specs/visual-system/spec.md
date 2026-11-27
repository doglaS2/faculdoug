## ADDED Requirements

### Requirement: Dual Theme Tokens

A interface SHALL usar exclusivamente os tokens de cor vigentes, nos temas claro e escuro, com `tokens.ts` como fonte da verdade e `tokens.css` como espelho idêntico. Até a Fase 4 valem os de `design.md` §8.3; a partir da Fase 5, os de §13.4 item 2 (paleta dos designs do aprovador). Todo par de contraste listado na seção vigente MUST ter razão ≥ 4.5:1.

#### Scenario: Contraste verificado por teste

- **WHEN** `pnpm test` roda o teste de tokens
- **THEN** cada par listado na seção vigente (§8.3 ou §13.4 item 2), nos dois temas, tem razão de contraste ≥ 4.5:1
- **AND** cada variável de `tokens.css` tem o mesmo valor que `tokens.ts`

#### Scenario: Texto sobre o gradiente (até a Fase 4)

- **GIVEN** os tokens de §8.3, antes da Fase 5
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

A interface SHALL usar as fontes prescritas, servidas localmente via Fontsource: Geist Variable e Instrument Serif até a Fase 4; a partir da Fase 5, as fontes dos designs do aprovador (§4 e §13.4), com os raios e sombras do código portado.

#### Scenario: Fontes locais

- **WHEN** a aplicação carrega sem acesso à internet
- **THEN** todas as famílias prescritas renderizam a partir de arquivos servidos pelo próprio servidor local

### Requirement: Motion Discipline

Dentro de `/app`, as animações SHALL usar somente `motion/react` e, a partir da Fase 5, os keyframes CSS portados dos `.html` de `docs/designs/` e o `CloudBackdrop` (`design.md` §13.4 item 9), e MUST NOT ter animação ligada ao scroll, exceto as revelações de entrada por `IntersectionObserver` copiadas dos `.html` (`design.md` §8.3 e §13.4), que com movimento reduzido mostram o conteúdo direto. Até a Fase 4, GSAP, ScrollTrigger, SplitText e Lenis SHALL existir somente nas rotas de login e landing; a partir da Fase 5 (§13.4) eles saem do projeto. Toda animação SHALL respeitar `prefers-reduced-motion`.

#### Scenario: Movimento reduzido

- **GIVEN** o navegador com `prefers-reduced-motion: reduce`
- **WHEN** o usuário abre `/login` e `/app`
- **THEN** não há animação de entrada com deslocamento, flutuação, stagger nem transição de tema animada

#### Scenario: Código pesado fora do app

- **WHEN** `pnpm --filter web check:chunks` roda após o build
- **THEN** nenhum chunk alcançável a partir das rotas `/app/*` importa `gsap`, `lenis`, `@paper-design` ou o chunk da landing

### Requirement: Application Shell

As rotas `/app/*` SHALL usar o shell de §8.4: sidebar a partir de 1024 px, barra inferior abaixo disso, topbar com estado de sincronização, botão Sincronizar e sino de notificações. A partir da Fase 5, a sidebar SHALL ser um trilho de ícones fixo, que não rola com a página, com Configurações logo abaixo de Notificações, e SHALL abrir por cima do conteúdo com o resto do app desfocado (`design.md` §13.4 item 12); o `CloudBackdrop` SHALL aparecer em todas as rotas `/app/*` (`design.md` §13.4 item 9).

#### Scenario: Estado de sincronização visível

- **GIVEN** uma sincronização em andamento
- **WHEN** o usuário olha a topbar
- **THEN** a pill mostra spinner e "Sincronizando…"
- **AND** ao terminar com sucesso, mostra "Atualizado há {x}"

#### Scenario: Layout móvel

- **WHEN** a largura da janela é 390 px
- **THEN** a sidebar some e a barra inferior mostra Início, Cadeiras, Calendário e Mais
- **AND** a partir da Fase 3 mostra Início, Cadeiras, Calendário, Anotações e Mais

#### Scenario: Sidebar recolhível

- **GIVEN** a Fase 5 e a largura de 1440 px
- **WHEN** o usuário rola uma página longa até o fim
- **THEN** o trilho de ícones continua visível, com Configurações logo abaixo de Notificações
- **AND** ao clicar em "Abrir menu", a sidebar completa aparece por cima do conteúdo e o resto do app fica desfocado
- **AND** `Esc`, o clique fora ou a navegação fecham a sidebar

#### Scenario: Fundo animado em todas as telas

- **GIVEN** a Fase 5
- **WHEN** o usuário abre qualquer rota `/app/*` portada, em qualquer tema
- **THEN** o `<canvas>` do `CloudBackdrop` está presente, com o tom rosa-lilás no tema claro
- **AND** com movimento reduzido, ele fica parado, com `data-shader-speed="0"`

### Requirement: Login Modal And Reauth Screen

O login SHALL ser o modal da landing portado de `docs/designs/landing/landingpage.html` (`design.md` §13.4 item 8), e `/login` SHALL renderizar o mesmo formulário em página cheia. O formulário SHALL pedir matrícula e senha, chamar `POST /api/session` e mostrar as mensagens de erro exatas de §8.5 por código de resposta.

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
- **THEN** o formulário de login aparece, com a matrícula preenchida
- **AND** um login bem-sucedido limpa o aviso

### Requirement: Design Port Fidelity

As telas Início, Cadeiras, Detalhe da cadeira, Grade, Calendário, Horas, Anotações, Notificações e Configurações SHALL ser o port do código de `docs/designs/` (`design.md` §13.4): marcação e visual copiados do `.html` de cada tela, com os dados trocados pelos da API e só as adaptações listadas em §13.4. Nenhum dado de exemplo dos designs SHALL aparecer no app (a grade curricular de Engenharia de Software não é dado de exemplo, `design.md` §13.4 item 11), e todo código derivado do React Bits SHALL trazer o aviso de licença de `design.md` §4.

#### Scenario: Sem dado de exemplo

- **GIVEN** o servidor em modo mock
- **WHEN** o usuário abre cada tela portada
- **THEN** nenhum texto de exemplo dos designs ("Ana", "Computação Gráfica", "Engenharia de Requisitos") aparece

#### Scenario: Aviso de licença do React Bits

- **WHEN** o teste varre `apps/web/src`
- **THEN** todo arquivo que contém `feDisplacementMap` começa com o aviso de licença do React Bits e `LICENSE-react-bits.md` existe

### Requirement: Accessibility Baseline

Toda página SHALL passar no axe sem violações `serious` ou `critical`, nos dois temas, e todo controle interativo SHALL ser operável por teclado com foco visível usando `--ring`. Exceção, por decisão do aprovador (`design.md` §13.4): nas rotas portadas dos designs, a regra `color-contrast` MUST NOT ser verificada, e as cores SHALL ficar iguais às dos designs.

#### Scenario: Auditoria axe

- **WHEN** o E2E roda o axe em cada rota da fase
- **THEN** zero violações `serious` e zero `critical` são reportadas
