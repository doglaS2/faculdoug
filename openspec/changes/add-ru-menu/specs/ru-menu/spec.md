## ADDED Requirements

### Requirement: RU Menu Snapshot

O servidor SHALL baixar, sem login, a página pública `<GURI_BASE_URL>run/publico/` 5 s depois de iniciar, a cada `FACULDOUG_RU_MENU_SYNC_INTERVAL_MS` (padrão 6 horas) e depois de cada "Sair e apagar dados" concluído. Da página, SHALL guardar só a tabela do RU de Alegrete, substituindo as refeições do período publicado e mantendo as de outros períodos. Falha de rede, resposta não 2xx, página sem a tabela de Alegrete ou HTML fora do formato SHALL deixar o banco como estava e gerar só um log sem o HTML (`design.md` §1 a §4).

#### Scenario: Semana de Alegrete gravada

- **GIVEN** a página com as tabelas de Bagé e de Alegrete da semana atual
- **WHEN** a busca roda
- **THEN** `ru_meals` tem o almoço e a janta de Alegrete de cada dia publicado, com os sete itens do cardápio
- **AND** nenhum prato de Bagé é gravado

#### Scenario: Sábado só com almoço

- **GIVEN** a tabela de Alegrete com o sábado só com a linha `Almoço`
- **WHEN** a busca roda
- **THEN** o sábado tem só a refeição `lunch`

#### Scenario: Texto normalizado

- **GIVEN** uma célula com quebra de linha e uma célula vazia
- **WHEN** a página é lida
- **THEN** a quebra de linha vira um espaço e a célula vazia vira `null`

#### Scenario: Semana anterior preservada

- **GIVEN** o banco com a semana anterior gravada
- **WHEN** a busca grava a semana atual
- **THEN** as refeições da semana anterior continuam no banco

#### Scenario: Refeição retirada

- **GIVEN** o banco com a janta de quarta da semana atual
- **WHEN** a busca lê a mesma semana sem essa janta
- **THEN** a janta de quarta sai do banco

#### Scenario: Falha não apaga

- **GIVEN** o banco com a semana atual gravada
- **WHEN** a busca recebe HTTP 500, uma página sem a tabela de Alegrete ou uma tabela sem a coluna `Prato Principal`
- **THEN** o banco continua igual e a busca não lança

#### Scenario: Sem credencial

- **GIVEN** o servidor iniciado sem credencial da Unipampa
- **WHEN** o agendador do RU dispara
- **THEN** a busca roda do mesmo jeito

### Requirement: RU Menu In Calendar API

`GET /api/calendar?month=YYYY-MM` SHALL incluir em cada dia o campo `meals`, com as refeições do RU guardadas para aquela data, almoço antes de janta, e `[]` quando não houver (`design.md` §5).

#### Scenario: Dia com cardápio

- **GIVEN** `ru_meals` com o almoço e a janta de uma data do mês
- **WHEN** chega `GET /api/calendar` daquele mês
- **THEN** o dia dessa data tem `meals` com `lunch` e depois `dinner`, cada um com os sete itens

#### Scenario: Dia sem cardápio

- **WHEN** chega `GET /api/calendar` de um mês
- **THEN** os dias sem refeição guardada têm `meals: []`

### Requirement: RU Menu In Day Panel

O painel do dia do calendário SHALL mostrar, depois de "Anotações", a seção "Restaurante Universitário" com um cartão "Almoço" e um "Janta", quando existirem, e cada item não nulo do cardápio com o seu rótulo. Um dia que só tem cardápio SHALL abrir o painel e SHALL manter, na grade, o visual de dia sem itens: sem destaque de dia marcado, sem ponto e fora da contagem de dias marcados (`design.md` §6).

#### Scenario: Abrir o cardápio do dia

- **GIVEN** um dia com almoço e janta guardados
- **WHEN** o aluno toca nesse dia no calendário
- **THEN** o painel mostra "Restaurante Universitário", com "Almoço" antes de "Janta" e o prato principal, o acompanhamento, a guarnição, a opção vegetariana, a salada, a sobremesa e o suco de cada um

#### Scenario: Item vazio omitido

- **GIVEN** um almoço com a guarnição `null`
- **WHEN** o painel do dia abre
- **THEN** o cartão do almoço não mostra a linha "Guarnição"

#### Scenario: Dia só com cardápio

- **GIVEN** um dia sem prazos, anotações e eventos, mas com cardápio
- **WHEN** o calendário é exibido
- **THEN** o botão do dia está habilitado e abre o painel
- **AND** a grade não mostra destaque de dia marcado nem ponto para esse dia

#### Scenario: Acessibilidade

- **WHEN** o painel com o cardápio abre, no tema claro e no escuro
- **THEN** o axe não acusa violação `serious` ou `critical`, inclusive de contraste no recorte da seção
