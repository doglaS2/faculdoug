## ADDED Requirements

### Requirement: Secondary Number Connection

O sistema SHALL conectar um número secundário do aluno ao WhatsApp via Baileys, por QR code exibido em Configurações → WhatsApp. O estado de autenticação SHALL ficar em `<dataDir>/whatsapp-auth/` e o destino SHALL ser o número pessoal em E.164. A tela SHALL exibir o aviso fixo de integração não oficial.

#### Scenario: Conectar

- **WHEN** o usuário clica "Conectar" e escaneia o QR com o número secundário
- **THEN** o estado passa a `connected`

#### Scenario: Mensagem de teste

- **GIVEN** o estado conectado e o destino `+55…` salvo
- **WHEN** o usuário clica "Enviar teste"
- **THEN** o número pessoal recebe "faculdoug conectado ✅"

#### Scenario: Desconectar

- **WHEN** o usuário clica "Desconectar"
- **THEN** a sessão encerra e `<dataDir>/whatsapp-auth/` é apagado

#### Scenario: Sair e apagar dados desconecta

- **GIVEN** o WhatsApp conectado
- **WHEN** o usuário confirma "Sair e apagar dados"
- **THEN** o WhatsApp é desconectado e `<dataDir>/whatsapp-auth/` é apagado

### Requirement: Reminder Delivery Policy

Com o WhatsApp habilitado, o sistema SHALL enviar imediatamente as notificações dos kinds `deadline_24h`, `feedback`, `new_assignment` e `attendance_risk`, e SHALL enviar às 08:00 um resumo dos prazos das próximas 72 h, se houver algum. Só são elegíveis as notificações criadas depois da habilitação (`meta.whatsapp_enabled_at`). A fila SHALL ser derivada do banco, sem estado em memória. Mensagens geradas entre 22:00 e 07:00 SHALL aguardar até 07:00. Acima do limite de 20 por dia, as mensagens SHALL ficar pendentes para o dia seguinte. Cada notificação MUST ser enviada no máximo uma vez.

#### Scenario: Horário de silêncio

- **GIVEN** uma notificação `deadline_24h` criada às 23:10
- **WHEN** chega 07:00
- **THEN** a mensagem é enviada e `whatsapp_sent_at` é preenchido

#### Scenario: Limite diário

- **GIVEN** 20 mensagens já enviadas hoje
- **WHEN** surge uma nova notificação elegível
- **THEN** ela não é enviada hoje e continua visível no app
- **AND** é enviada no dia seguinte, a partir das 07:00

#### Scenario: Histórico não é enviado ao habilitar

- **GIVEN** 15 notificações elegíveis criadas antes da habilitação
- **WHEN** o usuário habilita o WhatsApp
- **THEN** nenhuma delas é enviada

#### Scenario: Reinício não perde fila

- **GIVEN** uma notificação elegível criada às 23:00
- **AND** o servidor reiniciado às 02:00
- **WHEN** chega 07:00
- **THEN** a mensagem é enviada

#### Scenario: Resumo só quando há prazo

- **GIVEN** nenhum prazo nas próximas 72 h às 08:00
- **WHEN** um prazo aparece às 15:00
- **THEN** o resumo do dia é enviado às 15:00, uma única vez

#### Scenario: Conexão perdida

- **WHEN** o Baileys reporta a desconexão
- **THEN** o estado vira `disconnected` e é criada a notificação interna "WhatsApp desconectado"
