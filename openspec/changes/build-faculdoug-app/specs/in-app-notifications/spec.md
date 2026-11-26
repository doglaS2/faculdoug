## ADDED Requirements

### Requirement: Deterministic Notification Rules

O sistema SHALL gerar notificações internas somente pelas regras de `design.md` §6.11, com os títulos e corpos exatos de §6.12. Cada notificação SHALL ter `dedupe_key` única. Rodar a sincronização duas vezes sobre os mesmos dados MUST NOT criar notificação nova.

#### Scenario: Idempotência

- **GIVEN** o cenário `default` já sincronizado
- **WHEN** a sincronização roda de novo sem mudanças no mock
- **THEN** a contagem de notificações não muda

#### Scenario: Lembretes de prazo

- **GIVEN** os prazos pendentes em 12 h e 48 h
- **WHEN** a sincronização roda
- **THEN** existe uma notificação `deadline_24h` para o de 12 h e uma `deadline_72h` para o de 48 h
- **AND** nenhuma para o prazo de 10 dias

#### Scenario: Primeira sincronização sem enxurrada

- **GIVEN** um banco vazio
- **WHEN** a primeira sincronização importa 40 atividades
- **THEN** nenhuma notificação `new_activity` é criada

#### Scenario: Atividade nova

- **GIVEN** a cadeira já sincronizada uma vez
- **WHEN** o cenário `new-activity` adiciona uma tarefa
- **THEN** é criada `new_assignment` com o título "Nova tarefa em {curso}: {nome}"

### Requirement: Notification Surfaces

As notificações SHALL aparecer em três lugares: no sino da topbar (8 mais recentes, com badge de não lidas), na página Notificações (filtro Todas / Não lidas, marcar todas como lidas) e como toast quando chegarem com a aplicação aberta.

#### Scenario: Marcar como lida

- **WHEN** o usuário clica numa notificação não lida
- **THEN** ela é marcada como lida, o badge diminui e o destino abre

#### Scenario: Toast ao chegar

- **GIVEN** a aplicação aberta no Início
- **WHEN** uma sincronização cria uma notificação nova
- **THEN** em até 60 s aparece um toast com o título dela

### Requirement: Authentication Problem Notice

Quando a sincronização falhar por credencial inválida ou captcha, o sistema SHALL criar a notificação `sync_error` (no máximo uma por fonte por dia) e SHALL mostrar o aviso persistente da fonte: "Entrar de novo" (leva a `/login?reauth=1`) para senha inválida e "Tentar de novo" para captcha do GURI.

#### Scenario: Senha trocada

- **GIVEN** o cenário `invalid-credentials` depois de um login anterior bem-sucedido
- **WHEN** a sincronização roda
- **THEN** aparece o aviso "Sua senha não funcionou no Moodle. Entre de novo."
- **AND** existe uma notificação `sync_error`

#### Scenario: Captcha do GURI

- **GIVEN** o cenário `captcha`
- **WHEN** a sincronização roda
- **THEN** aparece o aviso "O GURI pediu captcha…" com o botão "Tentar de novo"
- **AND** o botão chama `POST /api/sync/resume {source:'guri'}`
- **AND** a notificação `sync_error` tem o título "GURI pediu captcha"
