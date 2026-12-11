## ADDED Requirements

### Requirement: Course Read From Integralização

The system SHALL read the `Curso:`, `Versão Currículo:` and `Código EMEC do curso:` header fields of the student's GURI Integralização report on every GURI sync, store them in that student's own database and return them as `course` in `GET /api/academic`, without reading or storing any other header field.

#### Scenario: Header stored and returned

- **GIVEN** the GURI Integralização header has `Curso: ALES - CURSO DE ENGENHARIA DE SOFTWARE`, `Versão Currículo: 2018T` and `Código EMEC do curso: 1103689`
- **WHEN** the student syncs and calls `GET /api/academic`
- **THEN** `course` is `{ name: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE', curriculumVersion: '2018T', emec: '1103689' }`

#### Scenario: No header yet

- **GIVEN** a student whose Integralização was never synced
- **WHEN** the student calls `GET /api/academic`
- **THEN** `course` is `null`

#### Scenario: Admin does not see the course

- **GIVEN** students of different courses have synced
- **WHEN** the admin lists students
- **THEN** the response has no course, curriculum or academic field

### Requirement: Grade Built From The Student's Integralização

The system SHALL build the Grade boxes from the student's synced Integralização components of kind `obrigatoria`, `estagio` or `tcc` that have an ideal semester, placing each in its ideal-semester column, with one column per semester from 1 to the highest semester shown.

#### Scenario: Ten-semester course

- **GIVEN** a Civil Engineering student whose Integralização lists components up to semester 10
- **WHEN** the student opens the Grade
- **THEN** the board has 10 semester columns and one box per listed component plus the course's CCCG slots

#### Scenario: Component outside the course data

- **GIVEN** a component in the student's Integralização whose code is not in the course data
- **WHEN** the student opens the Grade
- **THEN** the box shows the GURI name, has no prerequisite line and comes after the known components of its semester

### Requirement: Known Course Data

The system SHALL keep, for each of the six Alegrete undergraduate courses, fixed data with the PPC component names, prerequisites, CCCG slots, three shortcuts and the ACG group minimum. It SHALL match a student's course first by the e-MEC code; when the e-MEC code is absent or matches no course, it SHALL match the course whose components share the most codes with the student's grade boxes, only if those shared codes are more than half of the boxes, taking the first course in the fixed order on a tie. It SHALL NOT match by course name. It SHALL show the odd/even offer labels of the semester columns and of the inspector only for Software Engineering. It SHALL draw a prerequisite line only when both components are boxes in the student's grade.

#### Scenario: Course matched by e-MEC

- **GIVEN** a student whose course e-MEC is `103441`
- **WHEN** the student opens the Grade
- **THEN** the top badge reads "Ciência da Computação", the shortcuts are the three listed for that course and selecting `AL0506` marks `AL0493` as prerequisite

#### Scenario: Course matched by codes when the e-MEC differs

- **GIVEN** a student whose course e-MEC matches none of the six and whose grade boxes are the Civil Engineering components
- **WHEN** the course is matched
- **THEN** the matched course is Civil Engineering, matched by codes

#### Scenario: Tie between courses

- **GIVEN** grade codes shared equally by Civil, Electrical, Mechanical and Telecommunications Engineering
- **WHEN** the course is matched by codes
- **THEN** the matched course is Civil Engineering, the first of them in the fixed order

#### Scenario: Codes from another campus

- **GIVEN** a student whose course e-MEC matches none of the six and whose grade codes are not mostly from one of the six courses
- **WHEN** the course is matched
- **THEN** no course matches

#### Scenario: Software Engineering keeps its approved areas

- **GIVEN** a Software Engineering student
- **WHEN** the student opens the Grade
- **THEN** the area filters are the five approved axes and `AL0331` uses the `comp` area with `AL0323` as prerequisite

#### Scenario: Other known courses use GURI categories as areas

- **GIVEN** a student of a known course other than Software Engineering
- **WHEN** the student opens the Grade
- **THEN** the area filters are the GURI categories present among the student's grade boxes (Obrigatórias, Estágio, TCC, CCCGs), in the approved area colors, and a category with no box has no filter

