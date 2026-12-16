## ADDED Requirements

### Requirement: Conversation List Filter

The Chat tab SHALL show a search field labeled "Buscar conversas ou pessoas" at the top of the conversation list. While the field has text, the list SHALL show only the conversations whose display name contains the trimmed text, compared without accents, case or repeated spaces, keeping the current order. The filter SHALL run in the browser without any request. When no conversation matches, the list SHALL show "Nenhuma conversa com esse nome.". An empty field SHALL show every conversation.

#### Scenario: Accent and case insensitive filter

- **GIVEN** the conversations "Colega Fictício", "Trabalho de ES", "Monitoria de Cálculo" and "Colega Dois"
- **WHEN** the student types "ficticio"
- **THEN** only "Colega Fictício" is listed

#### Scenario: No conversation matches

- **GIVEN** the same conversations
- **WHEN** the student types "zzz"
- **THEN** the list shows "Nenhuma conversa com esse nome."

#### Scenario: Clearing the field

- **GIVEN** a filtered list
- **WHEN** the student clears the field
- **THEN** all conversations are listed in the original order

### Requirement: Unipampa Directory People Search

When the trimmed search text has at least 3 characters and the student granted the `pessoas` feature, the Chat tab SHALL show a "Pessoas da Unipampa" section below the conversations, filled 300 ms after the last keystroke by one `people:searchDirectoryPeople` call with `sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE`, `readMask=names,emailAddresses` and `pageSize=10`. The section SHALL list at most 8 people, each with name and e-mail, and SHALL leave out people without an `@unipampa.edu.br` e-mail, the student himself, and people whose direct message is among the conversations currently shown. A person's photo SHALL come only from the photos already stored for Chat members; otherwise the initial is shown, and the search SHALL NOT download photos. With 1 or 2 characters the section SHALL show "Digite 3 letras ou mais para procurar pessoas da Unipampa.". Without the `pessoas` feature it SHALL show "Reconecte sua conta Google em Configurações para procurar pessoas da Unipampa." with a "Reconectar" link and SHALL NOT call the directory. No result SHALL be stored.

#### Scenario: Matching people

- **GIVEN** a connected student with `pessoas` granted, DMs with "Colega Fictício" and "Colega Dois", and a directory with "Colega Novo Exemplo", "Colega Com Conversa", "Colega Externo" (e-mail outside the domain) and the student
- **WHEN** the student types "col"
- **THEN** the section lists "Colega Novo Exemplo" and "Colega Com Conversa" with their e-mails
- **AND** exactly one directory search with `query=col` reaches Google

#### Scenario: Short query

- **GIVEN** a connected student with `pessoas` granted
- **WHEN** the student types "co"
- **THEN** the section shows "Digite 3 letras ou mais para procurar pessoas da Unipampa."
- **AND** no directory search reaches Google

#### Scenario: Nobody found

- **WHEN** the directory returns nobody for the query
- **THEN** the section shows "Ninguém encontrado no diretório da Unipampa."

#### Scenario: Directory feature missing

- **GIVEN** a connected student without the `pessoas` feature
- **WHEN** the student types "col"
- **THEN** the conversations are still filtered
- **AND** the section shows the reconnect text and no directory search reaches Google

#### Scenario: Search failure

- **WHEN** the directory search fails
- **THEN** the section shows "Não consegui procurar agora. Tente de novo em instantes."

### Requirement: Open Existing Direct Message

Choosing a person SHALL open the existing direct message with that person when one exists: first the one stored for the student, otherwise the one returned by `spaces.findDirectMessage` with `name=users/{id}`, using the scopes of the `chat` feature. A direct message found only in Google SHALL be stored with the person as member and its recent messages fetched, and SHALL appear in the conversation list under the person's name.

#### Scenario: Direct message stored locally

- **GIVEN** a person whose direct message is stored but not shown by the filter
- **WHEN** the student chooses that person
- **THEN** that conversation opens without calling Google

#### Scenario: Direct message found in Google

- **GIVEN** a direct message with "Colega Com Conversa" that exists in Google but is not stored
- **WHEN** the student chooses that person
- **THEN** the conversation opens with the colleague's message
- **AND** the list shows "Colega Com Conversa"

