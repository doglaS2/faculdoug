# Design: add-server-status

## 1. Ativação

- Três variáveis novas em `loadConfig` (`apps/server/src/config.ts`):
  - `FACULDOUG_DEPLOY_STATE` vira `deployStateFile: string | null` (caminho do `state.json` do auto-deploy);
  - `FACULDOUG_BACKUP_DIR` vira `backupDir: string | null`, a mesma variável que o `backup.ts` já usa;
  - `FACULDOUG_SYSTEMD_UNIT` vira `systemdUnit: string | null`, o nome da unidade do próprio app (`faculdoug`). Só aceita `^[A-Za-z0-9][A-Za-z0-9@._-]*$` (nunca começa com `-`, para não virar opção do `systemctl`); outro valor faz `loadConfig` lançar "FACULDOUG_SYSTEMD_UNIT inválida", sem o valor na mensagem.
- `FACULDOUG_SERVER_WATCH=off` vira `serverWatch: false` (default `true`). Só o `global-setup.ts` do E2E usa: o vigia (§4) não liga, e nenhum aviso depende do disco da máquina que roda a suíte.
- O estado do servidor fica **ativo** quando pelo menos uma das três primeiras está definida. Sem nenhuma, `GET /api/server/status` responde `{ enabled: false }` e nada mais roda.
- A ativação não depende de `FACULDOUG_PUBLIC_ORIGIN`. O E2E já define essa variável para a suíte inteira (`global-setup.ts:90`), e assim cada parte pode ser testada sozinha.
- `deploy/vps/faculdoug.service` acrescenta, na linha `Environment=`, `FACULDOUG_DEPLOY_STATE=/var/lib/faculdoug-deploy/state.json FACULDOUG_BACKUP_DIR=/var/lib/faculdoug-backup FACULDOUG_SYSTEMD_UNIT=faculdoug`.

## 2. Leitura (`apps/server/src/server-status.ts`)

Um módulo com dependências injetáveis (`readFile`, `readdir`, `stat`, `statfs`, `loadavg`, `cpus`, `totalmem`, `freemem`, `exec`, `now` e `startedAt`), para ser testado sem disco nem sistema reais. Cada leitura acontece a cada chamada, sem cache.

### 2.1 Atualização automática

Com `deployStateFile` definido, lê o JSON e mapeia:

| Arquivo | `deploy.state` |
|---|---|
| ausente, ilegível, ou JSON sem `at` em texto | `unknown` |
| `inProgress` não nulo | `deploying` |
| `failedSha` em texto (40 ou 64 hex) | `failed` |
| o resto | `ok` |

Devolve `{ state, failedSha, step, at }`. Os três últimos ficam `null` quando não se aplicam. O parser é próprio, porque o servidor não importa `deploy/vps/auto-deploy.ts`, e aceita campos a mais. Sem `deployStateFile`, `deploy` é `null`.

`unknown` cobre também o arquivo que ainda não existe: o auto-deploy só grava o estado na primeira implantação.

### 2.2 Backup

Com `backupDir` definido:

- lista os arquivos `faculdoug-YYYY-MM-DD.db` (o mesmo padrão do `backup.ts`) e pega o `mtime` mais recente;
- `lastAt` é esse `mtime` em ISO, ou `null` sem nenhum arquivo;
- `stale` é `true` quando `lastAt` é `null` ou tem mais de 26 horas. São 24 horas do timer, mais uma margem para o `Persistent=true` e a duração do backup;
- pasta ausente ou ilegível dá `lastAt: null` e `stale: true`.

Sem `backupDir`, `backup` é `null`.

### 2.3 Recursos

- **Carga:** `cpuPercent = round(min(100, loadavg()[0] / cpus().length * 100))`, a carga do último minuto em relação aos núcleos, e `cores = cpus().length`. É carga, não uso de CPU: inclui espera de disco e sobe durante o build de uma implantação. Por isso a tela chama de "Carga".
- **RAM:** `memTotal = totalmem()` e `memUsed = totalmem() - freemem()`, em bytes.
- **Disco:** `statfs(dataDir)`, na mesma conta do `df`: `diskUsed = (blocks - bfree) * bsize` e `diskTotal = diskUsed + bavail * bsize`, em bytes. Os blocos reservados para o root ficam fora dos dois, e o percentual bate com o `Use%` do `df`. Conferido na VM em 04/12/2026: `statfsSync('/')` e `df -B1 /` deram os mesmos números. `diskTotal` 0 vira `resources: null`. Mede o disco onde fica o banco.
- Erro em qualquer leitura devolve `resources: null`, sem derrubar a rota.
- A rota e o vigia fazem as leituras de §2.1 a §2.4 em paralelo (`Promise.all`), todas assíncronas.

