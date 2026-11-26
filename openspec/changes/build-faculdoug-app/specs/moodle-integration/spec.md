## ADDED Requirements

### Requirement: Moodle Web Session Login

O core SHALL autenticar no Moodle pelo formulário web (`logintoken`, `MoodleSession`, `sesskey`). Quando uma chamada indicar sessão expirada, o core SHALL refazer o login uma única vez e repetir a chamada uma vez.

#### Scenario: Login bem-sucedido

- **GIVEN** credenciais válidas no mock
- **WHEN** `MoodleClient.login` executa
- **THEN** `sesskey` e `userId` ficam disponíveis

#### Scenario: Credencial recusada

- **GIVEN** o cenário `invalid-credentials` do mock
- **WHEN** `MoodleClient.login` executa
- **THEN** lança `AuthError('invalid_credentials')`

#### Scenario: Sessão expirada recuperada

- **GIVEN** o cenário `expired-session`
- **WHEN** uma chamada AJAX recebe `servicerequireslogin`
- **THEN** o cliente refaz o login uma vez e a chamada repetida tem sucesso

### Requirement: Semester Derived From Category

O sistema SHALL determinar o termo de cada cadeira do Moodle a partir de `coursecategory` (`N. SEMESTRE - YYYY`) ou, como alternativa, do padrão `YYYY.N` ou `YYYY/N` no shortname. O sistema MUST NOT usar a classificação `inprogress` do Moodle para separar semestres.

#### Scenario: Categoria padrão

- **WHEN** a cadeira tem `coursecategory` "2. SEMESTRE - 2026"
- **THEN** o termo é `{year:2026, period:2}`

#### Scenario: Shortname livre

- **WHEN** a cadeira tem categoria fora do padrão e shortname "RP VI 2026.2"
- **THEN** o termo é `{year:2026, period:2}`

#### Scenario: Cadeira antiga sem data de fim

- **GIVEN** uma cadeira com `enddate = 0` e categoria "1. SEMESTRE - 2025"
- **AND** o termo atual 2026/2
- **WHEN** a tela Cadeiras abre
- **THEN** a cadeira aparece em Anteriores, no grupo "1º semestre de 2025"

### Requirement: Deadline Snapshot

Cada sincronização SHALL substituir, numa transação, o conjunto de prazos pelo retorno de `core_calendar_get_action_events_by_timesort` (desde 7 dias atrás, até 50 eventos).

#### Scenario: Prazo entregue some

- **GIVEN** um prazo presente na sincronização anterior e ausente na atual
- **WHEN** a sincronização termina
- **THEN** o prazo não aparece mais no Início nem no Calendário

### Requirement: Course Contents

Para cada cadeira do termo atual, a sincronização SHALL ler `core_courseformat_get_state` e guardar seções e atividades (exceto `label`), registrando quando cada atividade foi vista pela primeira vez.

#### Scenario: Conteúdo exibido por seção

- **WHEN** o usuário abre o detalhe de uma cadeira atual sincronizada
- **THEN** as seções aparecem na ordem de `number`, com as atividades, o ícone por tipo e o link para o Moodle

#### Scenario: Atividade removida

- **GIVEN** uma atividade presente na sincronização anterior e ausente na atual
- **WHEN** a sincronização termina
- **THEN** a atividade some do Detalhe e deixa de ser lida como tarefa

### Requirement: Assignment Status And Feedback

A sincronização SHALL ler o HTML de `mod/assign/view.php` das tarefas selecionadas por §6.11 (no máximo 30 por execução) e SHALL extrair status do envio, status da avaliação, prazo, tempo restante, arquivos, nota e comentário de feedback pelos prefixos de rótulo de §6.5.

#### Scenario: Status lido

- **GIVEN** a fixture de uma tarefa com envio em rascunho
- **WHEN** o parser roda
- **THEN** `submissionStatus` não é nulo, `submitted` é `false` e `matchedLabels` contém `submissionStatus`

#### Scenario: Feedback novo gera notificação

- **GIVEN** a tarefa já lida antes, sem feedback
- **WHEN** a nova leitura encontra a nota "9,0" e um comentário
- **THEN** é criada uma notificação `feedback` com o título "Feedback do professor: {tarefa}"

### Requirement: Moodle Notifications Import

A sincronização SHALL importar as notificações popup do Moodle como notificações internas, deduplicadas pelo id. As notificações de `mod_assign` dos tipos `assign_due_soon`, `assign_due_digest` e `assign_overdue` SHALL ser descartadas.

#### Scenario: Filtro de lembretes do Moodle

- **GIVEN** duas notificações popup: uma `mod_assign/assign_due_soon` e uma `mod_forum`
- **WHEN** a sincronização roda duas vezes
- **THEN** existe exatamente uma notificação interna, a do fórum

### Requirement: Student First Name

O sistema SHALL obter o nome do aluno em `/user/profile.php` (primeiro `h1` de `#page-header`) e SHALL guardar o primeiro nome com só a inicial maiúscula para a saudação.

#### Scenario: Nome em maiúsculas

- **WHEN** o perfil traz "ALUNO TESTE"
- **THEN** a saudação é "Olá, Aluno"
