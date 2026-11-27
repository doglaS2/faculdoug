## ADDED Requirements

### Requirement: Sticky Note Board

A aba Anotações SHALL apresentar um mural de post-its arrastáveis (design.md §11), com seis cores de papel, posição persistida e ordem de empilhamento atualizada ao soltar.

#### Scenario: Arrastar persiste

- **GIVEN** um post-it em (100, 100)
- **WHEN** o usuário o arrasta até (400, 300) e recarrega a página
- **THEN** o post-it aparece em (400, 300), acima dos demais

#### Scenario: Teclado move

- **GIVEN** um post-it focado
- **WHEN** o usuário pressiona seta para direita com Shift
- **THEN** o post-it se move 64 px para a direita e a posição é salva

### Requirement: Note Editing

O usuário SHALL criar, editar (até 2000 caracteres), recolorir, fixar e excluir post-its. A exclusão SHALL exigir confirmação.

#### Scenario: Criar e editar

- **WHEN** o usuário clica "Nova anotação", digita "Estudar árvores AVL" e tira o foco
- **THEN** o post-it amarelo é salvo com esse texto

#### Scenario: Limite de texto

- **WHEN** o usuário tenta salvar 2001 caracteres
- **THEN** a API responde 400 e a interface impede a digitação além de 2000

### Requirement: Notes Linked To Course And Date

Um post-it SHALL poder ser ligado a uma cadeira e a uma data. Post-its com data SHALL aparecer no Calendário, os ligados a uma cadeira SHALL aparecer no Detalhe da cadeira até a Fase 4 (a partir da Fase 5, só no mural; `design.md` §13.4 item 11) e os fixados SHALL aparecer no Início até a Fase 4 (a partir da Fase 5, só no mural). A partir da Fase 5, post-its com data SHALL aparecer no "Calendário da Semana" do Início e SHALL poder ser marcados e desmarcados como feitos (`done`, persistido; `design.md` §11 e §13.4 item 12).

#### Scenario: Post-it com data

- **WHEN** o usuário define a data 05/12 num post-it
- **THEN** o dia 05/12 do Calendário mostra o ícone de anotação e o painel do dia lista o post-it

#### Scenario: Layout estreito

- **WHEN** a largura é menor que 1024 px
- **THEN** os post-its aparecem em coluna, sem arrastar, com os fixados primeiro

#### Scenario: Marcar post-it como feito

- **GIVEN** a Fase 5 e um post-it com data na semana atual
- **WHEN** o usuário clica nele no "Calendário da Semana" do Início
- **THEN** o post-it aparece marcado e `PATCH /api/notes/:id` grava `done: true`
- **AND** a marcação sobrevive a um reload, e um novo clique desmarca
- **AND** `done` com valor que não é booleano é recusado com 400
