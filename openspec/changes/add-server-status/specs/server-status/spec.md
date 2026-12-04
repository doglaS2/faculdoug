## ADDED Requirements

### Requirement: Server Status Endpoint

`GET /api/server/status` SHALL devolver `{ enabled: false }` quando nenhuma de `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` e `FACULDOUG_SYSTEMD_UNIT` estiver definida. Com pelo menos uma delas definida, SHALL devolver o estado da atualização automática, do último backup, dos recursos e dos reinícios automáticos do app, no contrato `ServerStatus`, sem caminho de arquivo nem mensagem de erro do sistema (`design.md` §1 a §3).

#### Scenario: Modo local

- **GIVEN** o servidor sem `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` e `FACULDOUG_SYSTEMD_UNIT`
- **WHEN** chega `GET /api/server/status` com `X-Faculdoug: 1`
- **THEN** a resposta é `{ enabled: false }`

#### Scenario: Sem o header

- **WHEN** chega `GET /api/server/status` sem `X-Faculdoug`
- **THEN** a resposta é 403

#### Scenario: Deploy com falha

- **GIVEN** `state.json` com `failedSha` e `step: "build"` e `inProgress: null`
- **WHEN** o status é lido
- **THEN** `deploy.state` é `failed`, com `failedSha`, `step` e `at` do arquivo

#### Scenario: Deploy em andamento ou sem registro

- **GIVEN** `state.json` com `inProgress`, ou ausente, ou corrompido
- **WHEN** o status é lido
- **THEN** `deploy.state` é `deploying` no primeiro caso e `unknown` nos outros dois

#### Scenario: Backup atrasado

- **GIVEN** o backup mais novo com `mtime` de 27 horas atrás, ou a pasta vazia
- **WHEN** o status é lido
- **THEN** `backup.stale` é `true`

#### Scenario: Recursos

- **GIVEN** carga de 1 minuto 0,5 com 2 núcleos, 1 GB de RAM com 400 MB livres e o disco do banco
- **WHEN** o status é lido
- **THEN** `cpuPercent` é 25, `memUsed` é `memTotal - freemem`, e `diskUsed` e `diskTotal` vêm do `statfs` da pasta de dados

#### Scenario: Leitura de recursos falha

- **GIVEN** um `statfs` que lança
- **WHEN** o status é lido
- **THEN** `resources` é `null` e a resposta continua 200

#### Scenario: Reinícios automáticos

- **GIVEN** `FACULDOUG_SYSTEMD_UNIT=faculdoug` e `systemctl show faculdoug --property=NRestarts` respondendo `NRestarts=2`
- **WHEN** o status é lido
- **THEN** `app.restarts` é 2 e `app.startedAt` é o início do processo atual, igual em leituras seguidas; com o `systemctl` falhando ou `LoadState=not-found`, `app` é `null`

### Requirement: Server Alerts In Notifications

Com o estado do servidor ativo, o app SHALL criar uma notificação `server_alert` para cada commit cuja implantação falhou, uma por dia enquanto o backup estiver atrasado, uma por dia enquanto o disco estiver com 90% ou mais, e uma por processo do app iniciado por reinício automático. A checagem SHALL rodar na inicialização e a cada 5 minutos, exceto com `FACULDOUG_SERVER_WATCH=off`, e um erro numa checagem MUST NOT derrubar o processo. `GET /api/server/status` MUST NOT criar notificação (`design.md` §3, §4).

#### Scenario: Deploy falhou

- **GIVEN** `deploy.state` `failed` com `failedSha` X e `step` `build`
- **WHEN** a checagem roda duas vezes
- **THEN** existe uma única notificação "Atualização automática falhou", com o corpo "O commit <sha curto> falhou em build. O servidor tentou voltar para a versão anterior." e a chave `deploy:X`

#### Scenario: Implantação interrompida

- **GIVEN** `deploy.state` `failed` com `step` `interrupted`
- **WHEN** a checagem roda
- **THEN** o corpo é "A atualização para o commit <sha curto> foi interrompida. O servidor tentou voltar para a versão anterior."

#### Scenario: Backup atrasado

- **GIVEN** `backup.stale` `true`
- **WHEN** a checagem roda várias vezes no mesmo dia
- **THEN** existe uma única notificação "Backup do banco atrasado" naquele dia

#### Scenario: Disco quase cheio

- **GIVEN** o disco com 91% usados
- **WHEN** a checagem roda várias vezes no mesmo dia
- **THEN** existe uma única notificação "Disco do servidor quase cheio" naquele dia; com 89%, nenhuma

#### Scenario: App reiniciou sozinho

- **GIVEN** `app.restarts` igual a 1
- **WHEN** a checagem roda várias vezes
- **THEN** existe uma única notificação "O app reiniciou sozinho" para aquele processo, com a chave `restart:<startedAt em segundos>`; com `restarts` 0, nenhuma

#### Scenario: Checagem com erro

- **GIVEN** uma checagem que lança
- **WHEN** o vigia roda
- **THEN** o processo segue, o log tem `server_watch_error` sem caminho e a checagem seguinte roda

#### Scenario: Sem estado ativo

- **GIVEN** o servidor em modo local, ou com `FACULDOUG_SERVER_WATCH=off`
- **WHEN** ele inicia
- **THEN** nenhum timer de checagem é criado

### Requirement: Server Section In Settings

Configurações SHALL mostrar a seção "Servidor" só quando `GET /api/server/status` devolver `enabled: true`, com uma linha para cada parte não nula: atualização automática, último backup, carga da CPU, RAM, disco e reinícios automáticos (`design.md` §5).

#### Scenario: VPS saudável

- **GIVEN** o status com deploy `ok`, um backup de hoje e recursos
- **WHEN** o aluno abre Configurações
- **THEN** a seção "Servidor" mostra "Em dia", a data do backup, a carga, a RAM e o disco

#### Scenario: Falha visível

- **GIVEN** o status com deploy `failed`
- **WHEN** o aluno abre Configurações
- **THEN** a linha da atualização mostra o passo, o commit curto e a hora, e o sino tem a notificação "Atualização automática falhou"

#### Scenario: Modo local

- **GIVEN** o status `{ enabled: false }`
- **WHEN** o aluno abre Configurações
- **THEN** não existe `[data-settings-section="server"]`

### Requirement: Readable Deploy State

A unidade `faculdoug-deploy.service` SHALL usar `StateDirectoryMode=0755`, e o auto-deploy SHALL gravar `state.json` com modo `0644`, para o app, que roda como outro usuário, conseguir ler o estado (`design.md` §6).

#### Scenario: Arquivo legível

- **WHEN** `writeStateFile` grava o estado
- **THEN** o arquivo temporário é criado com `mode: 0o644`

#### Scenario: Pasta legível

- **WHEN** a unidade `faculdoug-deploy.service` é lida
- **THEN** `StateDirectoryMode` é `0755`

### Requirement: Server Status Documentation

O guia de configuração SHALL dizer, na subseção "Atualização automática", que Configurações mostra a seção "Servidor" e que o sino avisa quando uma atualização falha, o backup atrasa, o disco passa de 90% ou o app reinicia sozinho (`design.md` §7).

#### Scenario: Parágrafo presente

- **WHEN** o guia é lido
- **THEN** a subseção "Atualização automática" cita a seção "Servidor", o aviso no sino, o disco e o reinício automático
