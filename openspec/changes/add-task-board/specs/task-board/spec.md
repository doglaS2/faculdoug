## ADDED Requirements

### Requirement: Board Columns

The app SHALL provide a page at `/app/tarefas`, titled "Tarefas", showing a board with exactly six columns in this order: "A fazer", "Fazendo", "Travado", "Pronto", "Entregue", "Expiradas". On screens at least 900 px wide all six columns SHALL be side by side, the page itself SHALL NOT scroll, and each column SHALL scroll vertically on its own. Each column SHALL show its name and the number of all cards it holds, including hidden cards and the collapsed ones of "Entregue". A closed card SHALL show its title, due date and time in the São Paulo time zone (or the "sem prazo" badge), course name when it has one, an origin badge ("Moodle" or "Minha") and the badges that apply. Clicking a card SHALL open its detail without a modal while the board stays visible: on screens at least 1280 px wide beside the board, and on screens from 900 px to 1279 px floating over the right part of the board, covering at most half of it.

#### Scenario: Six columns with independent scroll

- **GIVEN** a student with 30 cards in "A fazer" and 2 in "Fazendo" on a 1440×900 screen
- **WHEN** the student opens `/app/tarefas` and scrolls "A fazer" to the end
- **THEN** the six columns are visible in the fixed order
- **AND** the page scroll position is still 0 and "Fazendo" did not move

#### Scenario: Card detail beside the board

- **GIVEN** the board is open on a 1440×900 screen
- **WHEN** the student clicks a card
- **THEN** the card detail opens beside the board and the URL has `?cartao=<id>`
- **AND** the six columns remain fully inside the window

#### Scenario: Card detail floating on a narrower screen

- **GIVEN** the board is open on a 1024×768 screen
- **WHEN** the student clicks a card
- **THEN** the card detail floats over the right part of the board without dimming it
- **AND** the columns keep their width and at least three columns stay uncovered

### Requirement: Board Fits The Screen Width

On screens at least 900 px wide the six columns SHALL always fit in the available width, sharing it equally, whether the card detail is open or not, and neither the page nor the board SHALL ever scroll horizontally. A card SHALL adapt to its column width and SHALL never overflow it: its title wraps, long words included, and is cut with an ellipsis after two lines, the course name is cut with an ellipsis on one line, and the due date and badges wrap to new lines when they do not fit. 900 px SHALL be the narrowest screen that shows the six columns; narrower screens SHALL use the one-column board, where swiping changes a whole column and the page itself never scrolls horizontally.

#### Scenario: No horizontal scroll at any supported width

- **GIVEN** a board with a card whose title has 200 characters without spaces
- **WHEN** the student opens `/app/tarefas` at 900×800, 1024×768, 1280×800 and 1440×900, with the card detail closed and open
- **THEN** at every size the document and the board have no horizontal scroll
- **AND** the six columns are inside the window

#### Scenario: Below the narrowest width

- **GIVEN** a 640×800 screen
- **WHEN** the student opens `/app/tarefas`
- **THEN** the board shows one column at a time
- **AND** the document has no horizontal scroll

### Requirement: Real Animated Backdrop

The page `/app/tarefas` SHALL show the app's animated cloud backdrop, the same one the other app pages show, behind the board. It SHALL NOT add another backdrop, and neither the page nor the board SHALL paint an opaque background over its whole area, so the backdrop stays visible around and between the columns.

#### Scenario: Backdrop behind the board

- **GIVEN** the board is open on a 1440×900 screen
- **WHEN** the page has loaded
- **THEN** exactly one `canvas#cloud-shader-canvas` exists and no other canvas exists
- **AND** `[data-board]` and each of its ancestors inside the shell layer drawn over the backdrop have no background image and a background color that is not fully opaque

### Requirement: Moodle Cards Membership

The board SHALL hold one card for each Moodle activity of type assignment (`assign`) or quiz (`quiz`) in the courses of the current term, keyed by course module id, including activities without a due date. A new activity SHALL enter "A fazer" at the top. The app SHALL never delete a card by itself: only the student deletes cards. When a course is no longer in the current term, its cards SHALL stay in the columns where they ended, with the student's notes, frozen and read-only, and SHALL appear only under "Semestres anteriores".

