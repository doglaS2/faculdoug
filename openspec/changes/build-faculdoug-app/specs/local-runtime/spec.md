## ADDED Requirements

### Requirement: Loopback-Only Local Server

O servidor local SHALL escutar somente em `127.0.0.1` na porta `FACULDOUG_PORT` (padrão 4317) e SHALL servir a interface web buildada e a API `/api/*` na mesma origem.

#### Scenario: Servidor acessível só pela própria máquina

- **GIVEN** o servidor iniciado com a configuração padrão
- **WHEN** um processo consulta as interfaces em escuta
- **THEN** a única interface em escuta é `127.0.0.1:4317`
- **AND** `GET http://127.0.0.1:4317/api/health` com `X-Faculdoug: 1` responde `{ok:true, app:'faculdoug'}`

#### Scenario: Instância única

- **GIVEN** uma instância do faculdoug já rodando na porta 4317
- **WHEN** o usuário roda `pnpm start` de novo
- **THEN** o novo processo imprime "faculdoug já está rodando em http://127.0.0.1:4317" e sai com código 0

### Requirement: API Request Guarding

A API SHALL rejeitar com 403 qualquer requisição cujo `Host` não seja `127.0.0.1:<porta>` ou `localhost:<porta>`, qualquer requisição a `/api/*` sem o header `X-Faculdoug: 1` e qualquer requisição mutante cujo `Origin` não seja uma origem local permitida. A API MUST NOT emitir headers CORS.

#### Scenario: DNS rebinding bloqueado

- **WHEN** chega uma requisição a `/api/dashboard` com `Host: evil.example:4317`
- **THEN** a resposta é 403

#### Scenario: Requisição de outro site bloqueada

- **WHEN** chega `POST /api/sync` com `Origin: https://evil.example` e `X-Faculdoug: 1`
- **THEN** a resposta é 403 e nenhuma sincronização inicia

#### Scenario: Mutação sem Origin

- **WHEN** chega `POST /api/sync` com `X-Faculdoug: 1` e sem header `Origin`
- **THEN** a resposta é 403

#### Scenario: Header obrigatório ausente

- **WHEN** chega `GET /api/session` sem `X-Faculdoug`
- **THEN** a resposta é 403

### Requirement: Credential Storage In OS Keyring

O sistema SHALL guardar a matrícula e a senha somente no chaveiro do sistema operacional (`@napi-rs/keyring`, serviço `faculdoug`, conta `unipampa`) e, quando o chaveiro estiver indisponível, somente em memória durante a vida do processo. A senha MUST NOT ser gravada em arquivo, banco, log ou variável de ambiente.

#### Scenario: Login válido grava no chaveiro

- **GIVEN** o chaveiro disponível
- **WHEN** `POST /api/session` recebe credenciais aceitas pelo Moodle
- **THEN** a resposta é 200 `{authenticated:true, firstName}`
- **AND** a credencial passa a existir no chaveiro
- **AND** nenhuma ocorrência da senha existe em `<dataDir>` nem nos logs

#### Scenario: Chaveiro indisponível

- **GIVEN** o chaveiro lança erro ao gravar
- **WHEN** o login é bem-sucedido
- **THEN** a credencial fica só em memória
- **AND** `GET /api/session` informa `keyring: 'unavailable'`
- **AND** a interface mostra o aviso de chaveiro indisponível

#### Scenario: Credencial inválida

- **WHEN** `POST /api/session` recebe senha recusada pelo Moodle
- **THEN** a resposta é 401 `{error:'invalid_credentials'}` e nada é gravado

#### Scenario: Sair e apagar dados

- **WHEN** o usuário confirma "Sair e apagar dados" (`DELETE /api/session`)
- **THEN** a credencial é removida do chaveiro
- **AND** o arquivo do banco é apagado e recriado vazio
- **AND** a interface vai para `/login`

#### Scenario: Troca de matrícula

- **GIVEN** dados sincronizados da matrícula A
- **WHEN** `POST /api/session` é feito com a matrícula B
- **THEN** os dados de A são apagados antes de gravar o login de B

#### Scenario: Sair durante uma sincronização

- **GIVEN** uma sincronização em andamento
- **WHEN** chega `DELETE /api/session`
- **THEN** a sincronização é abortada sem gravar, o banco e os arquivos `-wal`/`-shm` são apagados sem erro e o banco é recriado vazio

### Requirement: Scheduled Synchronization

O servidor SHALL rodar a sincronização 5 segundos após iniciar, quando houver credencial, e depois a cada 30 minutos, com no máximo uma execução por vez. Uma execução manual SHALL ser aceita só quando nenhuma estiver rodando e quando tiver passado ao menos `FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS` (padrão 60000) desde a última execução manual. Uma falha de autenticação SHALL pausar somente a fonte afetada (Moodle ou GURI).

