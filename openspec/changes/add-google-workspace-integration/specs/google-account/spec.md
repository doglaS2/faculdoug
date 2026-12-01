## ADDED Requirements

### Requirement: Own OAuth Client Per Student

O aluno SHALL carregar em Configurações o JSON do próprio cliente OAuth "App para computador" (`design.md` §5.1). O servidor SHALL guardar só `clientId` e `clientSecret` no chaveiro do sistema (entrada `faculdoug`/`google-client`), e nunca em arquivo, SQLite, log ou repositório.

#### Scenario: JSON válido

- **GIVEN** um JSON com `installed.client_id` terminando em `.apps.googleusercontent.com` e `installed.client_secret`
- **WHEN** o aluno carrega o arquivo em "Carregar arquivo do cliente (.json)"
- **THEN** `PUT /api/google/client` responde 204, `GET /api/google/status` informa `client: 'present'` e o diretório de dados não ganha nenhum arquivo com o conteúdo do JSON

#### Scenario: JSON inválido

- **WHEN** o aluno carrega um JSON do tipo `web` ou sem `client_id`
- **THEN** a API responde 400 `invalid_client_json` e a tela mostra o erro sem gravar nada

### Requirement: Loopback OAuth Connection With PKCE

Conectar SHALL usar o fluxo de app instalado: listener efêmero em `127.0.0.1` com porta escolhida pelo sistema, redirect na raiz, PKCE S256, `state` aleatório e `prompt=select_account consent`. Os escopos pedidos SHALL ser `openid email` mais os das funcionalidades implementadas (`design.md` §5.2 e §5.3). O refresh token SHALL ficar só no chaveiro (entrada `faculdoug`/`google-token`), e o access token só em memória.

#### Scenario: Conexão bem-sucedida

- **GIVEN** o cliente carregado
- **WHEN** o aluno clica "Conectar conta Google" e aprova na página do Google
- **THEN** a aba do callback mostra "Conta Google conectada. Pode fechar esta aba e voltar ao FaculDoug.", Configurações mostra "Conectado como {email}" e uma sincronização Google começa

#### Scenario: Callback com state errado

- **WHEN** o listener recebe `GET /?code=x&state=<outro>`
- **THEN** o código não é trocado, a aba mostra "Não deu para conectar. Feche esta aba e tente de novo em Configurações." e a conta continua desconectada

#### Scenario: Bloqueio da organização

- **WHEN** o Google devolve `error=admin_policy_enforced`
- **THEN** Configurações mostra "A Unipampa bloqueou este app para a sua conta."

#### Scenario: Cancelar uma reconexão

- **GIVEN** uma conta conectada, com eventos guardados, e uma reconexão em andamento
- **WHEN** o aluno clica "Cancelar"
- **THEN** `POST /api/google/connect/cancel` responde 204, o listener fecha, a seção volta a "Conectado como {email}" e os eventos continuam no Calendário

#### Scenario: Reconectar com outra conta

- **GIVEN** uma conta conectada com dados guardados e uma regra de e-mail criada pelo aluno
- **WHEN** o aluno reconecta escolhendo outra conta Google
- **THEN** o token antigo é revogado, os dados da conta anterior são apagados e a regra continua

#### Scenario: API não ativada

- **GIVEN** o cenário `google-api-disabled`
- **WHEN** a sincronização Google roda com o e-mail concedido
- **THEN** a Agenda sincroniza, o e-mail não, e Configurações mostra "A API Gmail não está ativada no seu projeto. Veja o passo 3 do README."

#### Scenario: Listener expira

- **WHEN** nenhum callback chega em 5 minutos
- **THEN** o listener fecha e `connecting` volta a `false`

### Requirement: Staged Feature Scopes

Cada funcionalidade (agenda, email, chat) SHALL só sincronizar e aparecer habilitada quando todos os seus escopos estiverem concedidos. Funcionalidade implementada e não concedida SHALL gerar o aviso de reconexão em Configurações e na tela correspondente (`design.md` §5.3 e §12.2).

#### Scenario: Etapa nova exige reconexão

- **GIVEN** uma versão do app com o E-mail implementado e uma conta conectada só com o escopo da Agenda (cenário `google-narrow-scope`)
- **WHEN** o aluno abre Configurações
- **THEN** aparece "Há funcionalidades novas. Reconecte para liberar: E-mail." com o botão "Reconectar", e a sincronização Google não chama a API do Gmail

### Requirement: Token Lifecycle And Reconnect Pause

O access token SHALL ser renovado antes de expirar, com uma única renovação em voo. Refresh recusado com `invalid_grant` SHALL pausar a sincronização Google, gravar `meta.google_auth_problem = 'reconnect_required'`, criar `sync_error` com dedupe `err:google:<data>` e mostrar o banner "Sua conta Google desconectou. Conecte de novo em Configurações." até uma nova conexão.

#### Scenario: Token revogado

- **GIVEN** o cenário `google-revoked` no mock
- **WHEN** a sincronização Google roda
- **THEN** o banner aparece, a notificação "Sua conta Google desconectou" é criada uma vez no dia, o agendador Google para de tentar e os dados guardados continuam visíveis

#### Scenario: Renovações concorrentes

- **WHEN** três chamadas de API começam com o access token expirado
- **THEN** o mock recebe exatamente uma chamada de refresh

### Requirement: Disconnect And Wipe

"Desconectar" SHALL revogar o refresh token como melhor esforço, apagar a entrada `google-token` e apagar eventos, e-mails, espaços e mensagens do Chat guardados, preservando as regras de e-mail. "Sair e apagar dados" (`DELETE /api/session`) SHALL apagar também as entradas `google-token` e `google-client`.

#### Scenario: Desconectar

- **GIVEN** uma conta conectada e sincronizada
- **WHEN** o aluno confirma "Desconectar"
- **THEN** o mock registra uma revogação, `GET /api/google/status` informa `connected: false` e o Calendário não mostra mais eventos do Google

#### Scenario: Sair e apagar dados

- **WHEN** o aluno usa "Sair e apagar dados"
- **THEN** as duas entradas Google somem do chaveiro (ou da memória) junto com a credencial da Unipampa

### Requirement: Independent Google Scheduler

A sincronização Google SHALL ter agendador próprio: primeira execução 5 s depois do início, depois a cada `FACULDOUG_GOOGLE_SYNC_INTERVAL_MS` (padrão 300000), uma por vez, gravando `sync_runs` com `source = 'google'`. O botão "Sincronizar" da topbar SHALL disparar também a sincronização Google.

#### Scenario: Linha em sync_runs

- **WHEN** uma sincronização Google termina
- **THEN** `GET /api/sync/status` traz `lastRun.google` com `ok` e `finishedAt`

#### Scenario: Falha parcial

- **GIVEN** a Agenda responde normalmente e o Gmail falha com erro de rede (cenário `google-gmail-down`)
- **WHEN** a sincronização Google roda
- **THEN** os eventos são atualizados, os e-mails anteriores são mantidos e `lastRun.google` tem `ok = false` com `error_code = 'network'`

### Requirement: Google Setup Guide

O README SHALL ter a seção "Conta Google" (`#conta-google`) com o passo a passo para criar o projeto Google Cloud Interno, ativar as APIs, criar o cliente "App para computador" e conectar no app, além dos avisos de segredo, bloqueio da organização e dados guardados (`design.md` §13).

#### Scenario: Link de Configurações

- **WHEN** o aluno sem cliente clica "Ver passo a passo"
- **THEN** abre a seção `#conta-google` do README do repositório
