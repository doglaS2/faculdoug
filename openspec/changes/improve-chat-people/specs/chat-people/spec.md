## ADDED Requirements

### Requirement: Chat First Fetch Without Time Window

A primeira busca de mensagens de um espaço do Chat SHALL ler as últimas 50 mensagens sem filtro de data. Um espaço já conhecido sem cursor de mensagens SHALL ser buscado de novo na sincronização seguinte, como primeira busca e sem notificação (`design.md` §4).

#### Scenario: DM antiga com prévia

- **GIVEN** a DM do mock cuja única mensagem tem 60 dias
- **WHEN** a sincronização do Chat roda pela primeira vez
- **THEN** `GET /api/chat/spaces` devolve essa DM com a prévia "Mandei o relatório por e-mail." e nenhuma notificação `chat_message` é criada

#### Scenario: Espaço conhecido sem cursor

- **GIVEN** uma DM já gravada com `last_synced_create_time` nulo e `lastActiveTime` inalterado
- **WHEN** a sincronização do Chat roda
- **THEN** a DM é buscada sem `filter`, as mensagens são gravadas e nenhuma notificação é criada

### Requirement: Chat People Feature

A integração Google SHALL ter a funcionalidade `pessoas`, com os escopos `chat.memberships.readonly` e `directory.readonly`, separada de `chat`. Sem `pessoas` concedida, o Chat SHALL funcionar como antes e Configurações SHALL pedir a reconexão (`design.md` §1).

#### Scenario: Conexão anterior à G5

- **GIVEN** a conta conectada sob o cenário `google-no-people-scope`
- **WHEN** o usuário abre Configurações
- **THEN** a seção Conta Google mostra "Há funcionalidades novas. Reconecte para liberar: Nomes e fotos no Chat." e a aba Chat continua listando as conversas

### Requirement: Conversation Name From Members

Com `pessoas` concedida, a sincronização SHALL ler os participantes humanos das DMs e dos grupos sem nome e SHALL nomear a conversa pelos outros participantes. Sem participantes guardados, vale o nome pelos remetentes e, por último, "Conversa" (`design.md` §5, §6.1).

#### Scenario: Nome pelos participantes

- **GIVEN** a DM antiga do mock com "Colega Dois"
- **WHEN** a sincronização Google roda com `pessoas` concedida
- **THEN** a DM aparece como "Colega Dois" na lista

#### Scenario: Sem chamadas repetidas

- **GIVEN** uma sincronização `pessoas` já concluída
- **WHEN** outra roda sem atividade nova nos espaços
- **THEN** nenhuma chamada a participantes nem à People API é feita

#### Scenario: Espaço com nome não lê participantes

- **WHEN** a sincronização `pessoas` roda
- **THEN** "Monitoria de Cálculo" e "Trabalho de ES" não têm chamada de participantes

### Requirement: Profile Photos Cache

A sincronização `pessoas` SHALL ler a foto de cada participante pela People API e SHALL guardar uma cópia local, só para foto real que passe na validação de origem, tipo e tamanho. O download MUST NOT levar o token de acesso. Uma foto padrão, uma pessoa sem foto ou um 404 MUST NOT baixar nada (`design.md` §6.2, §6.3, §11).

#### Scenario: Foto gravada

- **WHEN** a sincronização `pessoas` roda contra o mock
- **THEN** `GET /api/chat/spaces` devolve a DM "Colega Fictício" com `avatar` começando por `data:image/png;base64,` e o download não teve cabeçalho `Authorization`

#### Scenario: Foto padrão e pessoa inexistente

- **WHEN** as fotos de "Colega Dois" e de um id que a People API do mock não conhece são lidas
- **THEN** "Colega Dois" fica `default` sem download, o id inexistente fica `not_found`, e o avatar da DM antiga é `null`

#### Scenario: Foto recusada

- **GIVEN** uma URL de foto fora da origem permitida, ou uma resposta com mais de 32 KB, com `content-type` que não é imagem ou com redirect
- **WHEN** a foto é processada
- **THEN** a pessoa fica `none`, sem requisição no caso da origem, e a funcionalidade não falha

#### Scenario: People API desligada

- **GIVEN** o cenário `google-people-disabled`
- **WHEN** a sincronização Google roda
- **THEN** os participantes e os nomes são gravados, a execução termina com `api_disabled:pessoas` e Configurações mostra "A API People não está ativada no seu projeto. Veja o passo 3 do README."

#### Scenario: Apagar dados

- **GIVEN** fotos e participantes gravados
- **WHEN** o usuário desconecta e apaga os dados Google
- **THEN** `google_people` e `chat_space_members` ficam vazias

### Requirement: Chat Avatars On Screen

A aba Chat SHALL mostrar, na lista e no cabeçalho da conversa, a foto da outra pessoa da DM ou, sem foto, a inicial do nome num círculo. Grupos, espaços e a DM chamada "Conversa" SHALL manter o ícone (`design.md` §7, §8).

#### Scenario: Foto na lista

- **WHEN** o usuário abre a aba Chat
- **THEN** o item da DM "Colega Fictício" tem `img[data-chat-avatar]` com `src` começando por `data:image/png;base64,`

#### Scenario: Inicial sem foto

- **WHEN** o usuário abre a aba Chat e depois a DM antiga
- **THEN** o item e o cabeçalho mostram `data-chat-avatar-initial` com "C"
