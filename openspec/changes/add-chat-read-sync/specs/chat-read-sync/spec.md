## ADDED Requirements

### Requirement: Read State Google Feature

The Google connection SHALL offer a feature `leitura` ("Leitura sincronizada no Chat") whose only scope is `https://www.googleapis.com/auth/chat.users.readstate`, requested on connect together with the other implemented features. The feature SHALL count as granted only when the token has that scope. A connection without it SHALL keep every other feature working as before, and Settings SHALL list it in the existing "Há funcionalidades novas. Reconecte para liberar: …" notice.

#### Scenario: Connection made before this change

- **GIVEN** a student whose Google token lacks `chat.users.readstate`
- **WHEN** the student opens Settings
- **THEN** the notice reads "Há funcionalidades novas. Reconecte para liberar: Leitura sincronizada no Chat."
- **AND** the Chat syncs, counts unseen messages and marks conversations as seen locally as before

#### Scenario: New connection

- **WHEN** a student connects Google and grants every requested scope
- **THEN** `leitura` is among the granted features

### Requirement: Mark Read In Google On Open

When a conversation is marked as seen through `POST /api/chat/spaces/:id/seen`, the server SHALL store the local seen time first. Then, if `leitura` is granted and the "Marcar como lida no Google ao abrir a conversa" switch is on, it SHALL send one `updateSpaceReadState` for `users/me/spaces/{id}/spaceReadState` with `updateMask=lastReadTime` and `lastReadTime` one second after the newest stored message of that conversation. It SHALL NOT send it when the conversation has no stored message or when that time is not later than the last read time already known to be in Google. The 204 response SHALL NOT wait for Google. At most one update per conversation SHALL be in flight at a time. A Google failure SHALL NOT change the response nor the local seen time, and the app SHALL NOT schedule a retry.

#### Scenario: Opening a conversation with a new message

- **GIVEN** a student with `leitura` granted, the switch on, and a new message from a colleague in a direct message
- **WHEN** the student opens that conversation
- **THEN** the unseen badge disappears
- **AND** exactly one read state update for that conversation reaches Google

#### Scenario: Opening again without new messages

- **GIVEN** a conversation whose read state was already sent to Google
- **WHEN** the student opens it again and no new message arrived
- **THEN** no read state update reaches Google

#### Scenario: Switch off

- **GIVEN** a student with `leitura` granted and the switch off
- **WHEN** the student opens a conversation with a new message
- **THEN** the unseen badge disappears and no read state update reaches Google

#### Scenario: Feature not granted

- **GIVEN** a student without `leitura`
- **WHEN** the student opens a conversation with a new message
- **THEN** the unseen badge disappears and no read state update reaches Google

#### Scenario: Google fails

- **GIVEN** the read state endpoint answers with an error
- **WHEN** the student opens a conversation with a new message
- **THEN** the seen request answers 204 and the unseen badge disappears

### Requirement: Read State From Google During Sync

When `leitura` is granted, the Chat sync SHALL read `getSpaceReadState` once for each conversation in which that run fetched at least one new message from another person, except on the conversation's first fetch, and for no other conversation. A read time later than the local seen time SHALL become the local seen time, but never lower than the conversation's first sync time. Messages created at or before the Google read time SHALL NOT count as unseen and SHALL NOT create the in-app Chat notification nor the direct message push. A read state failure other than an authorization failure SHALL NOT fail the sync, and the conversation SHALL then be handled as it is without this feature.

#### Scenario: Message already read in the official Google Chat

- **GIVEN** a student with `leitura` granted and a new colleague message in a direct message, already read in the official Google Chat
- **WHEN** the Chat syncs
- **THEN** the conversation shows no unseen badge
- **AND** no "Colega Fictício no Chat" notification and no direct message push event are created

#### Scenario: Read only part of the new messages

- **GIVEN** two new colleague messages, of which only the first was read in Google
- **WHEN** the Chat syncs
- **THEN** the notification and the push event count one message

#### Scenario: Conversation without activity

- **GIVEN** a conversation whose last activity did not change since the previous sync
- **WHEN** the Chat syncs
- **THEN** no read state request for it reaches Google

#### Scenario: Read state fails

- **GIVEN** the read state endpoint answers with an error
- **WHEN** the Chat syncs with a new colleague message
- **THEN** the sync finishes successfully and the message counts as unseen and is notified as before

### Requirement: Mark Read Switch In Settings

When `leitura` is granted, the Google Account section of Settings SHALL show the switch "Marcar como lida no Google ao abrir a conversa" with the text "A outra pessoa pode ver no Google Chat que você visualizou a conversa.". The switch SHALL be on by default, SHALL be saved per student through `PUT /api/google/chat-mark-read` with body `{ "enabled": boolean }`, and SHALL be reported as `chatMarkRead` by `GET /api/google/status`. An invalid body SHALL get 400. Without `leitura` the switch SHALL NOT be shown. Turning it off SHALL stop only the writes to Google; the sync SHALL keep reading the Google read state.

#### Scenario: Default

- **GIVEN** a student who has just connected Google with `leitura` granted
- **WHEN** the student opens Settings
- **THEN** the switch is on

#### Scenario: Turning it off

- **WHEN** the student turns the switch off and reloads Settings
- **THEN** the switch is off and `GET /api/google/status` reports `chatMarkRead: false`

#### Scenario: Feature missing

- **GIVEN** a student without `leitura`
- **WHEN** the student opens Settings
- **THEN** the switch is not shown
