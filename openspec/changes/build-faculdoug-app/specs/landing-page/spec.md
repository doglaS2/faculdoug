## ADDED Requirements

### Requirement: Local Landing Route

A landing SHALL ser exibida em `/` para quem não está autenticado e sempre em `/sobre`. Quem está autenticado e acessa `/` SHALL ser redirecionado para `/app`. Todo dado exibido SHALL ser fictício, vindo de `demo-data.ts`. A página MUST NOT usar marca ou logo da Unipampa e SHALL exibir o aviso de projeto não oficial no rodapé.

#### Scenario: Visitante

- **GIVEN** nenhuma sessão
- **WHEN** o usuário abre `/`
- **THEN** a landing aparece e o botão "Entrar no sistema" abre o modal de login

#### Scenario: Aviso não oficial

- **WHEN** o usuário rola até o rodapé
- **THEN** lê "Projeto independente de um aluno. Não é um sistema oficial da Unipampa."

### Requirement: Landing Sections

A landing SHALL ser o port fiel de `docs/designs/landing/landingpage.html` (`design.md` §13.4), com as seções na ordem do design: botão de tema flutuante, hero com shader de nuvens e wordmark, prévia do dashboard, seção "unificação", seção open source e rodapé. A prévia SHALL mostrar só recursos que o app tem.

#### Scenario: Prévia fiel aos recursos

- **WHEN** o usuário rola até a prévia do dashboard
- **THEN** vê cadeiras com frequência, horas complementares, próximos prazos e calendário com dados fictícios
- **AND** não vê notas, "Já feitas", "A cursar" nem progresso do curso

### Requirement: Landing Performance Isolation

O código da landing, incluindo o shader WebGL, SHALL ficar num chunk carregado só pelas rotas `/` e `/sobre`. O shader SHALL pausar fora da viewport e ficar parado com movimento reduzido.

#### Scenario: Chunks isolados

- **WHEN** `pnpm --filter web check:chunks` roda
- **THEN** o script sai com código 0, sem nenhum chunk de `/app/*` alcançando o chunk da landing

#### Scenario: Movimento reduzido

- **GIVEN** `prefers-reduced-motion: reduce`
- **WHEN** a landing abre
- **THEN** o shader expõe `data-shader-speed="0"` e não anima
