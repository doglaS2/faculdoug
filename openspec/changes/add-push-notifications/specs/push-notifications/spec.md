## ADDED Requirements

### Requirement: VAPID Key From The Server Host

The server SHALL enable Web Push only when `FACULDOUG_VAPID_KEY_FILE` points to a readable PEM EC private key on the P-256 curve and `FACULDOUG_PUBLIC_ORIGIN` is set. It SHALL derive the application server public key from that private key, use `FACULDOUG_PUBLIC_ORIGIN` as the VAPID subject, and never write the key to the repository, a log or an API response. Without the variable, push SHALL be disabled and every other feature SHALL keep working.

#### Scenario: Push disabled without a key

- **GIVEN** the server starts without `FACULDOUG_VAPID_KEY_FILE`
- **WHEN** a student calls `GET /api/push/config`
- **THEN** the response is `{ enabled: false, publicKey: null }`
- **AND** `POST /api/push/subscriptions` answers `503 push_disabled`

#### Scenario: Invalid key stops the start

- **GIVEN** `FACULDOUG_VAPID_KEY_FILE` points to a file that is not a P-256 EC private key
- **WHEN** the server starts
- **THEN** it exits with a fixed message that contains neither the path nor the file content

#### Scenario: Key without public origin

- **GIVEN** `FACULDOUG_VAPID_KEY_FILE` is set and `FACULDOUG_PUBLIC_ORIGIN` is not
- **WHEN** the server starts
- **THEN** it exits with the message `FACULDOUG_VAPID_KEY_FILE exige FACULDOUG_PUBLIC_ORIGIN`

### Requirement: Web Push Message Encryption

The system SHALL encrypt every push message with the `aes128gcm` content coding of RFC 8291 and authorize it with a VAPID ES256 token per RFC 8292, whose `aud` is the endpoint origin and whose `exp` is at most 12 hours ahead, using only WebCrypto and no new package. Each request SHALL carry `TTL`, `Urgency` and a `Topic` of at most 32 base64url characters derived from the message tag, and the plaintext SHALL be at most 3000 bytes.

#### Scenario: RFC test vector

- **GIVEN** the keys, salt and plaintext of RFC 8291 section 5
- **WHEN** the payload is encrypted
- **THEN** the output equals the RFC's encrypted body byte for byte

#### Scenario: VAPID token verifies

- **WHEN** a request is built for an endpoint on `https://fcm.googleapis.com`
- **THEN** the `Authorization` header is `vapid t=<jwt>, k=<public key>` with `aud` `https://fcm.googleapis.com` and `sub` equal to the public origin
- **AND** the token signature verifies with the public key

### Requirement: Closed List Of Push Endpoints

The server SHALL accept and send to a push endpoint only when it is an `https:` URL on port 443, of at most 1024 characters, without credentials or fragment, whose host is `fcm.googleapis.com`, `updates.push.services.mozilla.com`, or ends with `.push.apple.com` or `.notify.windows.com`. The only exception SHALL be the origin in `FACULDOUG_PUSH_TEST_ORIGIN`, which the server SHALL accept only in the form `http://127.0.0.1:<port>`. Sending SHALL use the direct network, never the Moodle proxy, and SHALL NOT follow redirects.

#### Scenario: Unknown host refused

- **WHEN** a student subscribes with the endpoint `https://fcm.googleapis.com.exemplo.org/x`
- **THEN** the response is `400 invalid_endpoint` and nothing is stored

#### Scenario: Test origin only on loopback

- **GIVEN** `FACULDOUG_PUSH_TEST_ORIGIN=http://exemplo.org:4400`
- **WHEN** the server starts
- **THEN** it exits with a configuration error

### Requirement: Push Subscriptions Per Student And Device

The registry SHALL store one row per push endpoint, identified by the SHA-256 hex of the endpoint and linked to one student with cascade delete. Subscribing an endpoint that belongs to another student SHALL move it to the caller. A student SHALL have at most 10 subscriptions, the oldest being removed first. Student routes SHALL only list, create and remove the caller's own subscriptions. `POST /api/session/logout-all` SHALL remove all of the student's subscriptions, and deleting the account SHALL remove them through the cascade.