#### Scenario: New assignment enters A fazer

- **GIVEN** a synchronized board
- **WHEN** a synchronization finds a new assignment in a current course
- **THEN** a Moodle card with that assignment's name is at the top of "A fazer"

#### Scenario: Activity without due date

- **GIVEN** a current-course assignment whose overview row shows "-" as due date and that has no calendar event
- **WHEN** the board loads
- **THEN** its card shows the "sem prazo" badge
- **AND** it never moves to "Expiradas"

#### Scenario: Course leaves the current term

- **GIVEN** a Moodle card in "Expiradas" with notes, in a course of term 2026/2
- **WHEN** the current term becomes 2027/1 and a synchronization runs
- **THEN** the card is not on the current board
- **AND** under "Semestres anteriores" it is in "Expiradas" with its notes, read-only

### Requirement: Removed From Moodle

When a synchronization reads a current course's activity list without error, with at least one section, and a Moodle activity of a card is absent from it in two such good reads of its course in a row, ignoring synchronizations that could not read the course, the card SHALL stay in its column with the student's notes, gain the badge "removida do Moodle" and stop synchronizing and changing column. A failed read of the course (network, HTTP or session error, unparseable answer) or an answer without sections SHALL NOT count as absence. An activity listed as present but not available to the student SHALL NOT count as absence. The student SHALL be able to hide, show, write notes on and delete such a card, and SHALL NOT be able to move or reorder it. When the activity is present again, the badge SHALL go away and synchronization SHALL resume.

#### Scenario: Absent twice

- **GIVEN** a Moodle card in "Fazendo" with notes
- **WHEN** two synchronizations in a row read its course without the activity
- **THEN** the card is still in "Fazendo" with its notes and the badge "removida do Moodle"
- **AND** "Mover para…" lists no destination

#### Scenario: Absent once

- **GIVEN** a Moodle card in "Fazendo"
- **WHEN** one synchronization reads its course without the activity and the next one reads it with the activity
- **THEN** the card never shows "removida do Moodle"

#### Scenario: Failed course read

- **GIVEN** a Moodle card in "Fazendo"
- **WHEN** two synchronizations in a row fail to read its course, or read it without any section
- **THEN** the card does not show "removida do Moodle" and is unchanged

#### Scenario: Failed read between two absences

- **GIVEN** a Moodle card in "Fazendo"
- **WHEN** one synchronization reads its course without the activity, the next one fails to read the course, and the next one reads it again without the activity
- **THEN** the card shows "removida do Moodle"

#### Scenario: Activity back

- **GIVEN** a card with "removida do Moodle"
- **WHEN** a synchronization finds the activity again
- **THEN** the badge is gone and the card follows Moodle again

#### Scenario: Delete a removed card

- **GIVEN** a card with "removida do Moodle"
- **WHEN** the student deletes it and confirms "Excluir esta tarefa?"
- **THEN** the card is no longer on the board

### Requirement: Past Semesters

The board SHALL show the current term by default and SHALL offer "Semestres anteriores", which shows the cards frozen at the end of earlier terms in the same six columns, each with its term. Those cards SHALL be read-only: no drag, no move, no edit, no hide, no delete; the server SHALL refuse any change to them with 409 `read_only`. A link to one of them (`?cartao=` or `?cmid=`, for example from the calendar) SHALL open "Semestres anteriores" with its detail. A student-created card without a course SHALL always belong to the current term.

#### Scenario: Browse earlier terms

- **GIVEN** a card frozen in "Entregue" from term 2026/1
- **WHEN** the student picks "Semestres anteriores"
- **THEN** the card is in "Entregue" with "2026/1" and opens a detail without editable fields

#### Scenario: Earlier term is read-only

- **WHEN** a client sends `PATCH /api/board/cards/<id>` for a card of an earlier term
- **THEN** the response is 409 `read_only` and nothing changes

### Requirement: Manual Moves

