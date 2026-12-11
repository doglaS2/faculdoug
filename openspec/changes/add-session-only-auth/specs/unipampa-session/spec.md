## ADDED Requirements

### Requirement: Password Never Persisted

The system SHALL use the Unipampa password only inside the `POST /api/session` request, in memory, and SHALL NOT write it to any file, database, log, environment variable or response.

#### Scenario: No password bytes on disk after use

- **GIVEN** the app in `file` mode logged in, synced, signed out and logged in again
- **WHEN** every file under the data directory is scanned, including WAL files
- **THEN** the test password is not found in UTF-8, Latin-1 or base64

#### Scenario: Legacy stored password removed

- **GIVEN** a data directory that still holds `credentials/unipampa.enc`
- **WHEN** the new version starts
- **THEN** the file is overwritten and deleted and the log records `legacy_password_removed`

### Requirement: Login Opens Both Sessions

The system SHALL log into Moodle and GURI in parallel on `POST /api/session`, SHALL treat a Moodle `invalid_credentials` as a rejected login, SHALL accept the login when at least one source succeeds otherwise, and SHALL report the outcome per source.

#### Scenario: Both sources succeed

- **WHEN** valid credentials are posted and both systems answer
- **THEN** the response is 200 with `sources.moodle = 'ok'` and `sources.guri = 'ok'` and both cookie jars are saved

#### Scenario: GURI unavailable

- **GIVEN** the GURI login endpoint answers 503
- **WHEN** valid credentials are posted
- **THEN** the response is 200 with `sources.guri = 'unavailable'`, the GURI source is paused with `session_expired` and the login panel shows `Entrei no Moodle, mas o GURI não respondeu.` with a `Continuar` button

#### Scenario: Moodle rejects the password

- **WHEN** Moodle answers `invalid_credentials`
- **THEN** the response is 401 `invalid_credentials` and no session is saved

#### Scenario: Both systems down

- **WHEN** neither system can be reached
- **THEN** the response is 502 `unipampa_unreachable`

### Requirement: Sessions Survive Restart

The system SHALL persist each source's cookie jar after login and after every sync run that was not aborted, and SHALL restore them on startup without the password.

#### Scenario: Restart keeps sync working

- **GIVEN** a logged-in student with saved sessions
- **WHEN** the server restarts and the scheduled sync runs
- **THEN** Moodle and GURI sync succeed and no login request reaches either system

### Requirement: No Background Login

The system SHALL NOT log into Moodle or GURI outside `POST /api/session`; a session that the server no longer accepts SHALL pause that source with `session_expired`, create a notification and show a re-login banner, while transport failures SHALL NOT pause the source.

#### Scenario: Expired session pauses the source

- **GIVEN** the Moodle session no longer exists on the server
- **WHEN** the sync runs
- **THEN** the Moodle source pauses with `session_expired`, the login counters do not change, a notification `Sessão do Moodle expirou` is created and the banner `expired-moodle` offers `Entrar de novo`

#### Scenario: Transport failure does not pause

- **GIVEN** a valid Moodle session
- **WHEN** a sync call receives an HTML 502 page
- **THEN** the run ends with `network` and the source is not paused

#### Scenario: Re-login clears the pause

- **GIVEN** the Moodle source is paused with `session_expired`
- **WHEN** the student logs in again and Moodle answers `ok`
- **THEN** the pause is cleared and a sync runs

#### Scenario: Captcha asks for a new login

- **GIVEN** the GURI login answers captcha while Moodle accepts
- **WHEN** the student enters the app
- **THEN** the banner `captcha-guri` tells the student to log into GURI in the browser and offers `Entrar de novo`, and `POST /api/sync/resume` answers 404

### Requirement: Submission Re-login Keeps The File

The system SHALL answer submission routes with 401 `session_expired` when the Moodle session is gone, and the submission dialog SHALL ask for the password inside the dialog and run the failed action again with the same chosen file.

#### Scenario: Expired session during send

- **GIVEN** the student chose a file and the Moodle session expired on the server
- **WHEN** the student clicks send
- **THEN** the dialog shows `[data-submission-reauth]`, and after a successful re-login the upload runs with the same file and the result lists it

### Requirement: Sign Out Keeps Data

The system SHALL provide `POST /api/session/logout`, which logs out of Moodle and GURI remotely, deletes the saved sessions and keeps all student data.

#### Scenario: Sign out and back in

- **GIVEN** a student with synced data
- **WHEN** the student clicks `Sair` and logs in again with the same matrícula
- **THEN** the same courses are shown without waiting for a new sync