#### Scenario: Shared device changes owner

- **GIVEN** student A has a subscription for an endpoint
- **WHEN** student B subscribes the same endpoint
- **THEN** the subscription belongs only to B and A's pushes no longer reach it

#### Scenario: Another student's device is not reachable

- **GIVEN** student B has a subscription with id `X`
- **WHEN** student A calls `DELETE /api/push/subscriptions/X`
- **THEN** the response is `404` and B's subscription remains

#### Scenario: Sign out of all devices

- **GIVEN** a student with three subscriptions
- **WHEN** the student calls `POST /api/session/logout-all`
- **THEN** none of the student's subscriptions remains

#### Scenario: Eleventh device

- **GIVEN** a student with 10 subscriptions
- **WHEN** the student subscribes a new endpoint
- **THEN** the oldest subscription is removed and the new one is stored

### Requirement: Expired Subscription Cleanup

When a push service answers `404` or `410`, the server SHALL delete that subscription. Any other failure SHALL keep the subscription, SHALL NOT be retried, and SHALL be logged with only the status and the message kind. A `2xx` answer SHALL update the subscription's last success time. No log SHALL contain the endpoint, the keys, the message text or the student's identity.

#### Scenario: Gone subscription removed

- **GIVEN** the push service answers `410` for a device
- **WHEN** a message is sent to the student
- **THEN** the device is removed from `GET /api/push/settings`

#### Scenario: Temporary failure kept

- **GIVEN** the push service answers `503`
- **WHEN** a message is sent
- **THEN** the subscription remains and the log has `push_send_failed` with status `503` and no endpoint

### Requirement: Push Event Detection Without Duplicates

The sync SHALL record push events in the student's database in the same transaction that detects the change (for Google Chat, right after the transaction that stores the new messages), each with a unique dedupe key, only after a baseline exists: a new Moodle `assign` or `quiz` activity in a course whose contents were already synced; a Moodle grade that differs from a previously read status and is not empty; a GURI record grade that is new or changed when the academic record had already been read before, even if it was empty; and new messages in a Google Chat `DIRECT_MESSAGE` space that is not on its first fetch, excluding the student's own messages. Events SHALL NOT contain a grade value or a message text, neither in their data nor in their dedupe key. No event SHALL be recorded while the student is outside the active set (no subscribed device or every type off), and pending events SHALL be deleted when the student leaves it.

#### Scenario: First sync creates no event

- **GIVEN** a course whose contents were never synced
- **WHEN** the Moodle sync reads its activities
- **THEN** no push event is recorded

#### Scenario: Same grade read again

- **GIVEN** a Moodle assignment whose stored grade is "8,5"
- **WHEN** the sync reads it again with grade "8,5"
- **THEN** no new grade event is recorded

#### Scenario: GURI grade appears

- **GIVEN** a stored academic record where a component of the current term has no grade
- **WHEN** the GURI sync reads the same component with a grade
- **THEN** one grade event with source `guri` and without the value is recorded

#### Scenario: First grade of a first-term student

- **GIVEN** an academic record already read once and empty
- **WHEN** the GURI sync reads the first component with a grade
- **THEN** one grade event is recorded

#### Scenario: Group messages are ignored

- **WHEN** new messages arrive in a `GROUP_CHAT` or `SPACE`
- **THEN** no `chat_dm` event is recorded

#### Scenario: Enabling push does not replay the past

- **GIVEN** a grade changed while the student had no subscribed device
- **WHEN** the student enables push and the dispatcher runs
- **THEN** no grade message is sent for that change

### Requirement: Deadline Reminders

The system SHALL remind the student of a Moodle `assign` deadline that is in the future and not submitted, once when 24 hours or less remain and once when 2 hours or less remain, only if the Moodle source had a successful sync in the last 24 hours. Only when the student turned quiet hours on, a 24-hour moment that falls inside the quiet window SHALL wait until that morning's summary time and SHALL be absorbed by the morning summary when it is sent; with quiet hours off, the 24-hour reminder SHALL be sent at its moment, also at night. The 24-hour reminder SHALL group every pending deadline of the same local day under one tag per day. A changed due date SHALL create new reminders.

