## ADDED Requirements

### Requirement: Home Screen

Até a Fase 4, a tela Início SHALL mostrar:
- a saudação "Olá, {primeiro nome}" e o termo atual;
- o card "Vence primeiro", com o prazo pendente mais próximo;
- a lista dos próximos 14 dias agrupada por dia;
- a seção de frequência por cadeira atual, quando houver dados do GURI;
- as 10 notificações mais recentes;
- até 3 anotações fixadas.

A partir da Fase 5, a tela Início SHALL seguir o novo design (`design.md` §13.4 item 12): cabeçalho com saudação, faixa "Vence primeiro", "Cadeiras do semestre" com frequência, "Horas complementares", "Calendário da Semana" com prazos e post-its marcáveis e as 3 notificações mais recentes; a lista dos próximos 14 dias, a grade de frequência e as anotações fixadas saem do Início.

#### Scenario: Vence primeiro

- **GIVEN** os prazos pendentes em 12 h, 48 h e 10 dias
- **WHEN** o Início carrega
- **THEN** o card "Vence primeiro" mostra o prazo de 12 h, com contagem textual
- **AND** até a Fase 4, a lista "Próximos 14 dias" mostra os três agrupados por dia

#### Scenario: Sem prazos

- **GIVEN** nenhum prazo nos próximos 14 dias
- **WHEN** o Início carrega
- **THEN** aparece "Nada vencendo nos próximos 14 dias."

#### Scenario: Antes da primeira sincronização

- **GIVEN** um banco sem cursos
- **WHEN** o Início carrega
- **THEN** aparecem skeletons e "Buscando seus dados no Moodle…"

#### Scenario: Calendário da Semana

- **GIVEN** a Fase 5, uma quarta-feira, um prazo enviado e um post-it com data nesse dia
- **WHEN** o Início carrega
- **THEN** os blocos vão de segunda a sexta da semana atual, com a quarta selecionada
- **AND** o prazo aparece marcado, com o selo "Moodle", e o post-it aparece desmarcado, com o selo "Anotação"
- **AND** clicar no post-it o marca como feito e a marcação sobrevive a um reload

### Requirement: Courses Split By Term

A tela Cadeiras SHALL ter as abas "Semestre atual" e "Anteriores". As cadeiras anteriores SHALL ser agrupadas por termo, em ordem decrescente, com "Sem semestre" por último.

#### Scenario: Contagem de pendências

- **GIVEN** uma cadeira com 2 prazos de ação, um deles com a tarefa já enviada para avaliação
- **WHEN** Cadeiras abre
- **THEN** o card mostra "1 pendência"

#### Scenario: Turma antiga só no GURI

- **GIVEN** uma turma do GURI de 2025/1 sem cadeira homônima no Moodle do mesmo termo, e outra turma de 2025/1 cuja homônima existe no Moodle
- **WHEN** o usuário abre Anteriores
- **THEN** a primeira aparece no grupo "1º semestre de 2025" sem selo e sem frequência
- **AND** a segunda não aparece duplicada
- **AND** uma turma antiga com vínculo manual de nome divergente também não aparece duplicada

#### Scenario: Separação

- **GIVEN** o termo atual 2026/2, com 3 cadeiras nesse termo e 25 em termos anteriores
- **WHEN** o usuário abre Cadeiras
- **THEN** a aba atual lista 3 cards
- **AND** Anteriores lista 25, agrupados por termo

### Requirement: Course Detail

O detalhe da cadeira SHALL mostrar tarefas com status e feedback, conteúdo por seção e frequência com registros (quando vinculada ao GURI). Até a Fase 4 ele SHALL mostrar também as anotações ligadas; a partir da Fase 5 (`design.md` §13.4 item 11) as anotações da cadeira ficam só no mural.

#### Scenario: Cadeira sem Moodle

- **GIVEN** uma turma do GURI sem cadeira no Moodle
- **WHEN** o usuário abre o detalhe dela
- **THEN** aparecem só o cabeçalho e a frequência, com o selo "Sem Moodle"

### Requirement: Curriculum Grid

A partir da Fase 5, a rota `/app/grade` SHALL mostrar a grade curricular de Engenharia de Software copiada de `docs/designs/grade-curricular/grade_curricular.html`, com dados fixos no cliente: semestres, cadeiras, filtros por área, linhas de pré-requisito e o simulador que mostra o que cada cadeira tranca. Outros cursos MUST NOT ser simulados com essa grade; eles ficam para uma mudança futura.

#### Scenario: Cadeira selecionada

- **WHEN** o usuário clica em "Programação Orientada a Objetos" na Grade
- **THEN** ela fica marcada como "Selecionada", "Algoritmos e Programação" aparece como "Pré-requisito" e as cadeiras que ela tranca aparecem como "Bloqueada", como no `.html`

### Requirement: Monthly Calendar

O Calendário SHALL mostrar a grade mensal, com os prazos e as anotações com data de cada dia. O usuário SHALL poder navegar entre meses e abrir a lista de um dia.

#### Scenario: Dia com prazo

- **GIVEN** um prazo em 28/11
- **WHEN** o usuário clica no dia 28
- **THEN** o painel lateral lista o prazo, com cadeira, horário e link

### Requirement: Hours Screen

A tela Horas SHALL listar os grupos ACG/ACEE com as cargas aprovada e solicitada e a meta opcional, além da tabela de solicitações e do link "Lançar horas no GURI".

#### Scenario: Sem meta definida

- **GIVEN** um grupo sem meta em `hourTargets`
- **WHEN** a tela Horas abre
- **THEN** o card mostra só as cargas, sem barra de progresso

### Requirement: Settings Screen

Configurações SHALL oferecer tema (pelo alternador da topbar, como no design, `design.md` §13.4 item 10), conta (matrícula e "Sair e apagar dados" com confirmação), estado da sincronização, vínculos GURI↔Moodle, metas de horas e, na Fase 6, WhatsApp.

#### Scenario: Vínculo manual

- **WHEN** o usuário escolhe, em Vínculos, a cadeira "RP VI 2026.2" para uma turma pendente
- **THEN** `PUT /api/links` grava o vínculo `manual`
- **AND** a frequência passa a aparecer no card da cadeira