The board SHALL allow these manual moves and no others: "A fazer" to "Fazendo" or "Travado"; "Fazendo" to "A fazer", "Travado" or "Pronto"; "Travado" to "A fazer" or "Fazendo"; "Pronto" to "Fazendo"; "Pronto" or "Expiradas" to "Entregue" only for a card that accepts manual delivery; "Entregue" to "Pronto" only for a card that is in "Entregue" because of a manual move. A card accepts manual delivery when it is a student-created card, or a Moodle assignment that does not require online submission and has no grade yet. Reordering a card inside its own column SHALL be allowed for any card that is not frozen; a frozen card (with "removida do Moodle" or of an earlier term) SHALL NOT be reordered. A card that changes column without a chosen place, by an automatic rule or by a move without a target position, SHALL be placed at the top of the destination column. The server SHALL reject any other move with HTTP 409 `move_not_allowed` and change nothing. While a card is being dragged, the columns it cannot move to SHALL look dimmed, show a lock and SHALL NOT accept the drop, and an allowed column SHALL show "Soltar" while the card is over it. On screens at least 640 px wide each card SHALL have a "Mover" button, shown on hover and on focus, that opens "Mover para…" with only its allowed destinations.

#### Scenario: Allowed drag

- **GIVEN** a card in "Fazendo"
- **WHEN** the student drags it to "Pronto"
- **THEN** the card is in "Pronto" after reloading the page

#### Scenario: Forbidden columns dimmed while dragging

- **GIVEN** a Moodle assignment card with online submission in "Pronto"
- **WHEN** the student starts dragging it
- **THEN** every column except "Pronto" and "Fazendo" is marked forbidden and dimmed

#### Scenario: Moodle card cannot be delivered by hand

- **GIVEN** a Moodle assignment card with online submission in "Pronto"
- **WHEN** a client sends `PATCH /api/board/cards/<id>` with `column: "delivered"`
- **THEN** the response is 409 `move_not_allowed`
- **AND** the card stays in "Pronto"

#### Scenario: Blocked never goes straight to Ready

- **GIVEN** a student-created card in "Travado"
- **WHEN** a client asks to move it to "Pronto"
- **THEN** the response is 409 `move_not_allowed`

#### Scenario: Move to without position goes to the top

- **GIVEN** "Fazendo" with two cards
- **WHEN** the student moves a card from "A fazer" to "Fazendo" through "Mover para…"
- **THEN** that card is the first in "Fazendo"

#### Scenario: Undo a manual delivery

- **GIVEN** a student-created card moved by hand from "Pronto" to "Entregue"
- **WHEN** the student moves it to "Pronto"
- **THEN** the card is in "Pronto" and no longer has a delivery date

### Requirement: Automatic Delivery

A Moodle card SHALL move to "Entregue" by itself, from any column, when the submission appears in Moodle: an assignment whose overview status is "Enviado para avaliação", or a quiz with an attempt whose state is "Finalizada" or a grade. A quiz attempt in any other state, such as "Nunca enviadas" or "Em progresso", SHALL NOT count as a delivery, even when the quiz page shows a final grade box. A Moodle assignment that does not require online submission SHALL move to "Entregue" by itself when its grade appears. The move SHALL happen at the synchronization that sees the change, without any student action.

#### Scenario: Submission seen in the overview

- **GIVEN** a Moodle assignment card in "Fazendo"
- **WHEN** a synchronization reads "Enviado para avaliação" for it on the course overview page
- **THEN** the card is in "Entregue"

#### Scenario: Finished quiz

- **GIVEN** a quiz card in "A fazer"
- **WHEN** a synchronization finds a grade for it on the quiz index or a finished attempt on its page
- **THEN** the card is in "Entregue"

#### Scenario: Never submitted quiz attempt

- **GIVEN** a quiz card in "A fazer" whose page shows one attempt in state "Nunca enviadas" and the box "A sua nota final neste questionário é Ainda não avaliado"
- **WHEN** a synchronization reads that page
- **THEN** the card is not in "Entregue"

#### Scenario: Offline assignment graded

- **GIVEN** an assignment that does not require online submission, in "Expiradas"
- **WHEN** a synchronization finds a grade for it on the course overview page
- **THEN** the card is in "Entregue" with the "Nota saiu" and "entregue com atraso" badges