#### Scenario: One deadline tomorrow

- **GIVEN** one unsubmitted assignment due tomorrow at 18:00 and no other deadline tomorrow
- **WHEN** the dispatcher runs today at 18:00
- **THEN** the student receives "Prazo amanhã às 18h" with body "<Cadeira> · <Tarefa>. Ainda não entregue." and the actions "Abrir tarefa" and "Calendário"

#### Scenario: Three deadlines on the same day

- **GIVEN** three unsubmitted assignments due tomorrow at 8:00, 12:00 and 18:00, and push turned on today at 17:59:30
- **WHEN** the first dispatcher run happens today at 18:00
- **THEN** one message "3 prazos amanhã" lists the three courses in time order and ends with "Nenhum entregue."
- **AND** its tag is `prazo-<date>`

#### Scenario: Two hours left

- **GIVEN** an unsubmitted assignment due in 2 hours
- **WHEN** the dispatcher runs
- **THEN** the student receives "Faltam 2 h · <Tarefa>" with `renotify` and urgency `high`

#### Scenario: Submitted in the meantime

- **GIVEN** an assignment whose status became submitted
- **WHEN** its reminder time arrives
- **THEN** no reminder is sent

#### Scenario: Stale Moodle data

- **GIVEN** the last successful Moodle sync finished 30 hours ago
- **WHEN** a deadline reaches 24 hours left
- **THEN** no deadline reminder is sent

#### Scenario: Night reminder without quiet hours

- **GIVEN** quiet hours off and an assignment due tomorrow at 23:00
- **WHEN** the dispatcher runs today at 23:00
- **THEN** the student receives "Prazo amanhã às 23h"

#### Scenario: Night reminder goes into the summary

- **GIVEN** quiet hours on from 22:00 to 07:00 and an assignment due tomorrow at 23:00, so its 24-hour moment is today at 23:00
- **WHEN** the clock passes 23:00
- **THEN** no reminder is sent that night
- **AND** the next morning summary counts the deadline and the 24-hour reminder is not sent separately

### Requirement: New Activity Notice

The system SHALL notify a new Moodle assignment as "Tarefa nova · <Cadeira>" and a new quiz as "Avaliação nova · <Cadeira>", with the activity name and, when a future deadline exists for it, "Entrega em <dd/MM> às <hora>". Several new activities pending together SHALL become one message "N atividades novas" listing the courses with counts and the nearest due date, opening `/app/notificacoes`.

#### Scenario: One new assignment

- **WHEN** one new assignment due on 23/12 at 23:59 is pending
- **THEN** the message is "Tarefa nova · <Cadeira>" with body "<Nome>. Entrega em 23/12 às 23h59." and the action "Abrir tarefa" to `/app/cadeiras/<courseId>`

#### Scenario: Several in one sync

- **WHEN** two assignments of one course and one quiz of another course are pending
- **THEN** one message "3 atividades novas" has the body "<Cadeira A> (2) e <Cadeira B> (1 avaliação)." followed by the nearest due date when there is one

### Requirement: New Grade Notice Without The Value

The system SHALL notify a new grade with the course or component name and never with the grade value, the concept or the pass status. A single Moodle grade SHALL read "Nota nova em <Cadeira>" and "<Atividade> foi corrigida. Toque para ver."; a single GURI grade SHALL read "Nota nova em <Disciplina>" and "Nota lançada no GURI. Toque para ver."; several SHALL read "N notas novas" with the names and, when all come from GURI, ", no GURI".

#### Scenario: Value never shown

- **GIVEN** a Moodle assignment graded "8,5"
- **WHEN** the grade message is composed
- **THEN** neither the title nor the body nor any action contains "8,5"

#### Scenario: Three GURI grades