#### Scenario: Execução concorrente recusada

- **GIVEN** uma sincronização em andamento
- **WHEN** chega `POST /api/sync`
- **THEN** a resposta é 409 `{error:'already_running'}`

#### Scenario: Execução manual cedo demais

- **GIVEN** uma execução manual terminada há 20 segundos
- **WHEN** chega `POST /api/sync`
- **THEN** a resposta é 429 `{error:'too_soon'}`

#### Scenario: Pausa por senha inválida

- **GIVEN** o Moodle devolveu `invalid_credentials`
- **WHEN** o intervalo de 30 minutos passa
- **THEN** nenhuma tentativa de login no Moodle é feita
- **AND** `GET /api/sync/status` informa `authProblem.moodle = 'invalid_credentials'`
- **AND** a pausa termina só após um `POST /api/session` bem-sucedido, que dispara uma execução imediata

#### Scenario: Sincronização manual respeita a pausa

- **GIVEN** o GURI pausado por `captcha_required`
- **WHEN** o usuário clica "Sincronizar"
- **THEN** só o Moodle sincroniza e nenhum login é tentado no GURI

#### Scenario: Captcha do GURI pausa só o GURI

- **GIVEN** o GURI devolveu `captcha_required`
- **WHEN** os próximos ciclos rodam
- **THEN** o Moodle continua sincronizando
- **AND** o GURI não recebe nenhuma tentativa de login
- **AND** um novo `POST /api/session` não limpa a pausa do GURI
- **AND** só `POST /api/sync/resume {source:'guri'}` a limpa

#### Scenario: Pausa sobrevive a reinício

- **GIVEN** o GURI pausado por `captcha_required`
- **WHEN** o servidor reinicia
- **THEN** a pausa continua e nenhum login é tentado no GURI

### Requirement: Polite Outbound Traffic

Todo tráfego para Moodle e GURI SHALL ser sequencial por host, com intervalo mínimo de 400 ms entre requisições ao mesmo host, timeout de 20 s no Moodle, 45 s no GURI e 300 s no upload e no salvar da entrega, e no máximo uma retentativa, só para erro de rede ou timeout em GET. POST MUST NOT ser repetido automaticamente.

#### Scenario: Intervalo respeitado

- **GIVEN** o cliente HTTP com throttle
- **WHEN** três requisições ao mesmo host são disparadas ao mesmo tempo
- **THEN** elas executam em sequência, com ao menos 400 ms entre o fim de uma e o início da próxima

#### Scenario: POST sem retentativa

- **GIVEN** um POST que falha por timeout
- **WHEN** o cliente trata o erro
- **THEN** o POST não é reenviado e o erro chega ao chamador

### Requirement: Login Autostart Service

O sistema SHALL oferecer `pnpm service:install`, `pnpm service:uninstall` e `pnpm service:status`. No Windows, eles operam sobre o valor `faculdoug` da chave `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, que executa um launcher VBS oculto e não exige elevação. No Linux, operam sobre uma unidade `systemd --user` `faculdoug.service`.

#### Scenario: Instalação no Windows

- **GIVEN** o build pronto no Windows
- **WHEN** o usuário roda `pnpm service:install`
- **THEN** `reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v faculdoug` encontra o valor
- **AND** `<dataDir>\launcher.vbs` existe

#### Scenario: Instalação no Linux

- **GIVEN** o build pronto no Linux
- **WHEN** o usuário roda `pnpm service:install`
- **THEN** `systemctl --user is-enabled faculdoug.service` retorna `enabled`

#### Scenario: Desinstalação

- **WHEN** o usuário roda `pnpm service:uninstall`
- **THEN** o valor da chave Run (ou a unidade) deixa de existir
- **AND** `pnpm service:status` informa "não instalado"

### Requirement: Local Data Directory

O sistema SHALL guardar banco e estados em `FACULDOUG_DATA_DIR`, que por padrão é `envPaths('faculdoug',{suffix:''}).data`, fora do repositório, e SHALL aplicar as migrations versionadas em `meta.schema_version` ao iniciar.

#### Scenario: Primeira inicialização

- **GIVEN** um diretório de dados vazio
- **WHEN** o servidor inicia
- **THEN** `faculdoug.db` é criado com todas as migrations da fase corrente aplicadas
- **AND** `meta.schema_version` é igual ao número de migrations

#### Scenario: Reinicialização idempotente

- **WHEN** o servidor reinicia sobre um banco já migrado
- **THEN** nenhuma migration roda de novo e os dados permanecem
