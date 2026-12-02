## ADDED Requirements

### Requirement: Inbox Window Sync

Com a funcionalidade `email` concedida, a sincronização SHALL manter localmente os 200 e-mails mais recentes da caixa de entrada do Gmail: metadados, snippet e estado de não lido, sem o corpo. SHALL buscar metadados só de ids novos e apagar os que saíram da janela (`design.md` §7.2).

#### Scenario: Primeira sincronização

- **GIVEN** o mock com 9 mensagens na INBOX, 4 não lidas
- **WHEN** a sincronização Google roda
- **THEN** `GET /api/mail/messages` devolve 9 mensagens, da mais nova para a mais antiga, com `counts.naoLidas = 4`

#### Scenario: Lida no Gmail

- **GIVEN** uma mensagem não lida guardada
- **WHEN** ela passa a lida no Gmail e a sincronização roda
- **THEN** `unread` fica `false` sem novo `messages.get`

### Requirement: Rule-Based Classification

Cada e-mail SHALL ser classificado em `professores` (com cadeira opcional), `coordenacao`, `secretaria` ou `outros` pela primeira regra que casar numa lista ordenada e editável. A lista SHALL começar com as regras-semente de `design.md` §6.2, incluindo "Assunto cita uma cadeira do semestre" e a regra que manda os e-mails automáticos do Moodle para Outros. Mudar as regras SHALL reclassificar todos os e-mails guardados (`design.md` §7.3).

#### Scenario: Classificação do mock

- **WHEN** a sincronização roda com as regras-semente
- **THEN** as 9 mensagens do mock recebem exatamente as categorias e cadeiras listadas em `design.md` §9

#### Scenario: Classificar remetente

- **GIVEN** "Prof. Bruno Exemplo" classificado como Outros
- **WHEN** o aluno usa "Classificar remetente…" com Professores e a cadeira Engenharia de Software I
- **THEN** uma regra `from_email` entra no topo da lista e o e-mail dele passa a Professores · Engenharia de Software I

#### Scenario: Regras inválidas

- **WHEN** `PUT /api/mail/rules` recebe uma regra `from_contains` com `pattern` vazio
- **THEN** a API responde 400 `invalid_body` e nada muda

### Requirement: Inbox Filters And Search

A aba E-mail SHALL ter filtros por categoria com contagens, subfiltro por cadeira dentro de Professores, o alternador "Só não lidas" e busca local por assunto, remetente e snippet (`design.md` §12.4).

#### Scenario: Filtrar por cadeira

- **WHEN** o aluno escolhe Professores e depois Estruturas de Dados II
- **THEN** a lista mostra só "[447001] Lista 3 de Estruturas de Dados II"

#### Scenario: Busca

- **WHEN** o aluno digita "matricula" na busca
- **THEN** a lista mostra "Ajuste de matrícula" (a busca ignora acento e maiúscula)

### Requirement: Safe Message Reading

Abrir um e-mail SHALL buscar o corpo no Gmail na hora, sem gravá-lo. O HTML SHALL ser mostrado num iframe com `sandbox` sem `allow-scripts` e sem `allow-same-origin`, com CSP que bloqueia scripts, conexões e imagens remotas até o clique em "Mostrar imagens" (`design.md` §12.4 e §15).

#### Scenario: Script e pixel bloqueados

- **GIVEN** a mensagem do mock com `<script>` e `<img src="https://exemplo.org/pixel.png">`
- **WHEN** o aluno abre a mensagem
- **THEN** o iframe tem `sandbox="allow-popups allow-popups-to-escape-sandbox"`, o `srcdoc` contém `img-src data: cid:;` e `form-action 'none'`, não contém o `<meta http-equiv="refresh">` do e-mail, e nenhum script do e-mail roda

#### Scenario: Mostrar imagens

- **WHEN** o aluno clica "Mostrar imagens"
- **THEN** a CSP do `srcdoc` passa a conter `img-src data: cid: https:`

#### Scenario: Anexo listado