- **WHEN** three GURI grades are pending
- **THEN** the message is "3 notas novas" with body "<A>, <B> e <C>, no GURI. Toque para ver." and the action "Ver notas" to `/app/cadeiras`

### Requirement: Direct Message Notice

The system SHALL notify new Google Chat direct messages with the sender's name as the title and the neutral body "Mensagem nova no Chat." or "<k> mensagens novas no Chat.". It SHALL show a message excerpt of at most 100 characters only for a single message and only when the student turned on "Mostrar trecho da mensagem", which SHALL be off by default. It SHALL NOT notify when the student's app sent a presence signal in the last 150 seconds, when the conversation was seen after the message, or when the event is older than 12 hours. Several conversations SHALL become one message "N mensagens novas" with "De <A> (<k>) e <B> (<k>).".

#### Scenario: Neutral body by default

- **WHEN** one direct message from "Pessoa Fictícia" is pending and the excerpt option is off
- **THEN** the message title is "Pessoa Fictícia", the body is "Mensagem nova no Chat." and the actions are "Abrir conversa" and "Marcar como lida"

#### Scenario: Excerpt turned on

- **GIVEN** the student turned on "Mostrar trecho da mensagem"
- **WHEN** one direct message is pending
- **THEN** the body is the message preview cut to 100 characters

#### Scenario: App open and visible

- **GIVEN** the student's app sent a presence signal 20 seconds ago
- **WHEN** a direct message event is dispatched
- **THEN** no push is sent and the event is marked handled

#### Scenario: Mark as read from the notification

- **WHEN** the student taps "Marcar como lida"
- **THEN** the service worker posts to `/api/chat/spaces/<id>/seen` with `X-Faculdoug: 1` and opens no window

### Requirement: Morning Summary

Once per local day, at the first dispatcher run from 07:00, or right after the quiet hours when they cover 07:00, the system SHALL send one silent, low-urgency message with today's classes and the unsubmitted deadlines of the next 7 days, unless the day has no class and no such deadline. The title SHALL be "Bom dia · N aula(s) hoje" or "Bom dia · nenhuma aula hoje". The body SHALL name only the first class with its time, never rooms, and SHALL count deadlines as "Nenhum prazo nesta semana.", "1 prazo na semana, <quando> às <hora>." or "N prazos na semana, o próximo <quando> às <hora>.". The deadline sentence SHALL be left out when the Moodle source has no successful sync in the last 24 hours. From 12:00 local time, a summary not yet sent that day SHALL be skipped for the day.

#### Scenario: Light day

- **GIVEN** one class at 10:30 and no deadline in the next 7 days
- **WHEN** the dispatcher runs at 07:00
- **THEN** the message is "Bom dia · 1 aula hoje" with body "<Aula> às 10h30. Nenhum prazo nesta semana." and only the action "Ver o dia"

#### Scenario: Busy day

- **GIVEN** three classes starting at 8:00 and four deadlines, the next tomorrow at 18:00
- **WHEN** the dispatcher runs at 07:00
- **THEN** the body is "Primeira: <Aula> às 8h. 4 prazos na semana, o próximo amanhã às 18h." with the actions "Ver o dia" and "Prazos"

#### Scenario: Late summary is skipped

- **GIVEN** the server restarted at 15:00 and no summary was sent today
- **WHEN** the dispatcher runs at 15:01
- **THEN** no morning summary is sent that day

#### Scenario: Nothing to say

- **GIVEN** no class today and no deadline in the next 7 days
- **WHEN** the dispatcher runs at 07:00
- **THEN** no message is sent and none is sent later that day

### Requirement: Connection Problem Notice

The system SHALL notify a stopped connection: at once when Moodle or GURI is paused by a credential error, Google needs reconnection or the library refresh token was refused, and from the third consecutive non-credential failure of a source. A credential pause caused by the student's own "Sair", which clears the saved sessions, SHALL NOT count as a problem. It SHALL send at most one notice per problem per local day and at most three notices for the same ongoing problem, list every current problem in one message with the tag `conexao` and `requireInteraction`, leave out problems already resolved, and never include an e-mail address or a technical error message. A Google-only problem SHALL read "Reconecte sua conta Google" with "O login expirou. E-mail, Chat e Agenda estão parados desde <desde>." and the action "Reconectar" to `/app/configuracoes#google`.

