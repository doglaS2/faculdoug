## ADDED Requirements

### Requirement: Academic Record Sync

A sincronização do GURI SHALL gerar e ler os relatórios Integralização (`hdnRelatorio=5`) e Histórico Escolar (`hdnRelatorio=4`) por `POST pta/relatorios/geraRelatorio`, seguido do GET no `redirect` devolvido. Ela SHALL guardar os componentes com seção, situação, período e período ideal, os totais de carga exigida e vencida e as tentativas com situação e média (`design.md` §4, §5, §10). O `redirect` MUST começar com `<guriBaseUrl>pta/relatorios/visualizaRelatorio/`. A URL do relatório MUST NOT aparecer em log. Falha de leitura de um relatório SHALL manter o retrato anterior daquele relatório e registrar `parse_integralizacao` ou `parse_historico`, sem impedir o outro relatório.

#### Scenario: Retrato gravado

- **WHEN** a sincronização do GURI roda contra o mock
- **THEN** `GET /api/academic` devolve os componentes e os totais da Integralização do mock, com as tentativas do Histórico em cada componente

#### Scenario: Integralização quebrada

- **GIVEN** um retrato acadêmico já gravado
- **AND** o cenário `guri-report-broken`
- **WHEN** a sincronização do GURI roda
- **THEN** a execução termina com `parse_integralizacao`, os componentes e totais anteriores continuam e as tentativas são regravadas

#### Scenario: Redirect para fora do GURI

- **GIVEN** o cenário `guri-report-bad-redirect`
- **WHEN** a sincronização do GURI roda
- **THEN** nenhum GET é feito para o host do redirect e a execução registra o erro de parse do relatório

### Requirement: Derived Component Status

Cada componente SHALL ter uma situação derivada no core (`design.md` §6):

- `concluida` quando a Integralização diz "Vencido";
- `cursando` quando diz "Matrícula", mesmo com reprovação anterior;
- `reprovada` quando não está vencido nem em matrícula e a tentativa mais recente do código é uma reprovação;
- `nao_cursada` nos demais casos.

Cada tentativa regular SHALL ter o semestre do curso em que foi feita, contado a partir do primeiro período regular do histórico.

#### Scenario: Reprovada sendo refeita

- **GIVEN** uma cadeira reprovada em 2024/1 e em "Matrícula" em 2026/2
- **WHEN** a situação é derivada
- **THEN** ela é `cursando`

#### Scenario: Semestre do curso

- **GIVEN** ingresso em 2024/1
- **WHEN** uma tentativa é de 2026/2
- **THEN** `courseSemester` é 6; uma tentativa em período especial tem `courseSemester` nulo

### Requirement: Curriculum Grid Status

A Grade SHALL mostrar a situação real de cada cadeira obrigatória, vinculada ao componente pelo código do GURI (`design.md` §8.1):

- reprovada em vermelho (`--danger`), com o selo "Reprovada";
- concluída na cor da área, com marca de concluída;
- em curso na cor da área, com o selo "Cursando".

Ao clicar numa cadeira, o inspetor SHALL mostrar a situação e cada tentativa, com período, situação do GURI e média. As caixas CCCG MUST NOT ganhar situação. Sem dados acadêmicos, a Grade SHALL funcionar como antes.

#### Scenario: Reprovação visível

- **GIVEN** Matemática Discreta reprovada por frequência no mock
- **WHEN** o usuário abre a Grade
- **THEN** a caixa de Matemática Discreta tem `data-status="reprovada"` e o selo "Reprovada"

#### Scenario: Detalhe no inspetor

- **WHEN** o usuário clica em Matemática Discreta
- **THEN** o inspetor mostra "Reprovada" e a tentativa "2024/1 · Reprovado por Frequência · Média 0,00"

#### Scenario: Volta ao normal ao refazer

- **GIVEN** Lógica Matemática reprovada e depois em "Matrícula"
- **WHEN** o usuário abre a Grade
- **THEN** a caixa tem `data-status="cursando"`, a cor da área e o selo "Cursando"

#### Scenario: Sem dados acadêmicos

- **GIVEN** `GET /api/academic` falhando
- **WHEN** o usuário abre a Grade e clica em Programação Orientada a Objetos
- **THEN** nenhuma caixa tem `data-status` e a seleção, os pré-requisitos e as bloqueadas aparecem como antes

### Requirement: Graduation Progress On Hours Screen

A tela Horas SHALL mostrar o quadro "Pra se formar" com carga exigida, vencida e faltante de ACG, ACEE, CCCG, obrigatórias, TCC e estágio, mais a ACEV como sub-linha e o total que falta. Ela SHALL mostrar também a lista "Cadeiras complementares (CCCG)", com as CCCGs em curso e cursadas, semestre do curso, situação e média, o quadro "ACG por grupo" com os mínimos do PPC e o bloco recolhível "Como pedir ACG" (`design.md` §8.2). O conteúdo atual da tela SHALL continuar abaixo.

#### Scenario: Quadro com os totais do mock

- **WHEN** o usuário abre Horas depois da sincronização
- **THEN** a linha ACG mostra "20 / 360 h" e "Faltam 340 h", a linha ACEE mostra "60 / 60 h" e "Concluído", e o total mostra "Faltam 2800 h para se formar"

#### Scenario: ACG por grupo

- **WHEN** o usuário abre Horas
- **THEN** "I – Ensino" mostra "20 / 36 h", "II – Pesquisa" mostra "0 / 36 h" e o grupo "ACEE - Unipampa Cidadã" não aparece no quadro

#### Scenario: Como pedir ACG

- **WHEN** o usuário abre Horas
- **THEN** "Como pedir ACG" está fechado, e ao clicar mostra os quatro passos

#### Scenario: CCCG em curso

- **WHEN** o usuário abre Horas
- **THEN** a lista CCCG mostra primeiro "TÓPICOS FICTÍCIOS DE COMPUTAÇÃO", com "Cursando" e "6º semestre · 2026/2", e depois a CCCG de inverno, com "Período Letivo Especial - Inverno/2026"

#### Scenario: Antes da primeira leitura

- **GIVEN** nenhum retrato acadêmico
- **WHEN** o usuário abre Horas
- **THEN** o quadro mostra "Sincronize o GURI para ver o que falta para se formar."

### Requirement: Complementary Hours Without Nested Rows

O parser de `/pta/aproveitamento` MUST ignorar linhas da tabela de grupos que contenham uma tabela aninhada, para que a tabela de solicitações (`tr.content-row`) nunca vire um grupo. Ele SHALL ler as solicitações de todas as tabelas de solicitações da página (`design.md` §9).

#### Scenario: Layout real do aproveitamento

- **GIVEN** a página com o grupo "ACEE - Unipampa Cidadã" e a linha `content-row` com a solicitação dele
- **WHEN** a página é lida
- **THEN** há exatamente um grupo, "ACEE - Unipampa Cidadã", e uma solicitação

#### Scenario: Solicitações de vários grupos

- **GIVEN** o aproveitamento do mock, com 3 grupos e 4 solicitações distribuídas entre eles
- **WHEN** a página é lida
- **THEN** há 3 grupos e as 4 solicitações, na ordem do documento
