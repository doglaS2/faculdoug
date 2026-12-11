## ADDED Requirements

### Requirement: Password Never Persisted

The system SHALL use the Unipampa password only inside the login request, in memory, and SHALL NOT write it to any file, database, log, environment variable or response.

#### Scenario: No password bytes on disk after use

- **GIVEN** a student logged in, the sync ran and the student signed out
- **WHEN** every file under the data directory is scanned, including WAL files
- **THEN** the test password is not found in UTF-8, Latin-1 or base64

#### Scenario: Legacy stored password removed

- **GIVEN** a data directory that still holds the old `unipampa` vault entry
- **WHEN** the new version starts
- **THEN** the entry is overwritten and deleted and the log records `legacy_password_removed`

### Requirement: Login Opens Both Sessions

The system SHALL log into Moodle and GURI in parallel on `POST /api/session` and SHALL accept the login when at least one source succeeds, reporting the outcome per source.

#### Scenario: Both sources succeed

- **WHEN** valid credentials are posted and both systems answer
- **THEN** the response is 200 with `sources.moodle = 'ok'` and `sources.guri = 'ok'` and both session cookies are saved encrypted

#### Scenario: One source unavailable

- **GIVEN** the GURI login endpoint answers 503
- **WHEN** valid credentials are posted
- **THEN** the response is 200 with `sources.guri = 'unavailable'`, the GURI source is paused with `session_expired` and the login screen shows the partial-login notice before entering the app

#### Scenario: Wrong password

- **WHEN** a wrong password is posted and no source succeeds
- **THEN** the response is 401 `invalid_credentials` and nothing is saved

#### Scenario: Moodle rejects the password

- **WHEN** Moodle answers `invalid_credentials` and GURI accepts the same credentials
- **THEN** the response is 401 `invalid_credentials` and no account or session is saved

#### Scenario: Both systems down

- **WHEN** both login endpoints are unreachable
- **THEN** the response is 502 `unipampa_unreachable`

### Requirement: Sessions Survive Restart

The system SHALL persist each source's cookie jar after login and after every sync run, and SHALL restore them on startup without the password.

#### Scenario: Restart keeps sync working

- **GIVEN** a logged-in student with saved sessions
- **WHEN** the server restarts and the scheduled sync runs
- **THEN** Moodle and GURI sync succeed and no login request reaches either system

### Requirement: No Background Login

The system SHALL NOT log into Moodle or GURI outside `POST /api/session`; an expired session SHALL pause that source with `session_expired`, create a notification and show a re-login banner.

#### Scenario: Expired session pauses the source

- **GIVEN** the Moodle session expired on the server side
- **WHEN** the sync runs
- **THEN** the Moodle source pauses with `session_expired`, the mock login counters do not change, a notification `Sessão do Moodle expirou` is created and the banner `expired-moodle` offers `Entrar de novo`

#### Scenario: Transport failure does not pause

- **GIVEN** a valid Moodle session
- **WHEN** a sync call receives an HTML 502 page from the proxy
- **THEN** the run ends with `network`, the source is not paused and no notification is created

#### Scenario: Re-login clears the pause

- **GIVEN** the GURI source is paused with `session_expired`
- **WHEN** the student logs in again and GURI answers `ok`
- **THEN** the pause is cleared and a sync runs

#### Scenario: Captcha asks for a new login

- **GIVEN** the GURI login answers captcha
- **WHEN** the student opens the app
- **THEN** the banner tells the student to log into GURI in the browser and offers `Entrar de novo`, and no resume route exists

### Requirement: Submission Re-login Keeps The File

The system SHALL answer submission routes with 401 `session_expired` when the Moodle session is gone, and the submission dialog SHALL ask for the password inside the dialog and retry the failed action with the same chosen file.

#### Scenario: Expired session during send

- **GIVEN** the student chose a file and the Moodle session expired
- **WHEN** the student clicks send
- **THEN** the dialog shows the re-login panel, and after a successful re-login the upload runs again with the same file without closing the dialog

### Requirement: Sign Out Keeps Data

The system SHALL provide `POST /api/session/logout`, which logs out of Moodle and GURI remotely, deletes the saved sessions and keeps all student data.

#### Scenario: Sign out and back in

- **GIVEN** a student with synced data
- **WHEN** the student clicks `Sair` and logs in again with the same matrícula
- **THEN** the same courses and notes are shown