#### Scenario: Google expired

- **GIVEN** Google sync recorded `reconnect_required` at 14:20 today
- **WHEN** the dispatcher runs
- **THEN** the message is "Reconecte sua conta Google" with body "O login expirou. E-mail, Chat e Agenda estão parados desde 14h20."

#### Scenario: Passing failure is quiet

- **GIVEN** the last two Moodle runs failed with `network` and the one before succeeded
- **WHEN** the dispatcher runs
- **THEN** no connection message is sent

#### Scenario: Third failure

- **GIVEN** the last three Moodle runs failed with `network`, the first at 13:05 today
- **WHEN** the dispatcher runs
- **THEN** the message is "Moodle parado" with body "A sincronização falha desde 13h05."

#### Scenario: Two problems

- **GIVEN** Google needs reconnection and Moodle failed three times since 13:05
- **WHEN** the dispatcher runs
- **THEN** one message "2 conexões paradas" has the body "Google: login expirou. Moodle: sincronização falha desde 13h05."

#### Scenario: Signing out is not a problem

- **GIVEN** the student tapped "Sair" on one device, had the library marked `reconnect_required`, and has another device subscribed
- **WHEN** the dispatcher runs
- **THEN** no connection message is sent, neither for Moodle, GURI nor the library

#### Scenario: Three days at most

- **GIVEN** the GURI session expired three days ago and a notice was sent on each of those days
- **WHEN** the dispatcher runs on the fourth day with the same problem
- **THEN** no connection message is sent

#### Scenario: One notice per day

- **GIVEN** a connection notice for Google was sent today
- **WHEN** the dispatcher runs again with the same problem
- **THEN** no new message is sent until the next day

### Requirement: Push Preferences And Quiet Hours

Each student SHALL have preferences valid for all of their devices: one switch per notice type (deadlines, new activities, grades, library loans, direct messages, morning summary, connection), all on by default; the direct message excerpt, off by default; and quiet hours, off by default and proposed as 22:00 to 07:00 when turned on, set in 30-minute steps and allowed to cross midnight. During quiet hours no message SHALL be sent except the student's own test; pending items SHALL be sent grouped at the first run after the window, leaving out what is no longer valid. A type turned off SHALL discard its events without sending.

#### Scenario: Quiet night

- **GIVEN** quiet hours turned on from 22:00 to 07:00 and two grade events recorded at 23:00
- **WHEN** the dispatcher runs at 23:01 and again at 07:00
- **THEN** nothing is sent at 23:01 and one message "2 notas novas" is sent at 07:00

#### Scenario: Type off

- **GIVEN** the student turned off "Notas novas"
- **WHEN** a grade event is dispatched
- **THEN** nothing is sent and the event is marked handled

#### Scenario: Invalid preferences refused

- **WHEN** the student sends quiet hours with `start` equal to `end`
- **THEN** the response is `400 invalid_prefs` and the stored preferences do not change

### Requirement: One Message Per Type Per Run

Each dispatcher run SHALL send at most one message per type, in the order connection, morning summary, library loans, 2-hour deadlines, 24-hour deadlines, new activities, grades and direct messages, except that 2-hour reminders are one per deadline and 24-hour reminders are one per local day. It SHALL record its marks and handled events before sending and SHALL run after each Moodle/GURI sync, after each Google sync and on one server-wide 5-minute clock, only for students in the active set.

#### Scenario: Burst after a sync

- **WHEN** one sync records five new activities
- **THEN** the student receives one message "5 atividades novas"

### Requirement: Notification Push Page

