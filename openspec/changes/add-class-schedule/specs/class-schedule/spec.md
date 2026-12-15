## ADDED Requirements

### Requirement: Weekly Schedule From GURI

The system SHALL read the student's weekly class schedule from the `mh_*` entries of the GURI page `/pta/painel/meusHorarios/` that the GURI sync already downloads with a GET, without any extra request or POST. It SHALL store one slot per timed entry with weekday, start, end, course code, course name, room, kind (`teorica`, `pratica` or `extensao`) and the entry's "De:"/"Até:" dates, and replace the whole stored schedule on every successful read. An entry labeled "Extensao sem Horario" SHALL NOT become a slot.

#### Scenario: Timed entries become slots

- **GIVEN** a Meus Horários page with eight entries, one of them "Extensao sem Horario"
- **WHEN** the GURI sync runs
- **THEN** seven slots are stored with weekday, start, end, code, name, room without the "Sala Nº:" suffix, kind and the De/Até dates
- **AND** the current term is still read from the same page

#### Scenario: Shared class group

- **GIVEN** an entry whose first code line starts with "10/70 - AL9999 |"
- **WHEN** the page is parsed
- **THEN** the slot's code is `AL9999`

#### Scenario: Broken schedule keeps the previous one

- **GIVEN** a stored schedule and a Meus Horários page whose day header is not a known weekday
- **WHEN** the GURI sync runs
- **THEN** the stored schedule is unchanged, the current term is updated as usual and the sync reports the partial error `parse_meus_horarios_grade`

#### Scenario: Network failure keeps the previous schedule

- **GIVEN** a stored schedule
- **WHEN** the GET of Meus Horários fails at the network level
- **THEN** neither the schedule nor the current term changes

### Requirement: Teachers From The Academic Record

The system SHALL read the teacher rows that follow the "Docente (Titulação)" row of each attempt in the GURI academic record (report 4), dropping the trailing parenthesized title, and SHALL attach to a class the teachers of the attempts with situation "Matrícula" that have the same course code. A class without such teachers SHALL show no teacher line.

#### Scenario: Two teachers

- **GIVEN** an attempt AL9001 with situation "Matrícula" followed by the rows "DOCENTE FICTÍCIA DOIS (Mestre)" and "DOCENTE FICTÍCIO TRÊS (Doutor)"
- **WHEN** the record is parsed and the calendar is read
- **THEN** every AL9001 class lists the teachers "Docente Fictícia Dois" and "Docente Fictício Três" in that order, the record names shown in the same title case the app uses for GURI course names

#### Scenario: No teacher found

- **GIVEN** a class whose code has no "Matrícula" attempt in the record
- **WHEN** the calendar is read
- **THEN** the class has an empty teacher list and the interface shows no teacher line

### Requirement: Teacher Email From The Google Directory

When the Google `pessoas` feature runs in a Google sync, the system SHALL search the Google directory (`people:searchDirectoryPeople`, `readMask=names,emailAddresses`, `sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE`) by each teacher's full name, at most 30 names per run, and SHALL accept an email only when exactly one person is returned, one of that person's display names normalizes to the searched name and the email ends in `@unipampa.edu.br`. Results, including no match and ambiguous ones, SHALL be cached for 30 days. When `pessoas` does not run, or the Google account is disconnected, the cached emails SHALL be deleted. An email SHALL be shown as a `mailto:` link, and a teacher without an accepted email SHALL be shown without one.

#### Scenario: Unique match

- **GIVEN** `pessoas` granted and a directory returning one person named "Docente Fictícia Dois" with `docente.ficticia.dois@unipampa.edu.br`
- **WHEN** the Google sync runs and the calendar shows an AL9001 class
- **THEN** the teacher "Docente Fictícia Dois" has a `mailto:docente.ficticia.dois@unipampa.edu.br` link

#### Scenario: Ambiguous or foreign result

- **GIVEN** a directory returning two people for a name, or one person whose email is outside `unipampa.edu.br`
- **WHEN** the Google sync runs
- **THEN** that teacher has no email and the result is not searched again for 30 days

#### Scenario: Feature not granted

- **GIVEN** cached emails and a Google connection where `pessoas` or `chat` is no longer granted
- **WHEN** the next Google sync runs
- **THEN** no cached email remains and no teacher shows an email

