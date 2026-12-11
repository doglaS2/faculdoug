## ADDED Requirements

### Requirement: One Account Per Matrícula

The system SHALL keep one app account per matrícula in a global registry, each with its own SQLite database and encrypted vault under `users/<id>/`, and SHALL serve student routes from an app bound to that student's context only.

#### Scenario: Two students see only their own data

- **GIVEN** two students logged in and synced
- **WHEN** each calls every student read route with their own cookie
- **THEN** each response contains only that student's courses

#### Scenario: Note ids do not cross accounts

- **GIVEN** student 1 created a note
- **WHEN** student 2 sends PATCH or DELETE with that note id
- **THEN** the response is 404 and the note is unchanged

### Requirement: App Session Cookie

The system SHALL authenticate students with an HttpOnly, SameSite=Lax cookie `faculdoug_session` that stores only a random token whose SHA-256 is kept in the registry, valid for 30 days since last use.

#### Scenario: Request without session

- **WHEN** a student route is called without a valid cookie
- **THEN** the response is 401 `not_authenticated` and the web app goes to `/login`

#### Scenario: Cookie after sign out

- **GIVEN** a student signed out
- **WHEN** the old cookie is used
- **THEN** the response is 401

### Requirement: Terms Accepted Before Any Data

The system SHALL require acceptance of the current terms version before creating an account or storing anything, and SHALL require it again when the version changes.

#### Scenario: First login without acceptance

- **WHEN** a new matrícula logs in without `acceptTerms`
- **THEN** the response is 409 `terms_required`, neither Moodle nor GURI is contacted and nothing is stored

#### Scenario: First login with acceptance

- **WHEN** the student checks `Li e aceito os termos de uso` and submits
- **THEN** the account is created with the terms version and the login proceeds

#### Scenario: Terms version changed

- **GIVEN** an account that accepted an older version
- **WHEN** the student opens the app
- **THEN** the app shows `/termos`, student routes answer 403 `terms_required` and the student's sync does not run until acceptance

### Requirement: Login Rate Limit

The system SHALL reserve each login attempt before contacting Moodle or GURI and SHALL reject it with 429 `too_many_attempts`, without contacting them, when the matrícula would exceed 5 attempts or the IP would exceed 20 in the last 15 minutes; only rejected passwords keep their reservation.

#### Scenario: Sixth attempt blocked

- **GIVEN** five failed logins for a matrícula in 15 minutes
- **WHEN** a sixth login is posted
- **THEN** the response is 429 and the mock login counters do not change

#### Scenario: Concurrent attempts respect the limit

- **WHEN** ten logins with a wrong password for the same matrícula arrive at the same time
- **THEN** at most five reach Moodle and GURI and the rest answer 429

### Requirement: Inactive Accounts Deleted

The system SHALL delete every account whose last use (any authenticated request or accepted login) is older than 180 days, together with its data, vault and Google token.

#### Scenario: Recent login keeps the account

- **GIVEN** an account last seen 179 days ago
- **WHEN** the student logs in and the daily job runs the next day
- **THEN** the account still exists

#### Scenario: Daily job removes an inactive account

- **GIVEN** an account last seen 181 days ago
- **WHEN** the daily job runs
- **THEN** the account row and `users/<id>/` no longer exist and the log records `student_deleted` with reason `inactive`

### Requirement: Self Deletion

The system SHALL delete only the requesting student's account, data, vault and Google token on `DELETE /api/session`.

#### Scenario: Other students unaffected

- **GIVEN** two students
- **WHEN** student 2 uses `Sair e apagar dados`
- **THEN** student 1's responses are unchanged and student 2's directory is gone

### Requirement: Shared Public Data

The system SHALL fetch the RU menu once per interval for all students and SHALL use one library cache for all students.

#### Scenario: One RU fetch for many students

- **GIVEN** two open student contexts
- **WHEN** the RU scheduler runs
- **THEN** the RU page is fetched once and both calendars show the same week
