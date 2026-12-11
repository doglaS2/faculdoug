## ADDED Requirements

### Requirement: Master Key Outside Data

The system SHALL refuse to start without `FACULDOUG_MASTER_KEY_FILE` holding 64 hex characters and SHALL derive every vault key from it with HKDF-SHA256.

#### Scenario: Missing key

- **WHEN** the server starts without `FACULDOUG_MASTER_KEY_FILE`
- **THEN** startup fails with `FACULDOUG_MASTER_KEY_FILE ausente`

### Requirement: Legacy Installation Migrated

The system SHALL move an existing single-user database into a new account for its stored matrícula, require terms acceptance and a new login, and securely delete the legacy credentials directory.

#### Scenario: First start after upgrade

- **GIVEN** a data directory with `faculdoug.db` and `credentials/`
- **WHEN** the server starts with an empty registry
- **THEN** the database is under `users/<id>/`, `credentials/` is gone, both sources are paused with `session_expired` and the log records `legacy_migrated`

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