- **WHEN** o aluno abre "Documentos pendentes"
- **THEN** a leitura lista `documentos.pdf` com o tamanho e o botão "Baixar"

#### Scenario: Baixar anexo

- **WHEN** o aluno clica "Baixar" em `documentos.pdf`
- **THEN** `GET /api/mail/messages/:id/attachments/0` responde 200 com os bytes do anexo, `Content-Type: application/octet-stream`, `Content-Disposition: attachment` com o nome do arquivo e `X-Content-Type-Options: nosniff`, e nada do anexo é gravado no banco, em disco ou no log

### Requirement: Mark As Read On Open

Abrir um e-mail não lido SHALL marcá-lo como lido no Gmail (`messages.modify` removendo `UNREAD`) e localmente. Abrir um e-mail já lido SHALL NOT chamar o Gmail.

#### Scenario: Abrir não lido

- **WHEN** o aluno abre uma mensagem não lida
- **THEN** o mock registra uma chamada de modify, o ponto de não lida some e a contagem de não lidas cai em 1

### Requirement: New Mail Notification

E-mail novo, não lido, de categoria Professores ou Coordenação/Direção SHALL gerar a notificação `mail_new` ("E-mail de {from_name}"), no máximo 5 por sincronização, nunca na primeira sincronização do e-mail. Clicar SHALL abrir a mensagem dentro do app (`design.md` §8).

#### Scenario: E-mail de professor

- **GIVEN** o e-mail já sincronizado uma vez
- **WHEN** o cenário `google-new-mail` é aplicado e a sincronização roda
- **THEN** a notificação "E-mail de Prof. Ana Exemplo" aparece, e clicar nela abre `/app/caixa/email?id=<id>` com a mensagem aberta

### Requirement: Send And Reply

Com a funcionalidade `email` concedida, o aluno SHALL poder escrever e-mail novo, responder e responder a todos, em texto simples. A resposta SHALL ir na mesma thread (`threadId`, `In-Reply-To`, `References`, assunto "Re: …"). O envio SHALL acontecer só por clique em "Enviar", SHALL rejeitar `clientId` repetido e SHALL NOT ser repetido automaticamente em caso de falha (`design.md` §11).

#### Scenario: Responder

- **GIVEN** a mensagem "Dúvida sobre a prova" aberta
- **WHEN** o aluno clica "Responder", escreve "Obrigado!" e clica "Enviar"
- **THEN** o mock recebe um `messages.send` com o `threadId` da mensagem, `To` = remetente, `Subject` decodificado "Re: Dúvida sobre a prova" e `In-Reply-To` = Message-ID original, e aparece o toast "E-mail enviado."

#### Scenario: Responder a todos

- **WHEN** o aluno usa "Responder a todos" numa mensagem com outros destinatários
- **THEN** `Cc` contém os destinatários originais sem o próprio e-mail e sem duplicatas

#### Scenario: Clique duplo

- **WHEN** o mesmo `clientId` é enviado duas vezes
- **THEN** a segunda resposta é 409 `duplicate` e o mock registra um único envio

#### Scenario: Envios simultâneos

- **WHEN** duas requisições com o mesmo `clientId` chegam ao mesmo tempo
- **THEN** uma recebe 201, a outra 409 `duplicate`, e o mock registra um único envio

#### Scenario: Falha no envio

- **GIVEN** o Gmail respondendo com erro de rede
- **WHEN** o aluno clica "Enviar"
- **THEN** a tela mostra "Não consegui enviar. Seu texto continua aqui; tente de novo.", o texto continua no compositor e nenhum novo envio acontece sem outro clique

#### Scenario: Destinatário inválido

- **WHEN** o aluno digita "fulano@" em Para
- **THEN** o compositor mostra "E-mail inválido: fulano@" e "Enviar" fica desabilitado

#### Scenario: Cabeçalho injetado

- **WHEN** `POST /api/mail/send` recebe em `to` um valor com CR/LF ou vírgula
- **THEN** a API responde 400 `invalid_body` e nada é enviado