### Requirement: Automatic Expiry And Return

A card with a due date that is not delivered SHALL move to "Expiradas" when the due date passes, evaluated at every synchronization and every board request: a Moodle card from any work column including "Pronto"; a student-created card from any work column except "Pronto". A card SHALL leave "Expiradas" back to the column it was in before when its due date becomes empty or later than now (the teacher changed it, or the student edited their own task), and a student-created card SHALL also leave when moved by hand to "Entregue" or deleted. A card without a due date SHALL never expire.

#### Scenario: Moodle card expires from Pronto

- **GIVEN** a Moodle assignment card in "Pronto" due yesterday at 23:59 and not submitted
- **WHEN** the board loads
- **THEN** the card is in "Expiradas"

#### Scenario: Own card in Pronto does not expire

- **GIVEN** a student-created card in "Pronto" due yesterday
- **WHEN** the board loads
- **THEN** the card is still in "Pronto"

#### Scenario: Teacher moves the due date

- **GIVEN** a Moodle card in "Expiradas" that was in "Fazendo" before expiring
- **WHEN** a synchronization finds its due date moved to next week
- **THEN** the card is back in "Fazendo"

#### Scenario: Student edits the due date

- **GIVEN** a student-created card in "Expiradas" that was in "Travado"
- **WHEN** the student sets its due date to tomorrow
- **THEN** the card is back in "Travado"

### Requirement: Reopened Or Removed Submission

When a Moodle card is in "Entregue" because Moodle showed a submission, and Moodle no longer shows it as submitted (the teacher reopened it or the submission was removed), the card SHALL go back to the column it was in before "Entregue", and then follow the expiry rule.

#### Scenario: Reopened before the due date

- **GIVEN** a Moodle assignment delivered from "Pronto", due next week
- **WHEN** a synchronization reads "Nenhum envio" for it
- **THEN** the card is back in "Pronto"

#### Scenario: Reopened after the due date

- **GIVEN** a Moodle assignment delivered from "Fazendo", due yesterday
- **WHEN** a synchronization reads "Nenhum envio" for it
- **THEN** the card is in "Expiradas"

### Requirement: Late Delivery Badge

A card in "Entregue" SHALL show the badge "entregue com atraso" when it was delivered after its due date: for a Moodle assignment, when its page marks the submission time cell with `latesubmission`; for any card, when it moved from "Expiradas" to "Entregue"; for a card moved to "Entregue" by hand, when the move happened after its due date. The badge SHALL be kept until the card leaves "Entregue".

#### Scenario: Late Moodle submission

- **GIVEN** a Moodle assignment in "Expiradas"
- **WHEN** a synchronization sees it submitted and its page has `latesubmission`
- **THEN** the card is in "Entregue" with "entregue com atraso"

#### Scenario: Late badge before the page is read

- **GIVEN** a Moodle assignment in "Expiradas" whose page was not read yet
- **WHEN** a synchronization reads "Enviado para avaliação" for it on the overview
- **THEN** the card is in "Entregue" with "entregue com atraso"

#### Scenario: On-time submission

- **GIVEN** a Moodle assignment whose page has `earlysubmission`
- **WHEN** the board loads
- **THEN** its card in "Entregue" has no "entregue com atraso" badge

### Requirement: Grade Badge

A Moodle card SHALL show the badge "Nota saiu" when the grade column of the course overview page has a value for it that is not empty and not "-" (assignments), or when the grade column of the quiz index has a value that starts with a digit, ignoring anything after the first "/" (quizzes; "Ainda não avaliado" and "Ainda não avaliado/10,00" are not grades). The grade value SHALL NOT be shown on the board. Grades from GURI SHALL NOT affect the board.

#### Scenario: Grade appears

- **GIVEN** a Moodle assignment card without the badge
- **WHEN** a synchronization reads a grade for it in the overview grade column
- **THEN** the card shows "Nota saiu" and no grade number

#### Scenario: Grade column absent

