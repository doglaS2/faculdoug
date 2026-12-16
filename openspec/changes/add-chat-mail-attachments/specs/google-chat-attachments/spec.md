## ADDED Requirements

### Requirement: Send One Chat Attachment

The system SHALL let the student send one attachment per Google Chat message, picked from a file or recorded in the app, with or without text, up to 209715200 bytes, rejecting the file types Google Chat blocks before calling Google.

#### Scenario: Attachment without text

- **GIVEN** an open Chat conversation
- **WHEN** the student attaches `nota.txt`, leaves the text empty and sends
- **THEN** the file is uploaded to Google, the message is created with the attachment and no text, and the conversation shows it with its name and a "Baixar" action in the attachment's three-dot menu

#### Scenario: Blocked file type

- **WHEN** the upload route receives a file named `virus.exe`
- **THEN** it answers 422 `blocked_file_type` without calling Google

#### Scenario: File above the limit

- **WHEN** the upload route receives `content-length: 209715201`
- **THEN** it answers 413 `file_too_large` before reading the body

#### Scenario: Google rejects the attachment

- **GIVEN** Google answers 400 to the upload or to the message creation
- **WHEN** the student sends an attachment
- **THEN** the route answers 422 `attachment_rejected` and the pending bubble shows "O Google recusou este arquivo." with a "Descartar" button

#### Scenario: Text-only message still works

- **WHEN** the client posts the previous body `{ text, clientId }`
- **THEN** the message is created as before

### Requirement: Chat Attachments Stream Without Storage

The system SHALL relay Chat attachment bytes between the browser and Google in blocks of 8388608 bytes, SHALL NOT hold a whole Chat file in memory, and SHALL NOT write attachment bytes or file names to disk, database or logs.

#### Scenario: Upload in blocks

- **WHEN** a file of 20971525 bytes is uploaded
- **THEN** Google receives it in 3 resumable chunks and the stored bytes are identical to the original

#### Scenario: Declared length mismatch

- **WHEN** the request body is shorter or longer than its `content-length`
- **THEN** the upload stops and the route answers 400 `invalid_body`

#### Scenario: Nothing written to disk

- **WHEN** a file is uploaded and then downloaded
- **THEN** no new file exists anywhere under the data directory, including `users/<id>/`, and no log line contains the file name

#### Scenario: Access log hides identifiers

- **WHEN** an attachment of message `abc` in space `grupo-es` is downloaded
- **THEN** the access log path is `/api/chat/spaces/:id/messages/:msg/attachments/0`

### Requirement: View Chat Attachments

The system SHALL show each attachment of a Chat message: images load inline automatically, audio, video and PDF open inline on request, every uploaded attachment can be downloaded, Google Drive attachments show an "Abrir no Drive" link, and unknown attachments show "Anexo indisponível no app". Images, audio and video appear without a frame and without the file name on screen (the name stays in the alt text, the accessible label and the tooltip); other attachments show their name. Downloading is a "Baixar" item in a three-dot menu on each attachment, reachable by keyboard and screen reader.

#### Scenario: Received attachments in a group message

- **GIVEN** a received message with a PDF, a PNG and a Drive spreadsheet
- **WHEN** the student opens the conversation
- **THEN** the PDF shows its name, "Ver" and a three-dot menu with "Baixar", the PNG appears as an image, and the spreadsheet shows "Abrir no Drive" linking to `https://drive.google.com/file/d/<id>/view`

#### Scenario: Download response is never rendered by the server type

- **WHEN** the browser downloads an uploaded attachment
- **THEN** the response has `application/octet-stream`, `content-disposition: attachment`, `x-content-type-options: nosniff`, `cache-control: no-store` and the exact bytes

#### Scenario: Drive attachment cannot be downloaded through the app

- **WHEN** the download route is asked for a Drive attachment
- **THEN** it answers 404

### Requirement: Chat Attachments Belong To One Student

The system SHALL serve every Chat attachment route only to the student of the session cookie, using only that student's database and Google token, SHALL answer 401 without a session, and SHALL accept an upload reference only from the student who uploaded it during the current server run.