### 2.4 Reinícios automáticos

Com `systemdUnit` definido:

- roda `/usr/bin/systemctl show <unidade> --property=NRestarts --property=LoadState` com `execFile` assíncrono (`promisify`), sem shell, com `timeout: 5000` e `maxBuffer` de 64 KB, e lê `NRestarts=<n>` e `LoadState=<estado>`;
- `LoadState` diferente de `loaded` dá `app: null`. Unidade inexistente sai com código 0 e `NRestarts=0`, mas `LoadState=not-found` (conferido na VM), e sem essa checagem um nome errado mostraria "Nenhum" para sempre;
- conferido na VM em 04/12/2026 de dentro de um sandbox igual ao da unidade (`systemd-run` com `--uid=faculdoug-app`, `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `MemoryMax=700M`): a saída foi `NRestarts=0` e `LoadState=loaded`;
- `restarts` é esse número. No systemd, ele conta os reinícios automáticos (`Restart=on-failure`) e **volta a 0 em todo início manual**, incluindo o `systemctl restart` do deploy. Conferi na VM em 04/12/2026 com uma unidade de teste: três falhas deram `NRestarts=3`, e um `restart` manual voltou para 0. O `faculdoug-app` lê esse valor sem `sudo`;
- `startedAt` é o início do processo atual, calculado **uma vez** na inicialização do servidor (`Date.now() - process.uptime() * 1000`) e guardado no contexto. Toda leitura usa o mesmo valor, então a chave de dedupe do aviso de reinício (§4) não oscila entre checagens;
- falha do `systemctl`, timeout ou saída sem `NRestarts` devolve `app: null`.

Sem `systemdUnit`, `app` é `null`.

### 2.5 Contrato (`packages/core/src/api-types.ts`)

```ts
export type DeployState = 'ok' | 'deploying' | 'failed' | 'unknown';
export type ServerStatus =
  | { enabled: false }
  | {
      enabled: true;
      deploy: { state: DeployState; failedSha: string | null; step: string | null; at: string | null } | null;
      backup: { lastAt: string | null; stale: boolean } | null;
      resources: {
        cpuPercent: number; cores: number;
        memUsed: number; memTotal: number;
        diskUsed: number; diskTotal: number;
      } | null;
      app: { restarts: number; startedAt: string } | null;
    };
```

## 3. Rota

- `GET /api/server/status`, em `apps/server/src/routes/server.ts`, registrada em `app.ts` como as outras.
- Passa pelo `securityMiddleware` de sempre: host aceito e `X-Faculdoug: 1`.
- Só lê e devolve. Não grava nada.
- Nunca devolve caminho de arquivo, mensagem de erro do sistema ou conteúdo de `/etc/faculdoug/env`.

## 4. Avisos no sino

- **Função `checkServerAlerts(db, status, now)`:** recebe o `ServerStatus` e insere com `insertNotification`, que já ignora a chave repetida.
- **Regras** em `packages/core/src/domain/notification-rules.ts`, `kind: 'server_alert'`, `url: '/app/configuracoes'` e `course_id: null`:
  - **deploy falhou** (`deploy.state === 'failed'`):
    - título "Atualização automática falhou";
    - corpo "O commit <sha curto> falhou em <passo>. O servidor tentou voltar para a versão anterior.", e para o passo `interrupted`, "A atualização para o commit <sha curto> foi interrompida. O servidor tentou voltar para a versão anterior.";
    - `dedupe_key: deploy:<failedSha>`.
  - **backup atrasado** (`backup.stale`):
    - título "Backup do banco atrasado";
    - corpo "O último backup é de <dd/MM 'às' HH:mm>." com `formatTz`, ou "Nenhum backup encontrado." quando `lastAt` é `null`;
    - `dedupe_key: backup:<yyyy-MM-dd de now em formatTz>`.
  - **disco quase cheio** (`resources` não nulo e `diskUsed / diskTotal >= 0.9`):
    - título "Disco do servidor quase cheio";
    - corpo "O disco está com <N>% usados (<usado> de <total>).", com `N` arredondado e `formatBytes` (§5);
    - `dedupe_key: disk:<yyyy-MM-dd de now em formatTz>`.
  - **app reiniciou sozinho** (`app` não nulo e `app.restarts > 0`):
    - título "O app reiniciou sozinho";
    - corpo "O faculdoug parou e o servidor o reiniciou sozinho às <dd/MM 'às' HH:mm de startedAt>. Isso já aconteceu <n> vez(es) desde o último início manual. Uma causa comum é falta de memória.";
    - `dedupe_key: restart:<startedAt em segundos>`: um aviso por processo novo.
- **Quando roda:**
  - num vigia com `start()`/`stop()`, criado em `context.ts` (`ctx.serverWatch`) e ligado em `main.ts` junto com `ctx.scheduler.start()` (`main.ts:100-101`). Com o estado ativo e `serverWatch` ligado, `start()` roda uma checagem logo na inicialização e depois uma a cada 5 minutos. Com o estado inativo ou `FACULDOUG_SERVER_WATCH=off`, `start()` não cria timer. O encerramento em `main.ts:110-111` chama `stop()`, que limpa os timers. Cada checagem roda dentro de `try/catch`: um erro só loga `server_watch_error` com o nome do erro, sem caminho nem mensagem do sistema, e o próximo ciclo segue. Uma flag impede duas checagens ao mesmo tempo. A checagem usa o `ctx.db` do momento; durante `DELETE /api/session` (`context.ts:184-216`) ela pula o ciclo se o banco estiver fechado.
  Assim o aviso aparece em até 5 minutos, mesmo sem ninguém abrir Configurações. A rota não cria avisos.
- **Web:** `NotificationsPage.tsx` ganha o estilo de `server_alert`, com ícone e cor de alerta dos tokens atuais. O sino, o toaster e a lista já tratam qualquer `kind`.

## 5. Seção "Servidor" em Configurações

- `apps/web/src/components/app/settings/ServerSection.tsx`, depois de `GoogleSection` em `SettingsPage.tsx`, com o padrão das outras seções:

  ```tsx
  <section aria-labelledby="sec-server" data-settings-section="server" className="glass-surface ... rounded-[14px] p-6">
  ```

  O título é "Servidor".
- **Dados:** hook `useServerStatus` em `lib/queries.ts`, com polling de 60 s, e `getServerStatus` em `lib/api.ts`.
- **Com `enabled: false`,** a seção não renderiza nada.
- **Linhas**, cada uma com `data-server-row="deploy|backup|cpu|ram|disk|restarts"`, e só as partes não nulas:
  - **Atualização automática:**
    - `ok`: "Em dia";
    - `deploying`: "Implantando";
    - `failed`: "Falhou em <passo> no commit <sha curto>, <dd/MM às HH:mm>.";
    - `unknown`: "Sem registro ainda".
  - **Último backup:** "<dd/MM às HH:mm>" ou "Nenhum". Com `stale`, a linha ganha o tom de alerta e o texto "atrasado".
  - **Carga:** "<cpuPercent>% de <cores> núcleos".
  - **RAM:** "<usado> de <total>".
  - **Disco:** "<usado> de <total>", com o tom de alerta a partir de 90%.
  - **Reinícios automáticos:** "Nenhum desde o último início manual" ou "<n> desde o último início manual", com o tom de alerta quando `n > 0`.

  Usado e total usam `formatBytes`. Hoje ele existe em `apps/web/src/lib/submission.ts:13` e devolve bytes, KB e MB com vírgula (`submission.test.ts:54-57`). Ele passa para `packages/core/src/domain/bytes.ts`, com o mesmo comportamento até MB e uma faixa nova a partir de 1024 MB: GB com uma casa e vírgula ("5,1 GB"). `submission.ts` reexporta do core, e os testes atuais continuam iguais e verdes. As datas usam o `formatTz` do core, que a web já usa, no padrão `dd/MM 'às' HH:mm`. Os textos da seção são puros, em `lib/server-status.ts`, e têm teste. Os bytes usam `formatBytes` de `packages/core/src/domain/bytes.ts`.
- O visual usa só os tokens e componentes atuais. Contraste é conferido pelo axe.

## 6. Leitura do estado do deploy pelo app

- `deploy/vps/faculdoug-deploy.service`: `StateDirectoryMode=0700` vira `0755`.
- `deploy/vps/auto-deploy.ts`: `writeStateFile` grava com `mode: 0o644`. O `rename` mantém o modo do temporário, e o `UMask` padrão do systemd (`0022`) não o reduz.
- **Conteúdo exposto a outros usuários da VM:** hashes de commit, nome de passo e datas. Nenhum segredo. A VM só tem os usuários `faculdoug` e `faculdoug-app`.
- O resto do contrato do auto-deploy não muda.

## 7. Guia

Na seção "Rodar numa VPS (opcional)", subseção "Atualização automática", um parágrafo novo diz que, com as variáveis da unidade, Configurações mostra a seção "Servidor" e o sino avisa quando uma atualização falha, o backup atrasa, o disco passa de 90% ou o app reinicia sozinho.

## 8. Segurança

- A rota fica atrás da mesma fronteira do resto da API: a rede Tailscale, o host aceito e o header.
- Ela expõe uso de recursos, hashes de commit e datas. Nada disso é segredo para quem já acessa o app inteiro.
- Os caminhos e o nome da unidade vêm só do ambiente, nunca da requisição. O nome da unidade é validado em `loadConfig` e vai ao `systemctl` por `execFile`, sem shell. `systemctl show` é só leitura e não precisa de `sudo`.

## 9. Falhas

| Situação | Comportamento |
|---|---|
| `state.json` ausente | `deploy.state: unknown`, sem aviso |
| `state.json` corrompido | `unknown`, sem aviso |
| `state.json` ilegível por permissão (unidade antiga) | `unknown`, sem aviso; a S1.O troca a unidade |
| Pasta de backup vazia ou ausente | `stale: true`, um aviso por dia |
| `statfs` falha | `resources: null`, a seção esconde carga, RAM e disco, sem aviso de disco |
| `systemctl` falha ou demora mais de 5 s | `app: null`, sem aviso de reinício |
| App reinicia sozinho várias vezes | um aviso por processo novo; o corpo traz a contagem |
| Deploy reinicia o app | `NRestarts` volta a 0, sem aviso |
| App em crash-loop até o `StartLimit` do systemd | cada processo que chega a subir avisa na checagem da inicialização; se o systemd desistir, o app fica parado e não há quem avise. Você percebe porque a página não abre |
| Unidade com nome errado | `LoadState` não é `loaded`, `app: null`, a linha some |
| Checagem do vigia lança | loga `server_watch_error`, o processo segue, o próximo ciclo roda |
| Mesmo commit com falha em vários ciclos | um aviso só (`deploy:<sha>`) |

## 10. Testes

- **`apps/server/src/server-status.test.ts`,** com dependências falsas:
  - o mapeamento do §2.1, linha a linha;
  - o backup com arquivos de datas diferentes, que pega o `mtime` mais novo e ignora nomes fora do padrão;
  - `stale` com 25 h e com 27 h, pasta vazia e pasta ausente;
  - os recursos, com `cpuPercent` limitado a 100, e `resources: null` quando o `statfs` lança;
  - `app` com `NRestarts=0` e `NRestarts=2`, os argumentos exatos do `systemctl` sem shell, `app: null` quando ele falha, quando a saída não tem `NRestarts` e quando `LoadState=not-found`;
  - `startedAt` igual em duas leituras seguidas, mesmo com `now` avançando;
  - disco: com `bfree` diferente de `bavail`, `diskUsed` e `diskTotal` na conta do `df`, e `diskTotal` 0 dando `resources: null`;
  - sem as três variáveis, `{ enabled: false }`.
- **`config.test.ts`:** as três variáveis novas, `null` quando ausentes, `FACULDOUG_SYSTEMD_UNIT="faculdoug; rm"` e `"-x"` lançam sem o valor na mensagem, e `FACULDOUG_SERVER_WATCH=off` dá `serverWatch: false`.
- **Teste da rota**, no padrão de `app.test.ts`:
  - `GET /api/server/status` sem `X-Faculdoug` dá 403;
  - com o estado inativo, `{ enabled: false }`;
  - com pastas temporárias, o JSON do §2.5, sem caminho de arquivo na resposta, incluindo um `state.json` com `failedSha` (`deploy.state: failed`);
  - a rota não cria notificação.
- **Teste das regras de notificação** (`packages/core/src/domain/notification-rules.test.ts`, novo):
  - os dois textos de deploy, para um passo comum e para `interrupted`;
  - os dois textos de backup;
  - o texto de disco com 91% e nenhum aviso com 89%;
  - o texto de reinício e a chave `restart:<segundos>`;
  - as chaves de dedupe.
- **`checkServerAlerts`:** dois ciclos com o mesmo `failedSha` geram uma notificação, e o backup atrasado gera uma por dia.
- **Vigia:** com o estado inativo, `start()` não cria timer; com `serverWatch: false`, também não cria; com o ativo, a primeira checagem roda na inicialização e as seguintes a cada 5 minutos (relógio falso); uma checagem que lança não derruba o processo e a seguinte roda; duas checagens não se sobrepõem; `stop()` limpa os timers.
- **`bytes.test.ts`** (core): os casos atuais de `submission.test.ts` (bytes, KB, MB) e GB com uma casa a partir de 1024 MB; `submission.test.ts` continua passando sem mudança.
- **`lib/server-status.test.ts`:** o texto de cada `deploy.state`, da linha de reinícios e o tom de alerta do disco a partir de 90%.
- **`scripts/deploy.test.ts`:**
  - `faculdoug.service` com as três variáveis novas na linha `Environment=`;
  - `faculdoug-deploy.service` com `StateDirectoryMode=0755`.
- **`scripts/auto-deploy.test.ts`:** `writeStateFile` grava com `mode: 0o644`.
- **`scripts/guia.test.ts`:** o parágrafo novo existe.
- **E2E (`apps/web/e2e/server-status.spec.ts`):**
  - o `global-setup.ts` cria uma pasta temporária com `deploy/state.json` (estado `ok`) e `backup/faculdoug-<hoje>.db`, e passa `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` e `FACULDOUG_SERVER_WATCH=off` ao servidor, sem `FACULDOUG_SYSTEMD_UNIT` (o E2E não roda sob systemd). Sem vigia, nenhum aviso entra no banco compartilhado. O spec não afirma o tom da linha de disco, que depende da máquina;
  - o spec confere a seção "Servidor" com as linhas de atualização, backup, carga, RAM e disco, e sem a de reinícios;
  - roda o axe com contraste ligado;
  - salva screenshots nos dois temas.
  - o estado fica `ok` com backup de hoje durante toda a suíte, então nenhum aviso entra no banco compartilhado e as contagens do sino nos outros specs não mudam. O caso `failed` fica no teste da rota e no do formatador;
  - os outros specs que tiram screenshot de Configurações (`settings.spec.ts`, `journey.spec.ts` e os demais que abrem `/app/configuracoes`) passam a mostrar a seção. Atualize só os screenshots que mudarem.

## 11. Etapa e entrega

- Etapa única **S1** na branch `server-status`, a partir da `dev`, com PR para a `dev`.
- **S1.O (operação)**, com o aprovador, depois que a `dev` for para a `main` e o auto-deploy implantar:
  1. copiar `faculdoug.service` e `faculdoug-deploy.service` para `/etc/systemd/system`, rodar `sudo systemctl daemon-reload`, `sudo chmod 0755 /var/lib/faculdoug-deploy` e, se o arquivo existir, `sudo chmod 0644 /var/lib/faculdoug-deploy/state.json` (um estado gravado antes desta change tem `0600`);
  2. `sudo systemctl restart faculdoug`;
  3. conferir `sudo -u faculdoug-app test -r /var/lib/faculdoug-deploy` e, se existir, a leitura do `state.json` como `faculdoug-app`; abrir Configurações pelo iPhone e conferir a seção "Servidor": a linha da atualização mostra "Em dia", "Falhou..." ou, só se o arquivo não existir, "Sem registro ainda";
  4. conferir na VM que a RAM mostrada bate com a coluna `available` de `free -m`, que o disco bate com `df -h /`, e que a linha de reinícios aparece com "Nenhum desde o último início manual". Se a linha de reinícios não aparecer, é `PARKED` com a saída de `systemctl show faculdoug --property=NRestarts --property=LoadState`.