- **GIVEN** a course overview page without a grade column
- **WHEN** a synchronization reads it
- **THEN** no card of that course gains "Nota saiu"

#### Scenario: Quiz not yet graded

- **GIVEN** a quiz whose grade on the quiz index is "Ainda não avaliado/10,00"
- **WHEN** a synchronization reads the index
- **THEN** its card does not show "Nota saiu"

### Requirement: Accepts Late Submissions Badge

A Moodle assignment card in "Expiradas" SHALL show the badge "ainda aceita envios" while its Moodle page offers the submission button, and SHALL lose it when the page no longer offers it. No date SHALL be shown with it. The detail of an undelivered assignment past its due date SHALL show "Envio atrasado: o Moodle ainda aceita" or "Envio atrasado: encerrado no Moodle". Synchronization SHALL re-read the page of each expired, undelivered assignment at most once every 24 hours for this purpose.

#### Scenario: Still accepting

- **GIVEN** an expired, undelivered assignment whose page has the "Adicionar envio" button
- **WHEN** the board loads
- **THEN** the card shows "ainda aceita envios"
- **AND** its detail shows "Envio atrasado: o Moodle ainda aceita"

#### Scenario: No longer accepting

- **GIVEN** the same card
- **WHEN** a synchronization re-reads the page and the button is gone
- **THEN** the badge disappears and the detail shows "Envio atrasado: encerrado no Moodle"

### Requirement: Student Tasks

The student SHALL be able to create a task with a required title of 1 to 200 characters and optional due date with time, course of the current term, description (up to 5000 characters), steps (up to 50 checkable items of 1 to 200 characters), links (up to 20, label up to 200 and `http`/`https` URL up to 2000) and observations (up to 5000). A new task SHALL start in "A fazer" unless another work column is chosen. The student SHALL be able to edit every field and delete the task.

#### Scenario: Create with title only

- **GIVEN** the board is open
- **WHEN** the student creates a task titled "Imprimir relatório"
- **THEN** a "Minha" card with that title is in "A fazer" with the "sem prazo" badge

#### Scenario: Title required

- **WHEN** a client sends `POST /api/board/cards` with title "   "
- **THEN** the response is 400 `invalid_body` and nothing is created

#### Scenario: Unsafe link refused

- **WHEN** a client saves a link with URL `javascript:alert(1)`
- **THEN** the response is 400 `invalid_body`

### Requirement: Hide And Delete

Any card of the current term SHALL be hideable: a hidden card stays in its column, is shown transparent and still counts in the column number, and can be shown again. Student-created cards and Moodle cards with "removida do Moodle" SHALL be deletable after the confirmation "Excluir esta tarefa?"; deleting any other Moodle card SHALL be refused with 409 `not_own`.

#### Scenario: Hidden card stays transparent

- **GIVEN** a card in "A fazer"
- **WHEN** the student hides it
- **THEN** the card is still in "A fazer", marked hidden and transparent

#### Scenario: Moodle card not deletable

- **WHEN** a client sends `DELETE /api/board/cards/<id>` for a Moodle card without "removida do Moodle"
- **THEN** the response is 409 `not_own` and the card remains

### Requirement: Delivered Column Window

The "Entregue" column SHALL show the cards delivered in the last 7 days and collapse older ones behind "Ver todas (+n)"; after "Ver todas", "Recolher anteriores" SHALL collapse them again. It SHALL offer the filter "7 dias", "14 dias", "30 dias" and "Semestre", where "Semestre" shows every card of the current term in "Entregue".

#### Scenario: Older deliveries collapsed

- **GIVEN** 3 cards delivered in the last 7 days and 5 delivered 20 days ago
- **WHEN** the board loads
- **THEN** "Entregue" shows 3 cards and "Ver todas (+5)"

#### Scenario: First synchronization with old deliveries

- **GIVEN** a student whose board was never synchronized and a Moodle assignment submitted, due 40 days ago
- **WHEN** the first synchronization creates its card
- **THEN** the card is in "Entregue" with its delivery date set to its due date
- **AND** it is collapsed behind "Ver todas" with the 7-day filter

#### Scenario: Thirty-day filter

