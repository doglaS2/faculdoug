## ADDED Requirements

### Requirement: Single Web OAuth Client

The system SHALL use one Google OAuth Web client per server, uploaded by an administrator, accepted only when its redirect URIs contain `<public origin>/api/google/callback`.

#### Scenario: Wrong client type rejected

- **WHEN** an admin uploads a client JSON with the `installed` key
- **THEN** the response is 400 `invalid_client_json`

#### Scenario: Removing the client keeps student tokens

- **GIVEN** a student connected Google
- **WHEN** the admin removes the client
- **THEN** the student's token stays stored and Google sync stops until a client exists again

### Requirement: One-Click Student Connection

The system SHALL let a student connect Google with one button that redirects to Google in the same tab and returns to `/api/google/callback`, binding the token only to the student whose session started the flow.

#### Scenario: Successful connection

- **WHEN** the student clicks `Conectar Google` and authorizes
- **THEN** the browser returns to `/app/configuracoes?google=conectado` and the student's Google sync runs

#### Scenario: State from another student

- **GIVEN** a `state` created by student 1
- **WHEN** the callback arrives with student 2's cookie
- **THEN** no token is stored and the browser goes to `/app/configuracoes?google=erro`

#### Scenario: Student cancels at Google

- **WHEN** Google returns `error=access_denied`
- **THEN** the browser goes to `/app/configuracoes?google=cancelado` and no token is stored

#### Scenario: No client configured

- **WHEN** a student opens Settings and no client exists
- **THEN** the Google section says the administrator has not configured Google yet