The app SHALL have a page "Avisos no celular" at `/app/push`, while the bell list keeps the name "Notificações", listed in the side menu right below "Configurações" and in the mobile "Mais" menu after "Configurações". It SHALL let the student enable or disable push on the current device, list their devices with removal of the others, switch each type, switch the direct message excerpt, set the quiet hours and send a test to the current device. It SHALL explain, instead of the enable button, when the server has no VAPID key, when the browser does not support push, when permission was denied, and, on iPhone or iPad outside the Home Screen app, that push needs the app added to the Home Screen on iOS 16.4 or later, with the steps. Permission SHALL be requested only from the enable button.

#### Scenario: Enable on a supported browser

- **GIVEN** a browser with service worker, Push API and notifications
- **WHEN** the student taps "Ativar neste aparelho" and grants permission
- **THEN** the device appears in the list as "este aparelho" and the switch "Avisos neste aparelho" is on

#### Scenario: iPhone in Safari

- **GIVEN** an iPhone user agent, not standalone, without `PushManager`
- **WHEN** the page opens
- **THEN** it shows "No iPhone e no iPad, os avisos só chegam pelo app na Tela de Início, com iOS 16.4 ou mais novo." and the three steps, and no enable button

#### Scenario: Permission denied

- **GIVEN** `Notification.permission` is `denied`
- **WHEN** the page opens
- **THEN** it explains how to unblock notifications in the site settings and shows no enable button

#### Scenario: Send test

- **GIVEN** push is on for the current device
- **WHEN** the student taps "Enviar teste"
- **THEN** a message "Teste do FaculDoug" is sent only to that device with `TTL` 60
- **AND** a second tap within 30 seconds answers `429 too_soon`

#### Scenario: Menu position

- **WHEN** the side menu is shown
- **THEN** "Avisos no celular" is the item right below "Configurações"

### Requirement: Device Ownership On The Browser

The web app SHALL remember on the device which student enabled push and with which public key. On each load of `/app`, when the browser holds a subscription, it SHALL unsubscribe it if it belongs to another student; subscribe again with the new key when the key changed and permission is granted; unsubscribe it without subscribing again when the server no longer lists that device; and otherwise send it again to the server. Before "Sair", "Sair de todos os aparelhos" and account deletion, it SHALL remove the current device's subscription on the server and in the browser, without blocking the sign-out on failure.

#### Scenario: Another student signs in on the same browser

- **GIVEN** student A enabled push on a browser and student B signs in there
- **WHEN** B opens `/app`
- **THEN** the browser subscription is removed and A's messages no longer reach that browser

#### Scenario: Device removed elsewhere stays removed

- **GIVEN** the student removed this device from another device's page
- **WHEN** this device opens `/app`
- **THEN** the browser subscription is removed and the device is not subscribed again

#### Scenario: Sign out

- **GIVEN** push is on for the current device
- **WHEN** the student taps "Sair"
- **THEN** the device's subscription is deleted on the server and unsubscribed in the browser before the session ends

### Requirement: Minimal Service Worker

The app SHALL serve `/sw.js` from the site root with `Cache-Control: no-cache`, `Service-Worker-Allowed: /` and the policy `default-src 'none'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'`, and the app page policy SHALL allow `worker-src 'self'` instead of `'none'`, all other directives unchanged. The service worker SHALL have no fetch handler and no cache. It SHALL show a notification for every push, with the app icon and the monochrome badge `/badge-96.png`, and a generic "FaculDoug" notification when the payload is invalid. On tap it SHALL focus an open app window and ask it to navigate, or open a new one, only to same-origin paths starting with `/app` or `/login`, falling back to `/app`. An action that posts SHALL be honored only for `/api/chat/spaces/<id>/seen`.

#### Scenario: Worker allowed by the page policy

- **WHEN** the browser loads `/app`
- **THEN** the `Content-Security-Policy` has `worker-src 'self'`

#### Scenario: Tap opens the destination

- **GIVEN** no app window is open
- **WHEN** the student taps a notification whose `url` is `/app/calendario?dia=2026-12-17`
- **THEN** a window opens at that path

#### Scenario: Foreign URL refused

- **WHEN** a notification carries the URL `https://exemplo.org/`
- **THEN** the tap opens `/app`