- **GIVEN** the same cards
- **WHEN** the student picks "30 dias"
- **THEN** "Entregue" shows all 8 cards

#### Scenario: Collapse again

- **GIVEN** "Entregue" expanded with "Ver todas"
- **WHEN** the student picks "Recolher anteriores"
- **THEN** only the cards of the last 7 days are shown again with "Ver todas (+5)"

### Requirement: Card Detail

The detail of a Moodle card SHALL show, read-only: type (Tarefa or Questionário), course, badges, the teacher's text, the teacher's attachments with links to Moodle, "Aberta em" only when Moodle shows an opening date, the due date or "sem prazo", the late-submission line of the accepts-late requirement, and an "Abrir no Moodle" link; and an editable private field "Minhas anotações" of up to 5000 characters. Before the activity page was first read it SHALL show "Os detalhes chegam na próxima sincronização.". The detail of a card with "removida do Moodle" SHALL show "Esta atividade não está mais no Moodle." instead of that text and instead of "Abrir no Moodle". The detail of a student-created card SHALL show and edit title, due date, course, description, steps, links and observations.

#### Scenario: Moodle detail

- **GIVEN** a Moodle assignment whose page has an opening date, teacher text with a link and one attachment
- **WHEN** the student opens its detail
- **THEN** it shows "Aberta em", the text with the link, the attachment name and "Abrir no Moodle"
- **AND** the notes typed in "Minhas anotações" are still there after reloading

#### Scenario: No opening date

- **GIVEN** a Moodle assignment whose page has no "Aberto:" date
- **WHEN** the student opens its detail
- **THEN** no "Aberta em" line is shown

### Requirement: Mobile Board

On screens narrower than 900 px the board SHALL show one column at a time across the full width; swiping sideways SHALL change the column; the top SHALL show the current column name, its card count, "Coluna anterior" and "Próxima coluna" arrows and six dots with the position, each dot leading to its column. Dragging cards SHALL be disabled. "Nova tarefa" SHALL be a floating button that does not cover the bottom bar. Tapping a card SHALL open its detail in the app's dialog (a bottom sheet below 640 px), and "Mover para…" SHALL list only the allowed destinations of that card.

#### Scenario: Swipe to next column

- **GIVEN** a 390×844 screen on "A fazer"
- **WHEN** the student swipes left
- **THEN** "Fazendo" fills the screen and the top shows "Fazendo" and its count

#### Scenario: Arrows and dots

- **GIVEN** a 390×844 screen on "A fazer"
- **WHEN** the student taps "Próxima coluna" and then the sixth dot
- **THEN** "Fazendo" and then "Expiradas" fill the screen
- **AND** "Coluna anterior" is disabled on "A fazer" and "Próxima coluna" on "Expiradas"

#### Scenario: Move to with allowed destinations only

- **GIVEN** a Moodle assignment card with online submission in "Pronto" on a 390×844 screen
- **WHEN** the student opens "Mover para…"
- **THEN** the only destination listed is "Fazendo"

### Requirement: Board Header And Empty Columns

The top of the board SHALL show a chip with today's date and the current term (for example "16 dez · Semestre 2026/2"), the term selector of the past-semesters requirement and "Nova tarefa". "Nova tarefa" SHALL also be in "A fazer". An empty column SHALL stay on screen with its own text: "A fazer" "Nada para começar.", "Fazendo" "Nada em andamento.", "Travado" "Nada travado.", "Pronto" "Nada pronto para entregar.", "Entregue" "Nenhuma entrega nos últimos 7 dias." (with the chosen number of days, or "Nenhuma entrega neste semestre." for "Semestre") and "Expiradas" "Nada vencido.".

#### Scenario: Empty board

- **GIVEN** a synchronized board without any card
- **WHEN** the student opens `/app/tarefas`
- **THEN** the six columns are shown, each with its own empty text

### Requirement: Due Today And Tomorrow

A card in a work column whose due date is today in the São Paulo time zone and has not passed SHALL show the pill "Hoje" next to its due date, and a card due tomorrow SHALL show "Amanhã".

#### Scenario: Due later today

