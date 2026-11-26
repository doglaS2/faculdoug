## ADDED Requirements

### Requirement: Local Landing Route

A landing SHALL ser exibida em `/` para quem não está autenticado e sempre em `/sobre`. Quem está autenticado e acessa `/` SHALL ser redirecionado para `/app`. Todo dado exibido SHALL ser fictício, vindo de `demo-data.ts`. A página MUST NOT usar marca ou logo da Unipampa e SHALL exibir o aviso de projeto não oficial no rodapé.

#### Scenario: Visitante

- **GIVEN** nenhuma sessão
- **WHEN** o usuário abre `/`
- **THEN** a landing aparece e o botão "Entrar" leva a `/login`

#### Scenario: Aviso não oficial

- **WHEN** o usuário rola até o rodapé
- **THEN** lê "Projeto independente de um aluno. Não é um sistema oficial da Unipampa."

### Requirement: Landing Sections

A landing SHALL conter, na ordem de `design.md` §13.1:
1. navbar;
2. hero com gradiente mesh diagonal e mockups de celular e navegador;
3. seção do enxame de cursores;
4. prévia do sistema revelada no scroll;
5. hub de integrações (GURI, Moodle e WhatsApp "em breve");
6. bento com 5 recursos;
7. CTA final e rodapé.

#### Scenario: Hub de integrações

- **WHEN** a seção de integrações entra na viewport
- **THEN** três nós (GURI, Moodle e WhatsApp com o selo "em breve") ligam-se ao centro por feixes animados

### Requirement: Cursor Swarm Build-Up

A seção "Construído enquanto você rola" SHALL fixar o palco com `ScrollTrigger` (`pin:true`, `end:'+=300%'`, sem `position:sticky`), num total de 400vh de rolagem, e avançar, preso ao scroll, uma timeline de 12 passos. Em cada passo, um dos 8 cursores rotulados vai até um bloco, mostra a caixa de seleção com o tamanho real em px e revela o bloco. O HUD SHALL mostrar "8 agentes · {k}/12 camadas".

#### Scenario: Progresso pelo scroll

- **GIVEN** a largura de 1440 px e nenhuma preferência de movimento reduzido
- **WHEN** o usuário rola até a metade da seção
- **THEN** de 5 a 7 blocos estão visíveis e o HUD mostra o k correspondente

#### Scenario: Movimento reduzido ou tela estreita

- **GIVEN** `prefers-reduced-motion: reduce` ou largura < 768 px
- **WHEN** a seção entra na viewport
- **THEN** não há pin nem cursores, e os 12 blocos aparecem com fade simples

### Requirement: Scroll Reveal Preview

A seção "Seu semestre por dentro" SHALL mostrar a prévia do dashboard, construída com os componentes reais de `/app` e dados de demo, transformando-se de `rotateX 28°`, `scale .86` e `y 80` para a posição neutra, presa ao scroll.

#### Scenario: Prévia completa

- **WHEN** o usuário rola até o fim da seção
- **THEN** a prévia está sem rotação, em escala 1

### Requirement: Landing Performance Isolation

GSAP, Lenis e Paper Shaders SHALL ser carregados só nos chunks das rotas de landing e login. O shader SHALL pausar fora da viewport.

#### Scenario: Chunks isolados

- **WHEN** `pnpm --filter web check:chunks` roda
- **THEN** o script sai com código 0