#### Scenario: Invalid payload still shows

- **WHEN** a push arrives with a body that is not valid JSON
- **THEN** a notification "FaculDoug" with "Abra o app para ver." is shown

### Requirement: Deep Links For Notice Destinations

The calendar SHALL accept `?dia=AAAA-MM-DD`, showing that month and selecting that day (side panel from 1024 px, day pop-up below), and ignore an invalid value. The settings page SHALL scroll to the Google account section when opened with `#google`.

#### Scenario: Calendar day from a notice

- **WHEN** the student opens `/app/calendario?dia=2026-12-17` on a 1440 px screen
- **THEN** December 2026 is shown and the side panel shows 17 December

#### Scenario: Google section from a notice

- **WHEN** the student opens `/app/configuracoes#google`
- **THEN** the Google account section is scrolled into view

### Requirement: Library Account Without Stored Password

When a student signs in to the app, the server SHALL also sign in to Meu Pergamum with the same registration number and password, without changing whether the app sign-in is accepted, and SHALL keep only the returned refresh token in the student's encrypted vault, never the password or the access token. Every read or write of that token (sign-in, loan sync, renewal, "Sair" and account deletion) SHALL run one at a time per student, and a refresh SHALL save the rotated token before any other call. A refused refresh SHALL delete the stored token and mark the library as needing a new app sign-in only if the stored token is still the one that was refused. "Sair" and account deletion SHALL delete the stored token and clear the library problem state. Meu Pergamum SHALL be called at sign-in only after the app sign-in is accepted, with a 5-second limit.

#### Scenario: Sign-in stores only the refresh token

- **WHEN** a student signs in and Meu Pergamum accepts the credentials
- **THEN** the vault holds the library refresh token and no password or access token

#### Scenario: Pergamum down does not block the app

- **GIVEN** Meu Pergamum answers 503
- **WHEN** a student signs in with valid Unipampa credentials
- **THEN** the app sign-in is accepted and no library token is stored

#### Scenario: Two runs never refresh at the same time

- **WHEN** a loan sync and a renewal start at the same moment for one student
- **THEN** the second waits for the first, and each refresh uses the token saved by the previous one

#### Scenario: Sign-in during a running sync

- **GIVEN** a loan sync holding an old token
- **WHEN** the student signs in again and a new token is stored, and then the sync's refresh is refused
- **THEN** the new token stays and the library is not marked `reconnect_required`

#### Scenario: Refused refresh

- **GIVEN** Meu Pergamum answers 401 to the refresh
- **WHEN** the loan sync runs
- **THEN** the stored token is deleted, the library is marked `reconnect_required` and the connection notice lists "Biblioteca: login expirou."

### Requirement: Library Loan Sync

The server SHALL read the student's active loans from Meu Pergamum only as a step at the end of the existing Moodle/GURI sync, with no scheduler or timer of its own, when the last read is missing, older than 6 hours, or from before 06:30 today after 06:30, and SHALL replace the stored snapshot with title, library, due date, renewals, renewal limit and reserved flag. A loan SHALL be renewable when it is not reserved, not overdue and has fewer renewals than the limit.

#### Scenario: Snapshot replaced

- **GIVEN** a stored snapshot with two loans
- **WHEN** the sync reads three loans
- **THEN** the stored snapshot has exactly those three loans

### Requirement: Library Loan Notice

Once per local day, at the morning summary time, the system SHALL notify the loans due the next day, only when the loan snapshot is less than 24 hours old, never showing the book title. One loan SHALL read "Livro vence amanhã" and "1 empréstimo da biblioteca vence em <dd/MM>. Renove para não ficar bloqueado."; several SHALL read "N livros vencem amanhã" and "Empréstimos da biblioteca vencem em <dd/MM>. Renove todos de uma vez.". The renewal action SHALL appear only when at least one of those loans is renewable, and otherwise the body SHALL end with "Devolva na biblioteca." instead of the renewal sentence.

#### Scenario: One renewable loan