- **GIVEN** a card in "Fazendo" due today at 23:59 and another due tomorrow
- **WHEN** the board loads at 10:00
- **THEN** the first shows "Hoje" and the second "Amanhã"

### Requirement: Light Board Synchronization

Each Moodle synchronization SHALL read, for each current course, the course overview of assignments (`/mod/assign/index.php?id=<course>`, followed to `/course/overview.php`) only when the course has assignments, and the quiz index (`/mod/quiz/index.php?id=<course>`) only when the course has quizzes. It SHALL read an activity page (`/mod/assign/view.php` or `/mod/quiz/view.php`) only when the activity is new, Moodle reported an update for it (configuration, grades, grade items, feedback, comments or outcomes), its overview or index row changed, it is an expired undelivered assignment not read in the last 24 hours, it is an undelivered quiz due in the next 7 days or without due date not read in the last 24 hours, or it is an undelivered quiz whose due date passed after its last read; at most 10 activity pages per synchronization, upcoming due dates first, the rest left for the next one. A page that failed to parse SHALL NOT be read again within 24 hours. The synchronization SHALL count its logical Moodle requests (one per client call, a followed redirect included in the same call) and log the total as `moodleRequests` with the existing `sync_finished` event. A page with an unrecognized structure SHALL keep the previous facts and report a partial parse error, as today.

#### Scenario: Steady state cost

- **GIVEN** a mock with 4 current courses, all with assignments and 2 with quizzes, already synchronized once with all pages read and with an open Moodle session
- **WHEN** a second synchronization runs with no change in Moodle
- **THEN** it makes exactly 3 + 4 + 4 + 4 + 2 = 17 logical requests and reads no activity page
- **AND** the log `sync_finished` has `moodleRequests: 17`
- **AND** the mock received 21 requests (17 plus the 4 overview redirects)

#### Scenario: Page read cap

- **GIVEN** a course with 25 new assignments
- **WHEN** a synchronization runs
- **THEN** exactly 10 assignment pages are read, those with the nearest future due dates first, and the other 15 are read in later synchronizations

#### Scenario: Overview with unknown structure

- **GIVEN** a synchronized board and a course overview page without the assignments table
- **WHEN** a synchronization runs
- **THEN** the cards of that course keep their columns and the Moodle run records `parse_assign_overview`

### Requirement: Teacher Text Safety

The teacher's text SHALL reach the browser only as structured blocks of plain text runs, never as HTML. Links SHALL keep only `http` and `https` targets; images and embedded content SHALL become links labeled "Imagem no Moodle" or "Conteúdo no Moodle". The text SHALL be limited to 300 blocks and 20000 characters, after which the detail shows "O texto continua no Moodle.". Rows of tables nested inside a submission cell SHALL NOT be read as status rows.

#### Scenario: Script link neutralized

- **GIVEN** a teacher text with a link to `javascript:alert(1)` and an image
- **WHEN** the student opens the detail
- **THEN** the link text is shown without a link and the image is a link "Imagem no Moodle"

#### Scenario: Student table ignored

- **GIVEN** an assignment page whose "Texto online" cell contains a table written by the student
- **WHEN** the page is parsed
- **THEN** only the Moodle status rows are read

### Requirement: Per-Student Board Isolation

Board data SHALL live only in the requesting student's own database. A student SHALL NOT be able to read, change or delete another student's card; any such request SHALL answer 404 `not_found`. Logs SHALL NOT contain card titles, teacher text, grades or notes.

#### Scenario: Another student's card

- **GIVEN** students A and B, a card created by A, and an empty board for B
- **WHEN** B sends `GET`, `PATCH` or `DELETE` for that card id
- **THEN** each response is 404 `not_found` and A's card is unchanged

### Requirement: Deadlines And Calendar Lead To The Board

Each Moodle deadline of an assignment or quiz listed on the home page or in the calendar day dialog that has a course module id SHALL link to its card on the board (`/app/tarefas?cmid=<cmid>`); opening the board with a card or course module id that has no card SHALL show the board without detail and the message "Esse cartão não está mais no quadro."; the calendar day dialog SHALL keep its "Abrir no Moodle" link. A student-created task with a due date SHALL appear in the calendar on its due day with a link to its card (`/app/tarefas?cartao=<id>`). A deadline whose card is in "Entregue" SHALL count as submitted on the home page.

