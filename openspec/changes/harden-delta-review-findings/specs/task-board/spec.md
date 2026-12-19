## ADDED Requirements

### Requirement: Student Task Limit

A student SHALL have at most 200 countable own tasks (`BOARD_OWN_TASK_LIMIT`). A countable own task is any task created by the student that is not of a previous term (its course has a known term different from the current one), in any column, hidden or not, with or without a course. Moodle cards and own tasks of a previous term SHALL NOT count. With 200 countable own tasks, `POST /api/board/cards` SHALL answer 409 `card_limit` and store nothing. The count and the insert SHALL run in the same transaction. The number 200 SHALL be defined once, as an exported constant used by the route, the query, the message and the tests. On `card_limit`, the "Nova tarefa" dialog SHALL stay open, keep what the student typed and show "Você chegou ao limite de 200 tarefas neste semestre. Apague alguma para criar outra."

#### Scenario: Limit reached

- **GIVEN** a student with 200 countable own tasks
- **WHEN** a client sends `POST /api/board/cards` with a valid body
- **THEN** the response is 409 `card_limit`
- **AND** the number of rows in `board_cards` is unchanged

#### Scenario: One below the limit

- **GIVEN** a student with 199 countable own tasks
- **WHEN** a client sends `POST /api/board/cards` with a valid body
- **THEN** the response is 201

#### Scenario: Delete frees a place

- **GIVEN** a student with 200 countable own tasks
- **WHEN** the student deletes one own task and creates another
- **THEN** the create answers 201

#### Scenario: Moodle cards and previous terms do not count

- **GIVEN** a student with 199 countable own tasks, Moodle cards and own tasks of a previous term
- **WHEN** a client sends `POST /api/board/cards` with a valid body
- **THEN** the response is 201
- **AND** the next create answers 409 `card_limit`

#### Scenario: Dialog keeps the draft

- **GIVEN** the "Nova tarefa" dialog with a typed title and description
- **WHEN** the create answers 409 `card_limit`
- **THEN** the dialog stays open with the same title and description
- **AND** the message "Você chegou ao limite de 200 tarefas neste semestre. Apague alguma para criar outra." is shown

### Requirement: Board List Without Task Text

Every query that returns more than one board card SHALL NOT select `description`, `observations`, `steps_json` or `links_json`. The list row type SHALL NOT have these fields, so reading one of them from a list row is a type error. Only the single-card query used by the card detail SHALL return them. The response of `GET /api/board` SHALL stay the same.

#### Scenario: List row without the text

- **GIVEN** an own task saved with description, steps, links and observations
- **WHEN** the board list query runs
- **THEN** its row for that task has none of the keys `description`, `observations`, `steps_json` and `links_json`

#### Scenario: Detail keeps the text

- **GIVEN** an own task saved with description, steps, links and observations
- **WHEN** a client sends `GET /api/board/cards/<id>`
- **THEN** the response has the same description, steps, links and observations that were saved
