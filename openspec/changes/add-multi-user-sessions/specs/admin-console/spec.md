## ADDED Requirements

### Requirement: Admin Account Created By CLI

The system SHALL create administrator accounts only through the server CLI, with a scrypt password hash and a TOTP secret confirmed by a valid code before saving.

#### Scenario: Create admin

- **WHEN** the operator runs `admin create <username>`, types the password twice and a valid TOTP code
- **THEN** the admin row exists with a scrypt hash and a sealed TOTP secret

### Requirement: Admin Login With TOTP

The system SHALL log administrators in only with username, password and a TOTP code not used before, issuing an 8-hour cookie `faculdoug_admin`, and SHALL apply the login rate limit.

#### Scenario: Reused code rejected

- **GIVEN** an admin logged in with a code
- **WHEN** the same code is used again
- **THEN** the response is 401 `invalid_admin_credentials`

### Requirement: Admin Sees No Student Data

The system SHALL let administrators list students only as `id`, `matricula`, `createdAt` and `lastSeenAt`, delete a student, view server status and alerts and manage the Google client, and SHALL NOT expose any student database content to them.

#### Scenario: Student list fields

- **WHEN** an admin calls `GET /api/admin/students`
- **THEN** each item has exactly `id`, `matricula`, `createdAt` and `lastSeenAt`

#### Scenario: Admin cookie rejected on student routes

- **WHEN** a student route is called with only the admin cookie
- **THEN** the response is 401

#### Scenario: Student cookie rejected on admin routes

- **WHEN** an admin route is called with only a student cookie
- **THEN** the response is 401

### Requirement: Server Status Only For Admin

The system SHALL show server status and server alerts only in the admin area and SHALL NOT write server alerts into student databases.

#### Scenario: Failed deploy alert

- **GIVEN** the deploy state reports a failed commit
- **WHEN** the server watch runs
- **THEN** a row appears in `server_alerts` and no student notification is created
