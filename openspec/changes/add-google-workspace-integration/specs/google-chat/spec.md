## ADDED Requirements

### Requirement: Chat Spaces And Messages Sync

Com a funcionalidade `chat` concedida, a sincronização SHALL listar as DMs, os grupos e os espaços do Google Chat do aluno. SHALL buscar mensagens só dos espaços com atividade nova (primeira vez: até 50 dos últimos 30 dias; depois, incremental por `createTime`) e guardar no máximo 500 mensagens por espaço (`design.md` §7.4).

#### Scenario: Primeira sincronização

- **GIVEN** o mock com uma DM, um grupo e um espaço
- **WHEN** a sincronização Google roda
- **THEN** `GET /api/chat/spaces` devolve as três conversas, ordenadas pela última atividade

#### Scenario: Incremental

- **GIVEN** os espaços já sincronizados
- **WHEN** a sincronização roda de novo sem atividade nova
- **THEN** o mock não recebe nenhuma chamada de `messages.list`

### Requirement: Conversation Names

DMs, e grupos sem nome, SHALL ser exibidos com os nomes dos outros participantes vistos nas mensagens. Espaços e grupos com nome SHALL usar o `displayName` do Google. As mensagens do próprio aluno SHALL ser identificadas pelo `sub` da conta (`design.md` §7.4 e §10).

#### Scenario: Nome da DM

- **WHEN** o aluno abre a aba Chat
- **THEN** a DM aparece como "Colega Fictício" e as mensagens do próprio aluno ficam alinhadas à direita

### Requirement: Read Conversation

A aba Chat SHALL mostrar a conversa escolhida em ordem cronológica, agrupada por dia, com o texto renderizado como texto puro e links clicáveis em nova aba. Com a conversa aberta e a aba visível, SHALL buscar mensagens novas a cada 10 s. Abrir a conversa SHALL zerar o contador de não vistas (`design.md` §12.5).

#### Scenario: Mensagem nova com a conversa aberta

- **GIVEN** a DM aberta
- **WHEN** o cenário `google-new-chat` é aplicado
- **THEN** a mensagem nova aparece em até 12 s sem recarregar a página

#### Scenario: HTML como texto

- **GIVEN** uma mensagem com o texto `<b>oi</b>`
- **WHEN** ela é exibida
- **THEN** a tela mostra os caracteres `<b>oi</b>` literalmente

#### Scenario: Contador de não vistas

- **GIVEN** a DM com 1 mensagem não vista
- **WHEN** o aluno abre a DM
- **THEN** o badge some e não volta enquanto não chegar mensagem nova de outra pessoa

### Requirement: Send Chat Message

O aluno SHALL poder enviar mensagem de texto (1 a 4096 caracteres) na conversa aberta. Enter envia e Shift+Enter quebra linha. O envio SHALL usar `requestId = clientId` para ser idempotente e SHALL NOT ser repetido automaticamente em caso de falha (`design.md` §12.5).

#### Scenario: Enviar

- **WHEN** o aluno digita "Chego em 5 min" na DM e pressiona Enter
- **THEN** o balão aparece com "Enviando…", o mock registra um `messages.create` com `requestId` e o balão fica normal

#### Scenario: Reenvio manual idempotente

- **GIVEN** um envio que falhou depois de chegar ao Google
- **WHEN** o aluno clica "Tentar de novo"
- **THEN** o mesmo `clientId` é reenviado e o mock guarda uma única mensagem

#### Scenario: Envio não pula mensagens de outros

- **GIVEN** uma mensagem nova do colega no Google ainda não buscada
- **WHEN** o aluno envia uma mensagem e depois a conversa é atualizada
- **THEN** a mensagem do colega aparece, antes da mensagem do aluno

### Requirement: Chat Notification

Mensagens novas de outra pessoa numa DM ou grupo SHALL gerar uma notificação `chat_message` por conversa e por sincronização, nunca na primeira busca da conversa, abrindo a conversa no app ao clicar (`design.md` §8).

#### Scenario: Nova mensagem na DM

- **GIVEN** a DM já sincronizada
- **WHEN** o cenário `google-new-chat` é aplicado e a sincronização roda
- **THEN** a notificação "Colega Fictício no Chat" aparece e abre `/app/caixa/chat?space=<id>`