#### Scenario: Lookup failure

- **WHEN** looking up the direct message fails
- **THEN** a toast shows "Não consegui abrir a conversa. Tente de novo em instantes." and nothing else changes

### Requirement: Start Direct Message On First Send

Choosing a person without a direct message SHALL open a draft with the person's name, e-mail and the text "Vocês ainda não têm uma conversa no Chat. Ela começa quando você enviar a primeira mensagem.", and a text-only composer without attachment or audio. Nothing SHALL be created in Google until the student sends the first message. Sending SHALL find or create the direct message with `spaces.setup` and post the message with `messages.create`, both with `requestId` equal to the message's client id, and then show the new conversation. Retrying the same message SHALL NOT create a second conversation or a second message. When Google refuses to create the conversation, the draft SHALL show "O Google não deixou começar uma conversa com essa pessoa." with "Descartar". When the person chosen from the search is no longer valid for the server (more than one hour, or a server restart), the draft SHALL show "A busca dessa pessoa expirou. Procure de novo." with "Descartar". Any other failure SHALL show "Não enviada. Tentar de novo" and SHALL NOT resend automatically.

#### Scenario: Draft creates nothing

- **GIVEN** a person without a direct message
- **WHEN** the student chooses that person and leaves without sending
- **THEN** no `spaces.setup` and no `messages.create` reach Google

#### Scenario: First message creates the conversation

- **GIVEN** the draft for "Colega Novo Exemplo"
- **WHEN** the student sends "Oi! Você tem o material da monitoria?"
- **THEN** one `spaces.setup` and one `messages.create` reach Google
- **AND** the new conversation opens with the sent message and appears in the list as "Colega Novo Exemplo"

#### Scenario: Idempotent retry

- **GIVEN** a first message that reached Google
- **WHEN** the same message is sent again with the same client id
- **THEN** the same conversation and message are returned without new calls to Google

#### Scenario: Google refuses the conversation

- **GIVEN** Google answers `spaces.setup` with 403
- **WHEN** the student sends the first message
- **THEN** the draft shows "O Google não deixou começar uma conversa com essa pessoa."
- **AND** "Descartar" removes the pending message

#### Scenario: Expired search result

- **GIVEN** a draft whose person the server no longer recognizes
- **WHEN** the student sends the first message
- **THEN** the draft shows "A busca dessa pessoa expirou. Procure de novo." with "Descartar"

### Requirement: New Conversations Permission

The Google connection SHALL request the scope `https://www.googleapis.com/auth/chat.spaces.create` as a separate feature `conversas`, labeled "Conversas novas no Chat". A student without it SHALL keep the Chat tab, the filter, the people search and the opening of existing direct messages. The draft SHALL show "Reconecte sua conta Google em Configurações para liberar as conversas novas no Chat." with a "Reconectar" link instead of the composer, and the server SHALL refuse the first-message route with 409.

#### Scenario: Connection made before this feature

- **GIVEN** a student whose token lacks `chat.spaces.create`
- **WHEN** the student opens Configurações
- **THEN** it shows "Há funcionalidades novas. Reconecte para liberar: Conversas novas no Chat."
- **AND** the Chat tab still lists and opens conversations

#### Scenario: Draft without the permission

- **GIVEN** a student without the `conversas` feature
- **WHEN** the student opens the draft for a person without a direct message
- **THEN** the reconnect text replaces the composer

### Requirement: Per-Student People Search Isolation

The directory search, the lookup and the first message SHALL run with the requesting student's Google token and database only. The direct-message routes SHALL accept only a person returned to the same student by a directory search in the last hour, and SHALL answer 404 otherwise. Names, e-mails, search text and message text SHALL NOT be written to logs.

#### Scenario: Person issued to another student

- **GIVEN** a person returned by a search of student A
- **WHEN** student B calls the lookup or the first-message route with that person
- **THEN** the server answers 404

#### Scenario: Nothing personal in logs

- **WHEN** a student searches, opens and starts a conversation
- **THEN** no log line contains the person's name, e-mail, the search text or the message text
