## ADDED Requirements

### Requirement: Home Hours Ring From GURI Requirements

O anel "Horas complementares" da Home SHALL mostrar as horas aprovadas do aproveitamento do GURI sobre a soma das horas exigidas de ACG e ACEE na Integralização Curricular (`design.md` §6), limitado a 100%. Sem esses totais, o arco SHALL ficar vazio. O anel SHALL NOT usar as horas solicitadas como total.

#### Scenario: Totais da Integralização presentes

- **GIVEN** grupos com 80 h aprovadas e a Integralização com ACG exigindo 360 h e ACEE exigindo 60 h
- **WHEN** a Home abre
- **THEN** o arco do anel marca 19%

#### Scenario: Sem totais da Integralização

- **GIVEN** grupos com horas aprovadas e solicitadas e nenhum total de ACG ou ACEE
- **WHEN** a Home abre
- **THEN** o arco do anel fica vazio

### Requirement: Hours Screen Without Manual Goals

A aba Horas SHALL mostrar, no topo, o total aprovado de todos os grupos e, em cada card de grupo, as horas aprovadas e as solicitadas, sem meta, percentual ou barra de progresso (`design.md` §5). Os blocos do histórico acadêmico SHALL continuar como estão.

#### Scenario: Grupos do GURI

- **GIVEN** os grupos ACEE com 60 h aprovadas de 60 h solicitadas, ACG Grupo I com 20 h de 30 h e ACG Grupo II com 0 h
- **WHEN** a aba Horas abre
- **THEN** o topo mostra "80 h aprovadas", sem barra empilhada
- **AND** o card ACEE mostra "60 h" e "60 h solicitadas", sem barra

### Requirement: No Manual Hour Goals Setting

O app SHALL NOT oferecer metas de horas manuais (`design.md` §2 e §3). Configurações SHALL NOT ter o card "Metas de horas". `GET /api/settings` e `PUT /api/settings` SHALL responder `404 not_found`. `GET /api/hours` SHALL devolver só `groups` e `requests`.

#### Scenario: Configurações sem metas

- **WHEN** o usuário abre Configurações
- **THEN** não existe a seção de metas de horas

#### Scenario: Rota de configurações removida

- **WHEN** o app chama `PUT /api/settings` com `{"hourTargets":{"x":1}}`
- **THEN** a resposta é `404 not_found`
- **AND** nada é gravado em `meta.hour_targets`