### Requirement: Classes In The Calendar API

`GET /api/calendar` SHALL return `scheduleSynced` and, for each day, `classes` with start, end, code, name, room, kind and teachers, holding every stored slot whose weekday matches the day and whose De/Até range contains the day, ordered by start time. Holidays and recesses SHALL NOT be considered, and days outside a slot's range SHALL NOT receive it.

#### Scenario: Weekly expansion

- **GIVEN** a Monday slot valid from 2026-09-28 to 2027-01-26
- **WHEN** the calendar of 2026-12 is requested
- **THEN** every Monday of the month carries the class and no other weekday does

#### Scenario: Outside the period

- **GIVEN** a slot valid until 2026-12-19
- **WHEN** the calendar of 2027-01 is requested
- **THEN** no day of the month carries that class

#### Scenario: Schedule never synced

- **GIVEN** no successful schedule read yet
- **WHEN** the calendar is requested
- **THEN** `scheduleSynced` is false and every day has an empty `classes` list

### Requirement: Day Side Panel

From 1024 px wide, the calendar page SHALL show, next to the month grid, a panel for one selected day with the sections Aulas (always present) and Restaurante Universitário (only with meals), starting on today, following the approved design `docs/designs/calendario/calendario-aulas.html`. Every day SHALL be selectable there, selecting a day SHALL move the panel to it, and the day pop-up SHALL open only for days with deadlines, Agenda events or notes. Below 1024 px, the classes and the RU menu SHALL appear as sections of the day pop-up, and a day SHALL open the pop-up when it has any classes, meals, deadlines, events or notes. The sections of a day SHALL always follow the order Aulas, Restaurante Universitário, Prazos, Agenda, Anotações. The Aulas section SHALL end with the fixed text "Horário semanal do GURI; feriados e recessos não são considerados.". The panel SHALL be sticky, start at the top of the grid column, never be taller than the grid column nor reach closer than 16 px to the bottom of the viewport, never make the page taller, and scroll only inside its body.

#### Scenario: Panel opens on today

- **GIVEN** a 1440 px wide window
- **WHEN** the calendar page opens
- **THEN** the panel shows today's date, today's classes and the fixed legend

#### Scenario: Panel fits the screen

- **GIVEN** a 1440x900 window whose panel content is taller than the grid
- **WHEN** the student scrolls the panel body to the end
- **THEN** the page does not scroll, the grid keeps its position and the panel bottom is no lower than the grid bottom

#### Scenario: Selecting an empty day

- **GIVEN** a 1440 px wide window and a day without classes, meals, deadlines, events or notes
- **WHEN** the student clicks that day
- **THEN** the panel shows "Nenhuma aula neste dia." for it and no pop-up opens

#### Scenario: Day pop-up on a phone

- **GIVEN** a 390 px wide window and a day with classes, meals and a deadline
- **WHEN** the student taps that day
- **THEN** the pop-up shows the sections Aulas, Restaurante Universitário and Prazos in that order

#### Scenario: Schedule not yet synced

- **GIVEN** no successful schedule read yet
- **WHEN** the panel is shown
- **THEN** it says "A grade de horários aparece depois da próxima sincronização com o GURI."

#### Scenario: Calendar failed to load

- **GIVEN** the calendar request fails
- **WHEN** the panel is shown
- **THEN** it says "Não foi possível carregar o calendário."

### Requirement: Teacher Email Permission Notice

When the Google account is connected, `pessoas` or `chat` is not granted and a class of the loaded month has at least one teacher, the calendar page SHALL show the notice "Reconecte sua conta Google em Configurações para ver o e-mail dos professores." with a link to the settings page, with the same look as the Agenda permission notice. Without a connected account it SHALL NOT show the notice.

#### Scenario: Missing feature

- **GIVEN** a connected Google account without `pessoas` and a month with an AL9001 class that has teachers
- **WHEN** the calendar page opens
- **THEN** the notice is shown with a "Reconectar" link to `/app/configuracoes`

#### Scenario: No Google account

- **GIVEN** no Google account connected
- **WHEN** the calendar page opens
- **THEN** no teacher email notice is shown