#### Scenario: Deadline opens the card

- **GIVEN** a deadline for assignment cmid 5011 on the home page
- **WHEN** the student clicks it
- **THEN** the board opens with the detail of that assignment's card

#### Scenario: Card no longer on the board

- **GIVEN** no card for cmid 9999
- **WHEN** the student opens `/app/tarefas?cmid=9999`
- **THEN** the board opens without detail and shows "Esse cartão não está mais no quadro."

#### Scenario: Own task in the calendar

- **GIVEN** a student-created task due on 2026-12-18
- **WHEN** the student opens 2026-12-18 in the calendar
- **THEN** the task is listed with a link to its card

### Requirement: Reminders Skip Delivered Cards

Deadline reminders, both in-app (24 h and 72 h) and push (24 h, 2 h and the morning summary), SHALL NOT be produced for an activity whose card is in "Entregue", in addition to the current rule for submitted assignments.

#### Scenario: Delivered quiz without in-app reminder

- **GIVEN** a quiz due in 20 hours whose card is in "Entregue"
- **WHEN** a synchronization runs
- **THEN** no 24 h reminder notification exists for that quiz

#### Scenario: Offline assignment delivered by hand without push

- **GIVEN** an assignment that does not require online submission, due in 20 hours, moved by hand to "Entregue" and not marked submitted by Moodle
- **WHEN** the push planner runs
- **THEN** no 24 h, 2 h or morning summary push mentions it

### Requirement: Mobile Sheets

On screens narrower than 640 px, every sheet the board opens (card detail, "Mover para…", new task and the "Entregue" filter) SHALL use the app's existing bottom sheet: it SHALL close by dragging it down from its handle or header, by tapping outside it, or with Esc, and SHALL NOT show a close (X) button. Closing the new task sheet with any field filled SHALL ask "Descartar esta tarefa?" and keep the sheet open unless the student confirms; while the task is being created the sheet SHALL NOT close. Closing the detail sheet with an edit not yet saved SHALL save it first.

#### Scenario: Drag down closes the detail

- **GIVEN** a 390×844 screen with a card detail open
- **WHEN** the student drags the sheet handle down past 30% of the sheet height
- **THEN** the detail closes

#### Scenario: Tap outside closes Mover para

- **GIVEN** a 390×844 screen with "Mover para…" open
- **WHEN** the student taps outside the sheet
- **THEN** the sheet closes and the card did not move

#### Scenario: New task draft is protected

- **GIVEN** a 390×844 screen with the new task sheet open and a title typed
- **WHEN** the student drags the sheet down
- **THEN** "Descartar esta tarefa?" appears and the typed title is still there after "Continuar editando"

#### Scenario: No close button

- **GIVEN** a 390×844 screen
- **WHEN** any board sheet is open
- **THEN** no visible close (X) button is shown

### Requirement: Navigation Placement

On screens narrower than 640 px the bottom bar SHALL show, in order, "Início", "Tarefas", "Calendário", "Anotações" and "Mais"; "Cadeiras" SHALL leave the bottom bar and appear in the "Mais" panel, and any page under `/app/cadeiras` SHALL highlight "Mais". On wider screens the side rail SHALL show "Tarefas" right after "Início", keeping "Cadeiras".

#### Scenario: Mobile bottom bar

- **GIVEN** a 390×844 screen
- **WHEN** the student opens the app
- **THEN** the bottom bar labels are "Início", "Tarefas", "Calendário", "Anotações", "Mais"

#### Scenario: Cadeiras inside Mais

- **GIVEN** a 390×844 screen
- **WHEN** the student opens "Mais" and picks "Cadeiras"
- **THEN** the courses page opens and "Mais" is the highlighted bottom slot

#### Scenario: Desktop rail

- **GIVEN** a 1440×900 screen
- **WHEN** the student opens the app
- **THEN** the side rail starts with "Início", "Tarefas", "Cadeiras"
