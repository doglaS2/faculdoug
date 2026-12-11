## ADDED Requirements

### Requirement: Master Key Outside Data

The system SHALL refuse to start without `FACULDOUG_MASTER_KEY_FILE` holding 64 hex characters and SHALL derive every vault key from it with HKDF-SHA256.

#### Scenario: Missing key

- **WHEN** the server starts without `FACULDOUG_MASTER_KEY_FILE`
- **THEN** startup fails with `FACULDOUG_MASTER_KEY_FILE ausente`

#### Scenario: Invalid key

- **WHEN** the key file does not hold 64 hexadecimal characters
- **THEN** startup fails with `chave mestra inválida`

### Requirement: Legacy Installation Migrated

The system SHALL move an existing single-user database into a new account for its stored matrícula, require terms acceptance and a new login, and securely delete the legacy credentials directory.

#### Scenario: First start after upgrade

- **GIVEN** a data directory with `faculdoug.db` and `credentials/`
- **WHEN** the server starts with an empty registry
- **THEN** the database is under `users/<id>/`, the account has no accepted terms, `credentials/` is gone, both sources are paused with `session_expired` and the log records `legacy_migrated`

#### Scenario: Interrupted migration resumes

- **GIVEN** `legacy-migration.json` exists and only `faculdoug.db` was moved
- **WHEN** the server starts
- **THEN** the remaining files are moved, the account exists once and `legacy-migration.json` is gone

### Requirement: No Student Data Backup

The system SHALL NOT copy student data to backups, and the backup units SHALL be removed.

#### Scenario: Status without backup row

- **WHEN** the admin opens the server status
- **THEN** no backup row is shown

### Requirement: Server Only Installation

The system SHALL run only as a server and SHALL NOT ship OS keyring storage or desktop autostart services.

#### Scenario: No keyring dependency

- **WHEN** the dependency tree is inspected
- **THEN** `@napi-rs/keyring` is not a dependency of any package

### Requirement: Graceful Shutdown

The system SHALL close all student contexts on SIGTERM and SIGINT before exiting.

#### Scenario: systemd stop

- **WHEN** the service receives SIGTERM
- **THEN** schedulers stop, databases close and the process exits with code 0 within 30 seconds

### Requirement: Shared Sync Concurrency

The system SHALL run at most two Unipampa syncs and two Google syncs at the same time across all students, in arrival order.

#### Scenario: Third sync waits

- **GIVEN** two Unipampa syncs running
- **WHEN** a third student's sync starts
- **THEN** it waits until one of the two finishes