#### Scenario: Offer labels only for Software Engineering

- **GIVEN** a Civil Engineering student
- **WHEN** the student opens the Grade and selects `AL0381`
- **THEN** no semester column shows "Ímpar" or "Par", the inspector shows "5º Semestre" without "Oferta" and the impact text does not mention an odd or even semester

#### Scenario: Shortcut missing from the student's grade

- **GIVEN** a shortcut whose component code is not in the student's Integralização
- **WHEN** the student opens the Grade
- **THEN** that shortcut is not shown

### Requirement: Unknown Course Fallback

The system SHALL show, for a course not matched to the fixed data, the Grade built from the Integralização with no prerequisite lines, no CCCG slots, no area filters other than "Todas", no shortcuts, no odd/even offer labels, and the GURI course name in the top badge.

#### Scenario: Course from outside the six

- **GIVEN** a student whose course e-MEC is not one of the six and whose grade codes are not mostly from one of the six courses
- **WHEN** the student opens the Grade
- **THEN** the badge shows the GURI course name, only "Todas" is offered as filter and selecting any box marks no other box

### Requirement: Grade Empty Without Integralização

The system SHALL show only the text "Sincronize o GURI para ver a sua grade." on the Grade, with no filters, board, inspector, course badge or top hint, when the Integralização is not available or yields no box.

#### Scenario: Academic data unavailable

- **GIVEN** `GET /api/academic` fails or returns no components
- **WHEN** the student opens the Grade
- **THEN** the page shows "Sincronize o GURI para ver a sua grade.", no course box, no course badge and no "Clique em uma cadeira" hint

### Requirement: ACG Minimums Per Course

The system SHALL show the "ACG por grupo" block on the Hours page only for a matched course, using that course's PPC minimum for groups I, II and IV for every curriculum version, and the ACG total required by GURI in the explanatory text.

#### Scenario: Decimal minimum

- **GIVEN** a Civil Engineering student with 20 approved hours in group I and 75 ACG hours required by GURI
- **WHEN** the student opens Hours
- **THEN** group I shows "20 / 7,5 h" and the text says "Mínimo de 7,5 h nos grupos I, II e IV. O resto, até 75 h, vale de qualquer grupo."

#### Scenario: Unknown course

- **GIVEN** a student whose course is not matched
- **WHEN** the student opens Hours
- **THEN** the "ACG por grupo" block is not shown and the graduation totals still are

### Requirement: Unipampa Na Comunidade Counted As ACEE

The system SHALL treat Integralização categories and totals labeled "Unipampa na Comunidade" as ACEE, adding them to the ACEE graduation row and to the home hours goal.

#### Scenario: Two ACEE totals

- **GIVEN** an Electrical Engineering student with ACEE totals Unipampa Cidadã 60 h and Unipampa na Comunidade 20 h
- **WHEN** the student opens Hours
- **THEN** the ACEE row reads "Extensão – Unipampa Cidadã e na Comunidade (ACEE)" with 80 h required

### Requirement: GURI Course And Unknown Labels Logged

The system SHALL log, on each GURI sync that parses the Integralização with a header, one `guri_course` event with the course name, curriculum version, e-MEC, the matched curriculum slug or null, and how it matched (`emec`, `codes` or null). It SHALL log one `guri_unknown_labels` event when any Integralização category, Integralização total or hour group label is not recognized, with each label cut to 80 characters and each list to 20 items, or when the parsed Integralização has no `Curso:` field (with `missingHeader: true`). Neither event SHALL contain a matrícula, name, student id, situation, grade or hours.

#### Scenario: Known labels only

- **GIVEN** a Software Engineering student whose GURI labels are all recognized
- **WHEN** the sync finishes
- **THEN** the server log has one `guri_course` line with `curriculum: 'engenharia-de-software'` and `matchedBy: 'emec'`, no `guri_unknown_labels` line, and neither contains the matrícula, the student's name or the student id

#### Scenario: New label seen

- **GIVEN** an Integralização with a category "Práticas Fictícias"
- **WHEN** the sync finishes
- **THEN** a `guri_unknown_labels` line lists "Práticas Fictícias" under `categories`
