## ADDED Requirements

### Requirement: Send E-mail With Attachments

The system SHALL let the student attach up to 20 files, picked or recorded, to a new e-mail or a reply, totalling at most 26214400 bytes, SHALL reject the file types Gmail blocks before calling Google, and SHALL allow an empty body when at least one file is attached.

#### Scenario: New e-mail with two files

- **WHEN** the student writes an e-mail, attaches `nota.txt` and `pixel.png` and sends
- **THEN** Gmail receives one `multipart/mixed` message with the text part and both files

#### Scenario: Reply with attachment stays in the thread

- **WHEN** the student replies to a message with one file attached
- **THEN** the message is sent with the original `threadId`, `In-Reply-To` and `References`

#### Scenario: Attachments above the limit

- **WHEN** the attachments sum 26214401 bytes
- **THEN** the composer shows "Os anexos passam de 25 MB, o limite do Gmail." and the server answers 413 `attachments_too_large` if called

#### Scenario: Blocked file type

- **WHEN** the student attaches `programa.exe`
- **THEN** the composer shows "O Gmail não aceita arquivos .exe." and the server answers 422 `blocked_file_type` if called

#### Scenario: Gmail rejects the message

- **GIVEN** Gmail answers 400 to the send
- **WHEN** the student sends an e-mail with attachments
- **THEN** the server answers 422 `attachment_rejected`, the composer shows "O Gmail recusou um dos anexos. Remova-o e tente de novo." and the same draft can be sent again

#### Scenario: Plain e-mail unchanged

- **WHEN** an e-mail without attachments is sent
- **THEN** the raw message is byte-identical to the previous plain-text format and goes through the JSON endpoint

### Requirement: View E-mail Attachments

The system SHALL let the student open image, audio, video and PDF attachments of a received e-mail inside the app, SHALL keep a download button for every attachment, and SHALL download attachments up to 26214400 bytes.

#### Scenario: PDF opens in the app

- **WHEN** the student taps "Ver" on a PDF attachment
- **THEN** the PDF is shown inside the reader and "Baixar" still saves it

#### Scenario: Attachment above the download ceiling

- **WHEN** an attachment is larger than 26214400 bytes
- **THEN** the download route answers 502 `google_unreachable`, nothing is stored, and the reader shows "Não consegui baixar o anexo. Tente de novo ou abra no Gmail."

### Requirement: E-mail Attachments Belong To One Student

The system SHALL serve the e-mail send with attachments and the attachment download only to the student of the session cookie, using only that student's database and Google token, and SHALL answer 401 without a session.

#### Scenario: No session

- **WHEN** the multipart send or the attachment download is called without a session cookie
- **THEN** it answers 401 `not_authenticated` and Gmail is not called

#### Scenario: Message missing from the student's database

- **GIVEN** a message exists in student A's database and not in student B's
- **WHEN** student B asks for one of its attachments
- **THEN** the route answers 404 and Gmail is not called, while student A gets the bytes

#### Scenario: Each student sends with their own account

- **WHEN** students A and B each send an e-mail with an attachment
- **THEN** Gmail receives each message with the token of the student who sent it

### Requirement: Inline E-mail Images

The system SHALL render images referenced as `cid:` in an e-mail HTML body by replacing each reference with a data URL of the matching inline part, and SHALL hide those inline parts from the attachment list.

#### Scenario: Inline logo appears

- **GIVEN** an HTML e-mail with `<img src="cid:logo">` and an inline PNG part with `Content-ID: <logo>`
- **WHEN** the student opens it
- **THEN** the image is shown in the body and the PNG is not listed as an attachment