- **GIVEN** one renewable loan due tomorrow
- **WHEN** the dispatcher runs at 07:00
- **THEN** the message is "Livro vence amanhã" with the actions "Renovar" and "Ver empréstimos" and without the book title

#### Scenario: Reserved loan cannot be renewed

- **GIVEN** one reserved loan due tomorrow
- **WHEN** the dispatcher runs at 07:00
- **THEN** the body is "1 empréstimo da biblioteca vence em <dd/MM>. Devolva na biblioteca." and the only action is "Ver empréstimos"

### Requirement: Loan Renewal Only On The Student's Request

The app SHALL renew Meu Pergamum loans only when the student taps "Renovar" or "Renovar todos" on the library page and confirms, and only for loans of the current snapshot that are renewable. The notification action "Renovar" SHALL open the page with the confirmation instead of renewing. Automated tests and audit scripts SHALL never call the real renewal; renewal SHALL be exercised only against the mock.

#### Scenario: Confirmed renewal

- **GIVEN** a renewable loan in the snapshot
- **WHEN** the student taps "Renovar" and confirms
- **THEN** one renewal request with that loan reaches Meu Pergamum and the snapshot is read again

#### Scenario: Not renewable refused

- **WHEN** the page asks to renew a reserved loan
- **THEN** the response is `400 not_renewable` and no renewal request reaches Meu Pergamum

#### Scenario: Notification action does not renew

- **WHEN** the student taps "Renovar" on the loan notice
- **THEN** `/app/biblioteca?emprestimos=renovar` opens with the confirmation and nothing is renewed until the student confirms

#### Scenario: Renewal result unknown

- **GIVEN** Meu Pergamum times out on the renewal request
- **WHEN** the student confirms a renewal
- **THEN** the response is `502 pergamum_renew_unknown` and the page asks the student to check the loans

#### Scenario: Audit script never renews

- **WHEN** the test suite inspects `apps/server/scripts/smoke-live.ts`
- **THEN** it does not contain the renewal path

### Requirement: Lightweight Operation

The push feature SHALL ride on the existing Moodle/GURI and Google syncs and SHALL add only one server-wide clock of 5 minutes, with no scheduler, timer or connection per student or per subscription. It SHALL do no work, record no event and receive no presence signal for a student without a subscribed device or with every notice type off; the only exception is the library loan read, which feeds the library page for every student with a library token. Dispatcher runs SHALL be one at a time per student and at most two at a time on the server, sending to at most 4 devices at once with a 5-second timeout. Handled events and marks older than 30 days and subscriptions without a successful delivery for 90 days SHALL be deleted. A dispatcher run, with the push sender replaced by a fake, SHALL stay within a median of 50 ms of CPU for a realistic student and SHALL NOT grow the heap by more than 5 MB over 100 runs.

#### Scenario: Inactive student costs nothing

- **GIVEN** a student without any subscribed device
- **WHEN** the student's sync finds a new grade and the server clock ticks
- **THEN** no push event is recorded and the dispatcher does not touch the student's database

#### Scenario: Global limit

- **WHEN** five active students finish their syncs at the same moment
- **THEN** at most two dispatcher runs execute at the same time

#### Scenario: Cost budget

- **GIVEN** a student with 300 deadlines, 2000 chat messages, 500 marks and 10 devices
- **WHEN** the dispatcher runs 20 times after 3 warm-up runs, with a fake push sender
- **THEN** the median CPU time per run is at most 50 ms

#### Scenario: Pending reevaluation during close

- **GIVEN** a dispatcher run that saw a 410 for the student's last subscription and left a reevaluation pending
- **WHEN** the student's context is closed while that reevaluation waits for the student's lock
- **THEN** the close finishes without waiting for the reevaluation, the reevaluation neither reopens the student's context nor writes to the closed database, and the next opening of the context sets the student's push state to inactive and deletes pending events and connection marks

#### Scenario: Old subscription removed

- **GIVEN** a subscription whose last successful delivery was 91 days ago
- **WHEN** the daily job runs
- **THEN** the subscription is deleted and, if it was the student's last one, the student leaves the active set