#### Scenario: No session

- **WHEN** the upload, send-with-attachment or download route is called without a session cookie
- **THEN** it answers 401 `not_authenticated` and Google is not called

#### Scenario: Another student's message

- **GIVEN** student A sent a message with an attachment that is not in student B's database
- **WHEN** student B asks for that attachment
- **THEN** the route answers 404 and Google is not called

#### Scenario: Another student's upload reference

- **GIVEN** student A uploaded a file and received its reference
- **WHEN** student B sends a message with that reference
- **THEN** the route answers 409 `attachment_expired` and no message is created

#### Scenario: Reference from before a restart

- **GIVEN** a reference was issued before the server restarted
- **WHEN** the student sends a message with it
- **THEN** the route answers 409 `attachment_expired` and the app uploads the file again on the next try

### Requirement: Attachment Transfers Share Server Capacity

The system SHALL run at most 4 Chat attachment transfers and at most 1 Gmail attachment send or download at the same time across all students, queueing the others in arrival order, SHALL allow at most 1 Chat attachment transfer per student at a time (counting one waiting in the queue), SHALL end an upload request body that delivers no byte for 60000 ms while the server waits for it, and SHALL NOT use the synchronization slots for attachment transfers.

#### Scenario: Fifth Chat transfer waits

- **GIVEN** 4 Chat transfers are in progress
- **WHEN** a student starts an upload
- **THEN** Google is not called until one of the 4 finishes, and then the upload completes

#### Scenario: Cancelled download frees its slot

- **WHEN** the browser cancels a Chat attachment download
- **THEN** its slot is released

#### Scenario: Stalled download frees its slot

- **WHEN** a download response is not fully read within 3600000 ms
- **THEN** the stream fails and its slot is released

#### Scenario: Second Chat transfer of the same student is refused

- **GIVEN** a student has a Chat upload in progress
- **WHEN** the same student starts another Chat upload or download
- **THEN** it answers 429 `chat_transfer_busy` without taking a slot, while another student's upload still completes

#### Scenario: Stalled upload frees its slot

- **WHEN** the body of a Chat upload or of an e-mail send with attachments delivers no byte for 60000 ms while the server waits for it
- **THEN** the request answers 400 `invalid_body` and its slot is released

#### Scenario: Interrupted upload body

- **WHEN** the body of a Chat upload or of an e-mail send with attachments fails while it is read
- **THEN** the request answers 400 `invalid_body`, never 500, and its slot is released

#### Scenario: Second Gmail attachment operation waits

- **GIVEN** the Gmail attachment slot is taken
- **WHEN** a student sends an e-mail with attachments or downloads an e-mail attachment
- **THEN** Gmail is not called until the slot is released, and the download keeps the slot until its body has been read

### Requirement: Chat Attachment Preview Text

The system SHALL describe a Chat message that has attachments and no text as `Anexo: <first name>`, adding ` e mais <n>` when there are more, in the conversation list and in notifications.

#### Scenario: Group preview with three attachments

- **GIVEN** the last message of a group has no text and three attachments, the first named `rascunho.pdf`
- **WHEN** the conversation list is loaded
- **THEN** the preview text is `Anexo: rascunho.pdf e mais 2`

### Requirement: Record Audio In The App

The system SHALL let the student record audio in the Chat and e-mail composers when the browser supports it, up to 300 seconds, and SHALL attach the recording as a regular file in the format the browser records.

#### Scenario: Recording becomes an attachment

- **GIVEN** a browser with microphone permission
- **WHEN** the student taps "Gravar áudio", speaks and taps "Parar"
- **THEN** a file named `audio-AAAA-MM-DD-HHhMMmSS.<ext>` appears as the pending attachment

#### Scenario: Microphone denied

- **WHEN** the browser denies the microphone
- **THEN** the app shows "Permita o microfone no navegador para gravar áudio." and nothing is recorded

#### Scenario: Recording limit

- **WHEN** a recording reaches 300 seconds
- **THEN** it stops by itself and becomes the pending attachment
