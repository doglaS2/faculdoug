# Change: Estado do servidor no app (VPS)

## Why

Na VPS, duas rotinas rodam fora do app e falham em silêncio. Hoje uma falha só aparece quando alguém entra na VM por SSH e lê o journal:

- **Atualização automática** (`faculdoug-deploy`, change `add-vps-auto-deploy`): quando uma implantação falha, o script volta ao commit anterior e grava `failedSha` e `step` em `/var/lib/faculdoug-deploy/state.json` (`deploy/vps/auto-deploy.ts:206-216`). O app não lê esse arquivo.
- **Backup diário** (`faculdoug-backup.timer`): grava `faculdoug-<data>.db` em `/var/lib/faculdoug-backup` e mantém os 7 mais recentes (`apps/server/src/backup.ts:19-42`). Se ele parar, ninguém percebe.

O aprovador também quer ver o uso de CPU, RAM e disco da VPS sem abrir um terminal. Ele perguntou se o widget do Tailscale no iPhone mostra isso. Não mostra: o widget do Tailscale só liga e desliga a conexão e troca o exit node, e não aceita dados de fora. O lugar natural para isso é o próprio app, que ele já abre pelo iPhone e pelo PC.

## What Changes

- **Rota nova `GET /api/server/status`:** devolve o estado da atualização automática, a data do último backup, os reinícios automáticos do app e a carga, a RAM e o disco. Só fica ativa quando o servidor recebe `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` ou `FACULDOUG_SYSTEMD_UNIT`, que só a unidade da VPS define. No computador do aluno, nada muda.
- **Seção "Servidor" em Configurações:** aparece só quando a rota está ativa e mostra:
  - a atualização automática: em dia, implantando, ou falhou (com o commit, o passo e a hora);
  - o último backup;
  - carga da CPU, RAM e disco;
  - quantas vezes o app reiniciou sozinho desde o último início manual.
- **Aviso no sino:** uma notificação nova (`server_alert`) quando:
  - uma implantação falha, uma vez por commit, em até 5 minutos;
  - o último backup tem mais de 26 horas, ou não existe nenhum, uma vez por dia;
  - o disco passa de 90%, uma vez por dia;
  - o app reiniciou sozinho, por exemplo por falta de memória, uma vez por reinício. O systemd conta esses reinícios em `NRestarts` e zera o contador em todo início manual, inclusive no do deploy.
- **Permissão de leitura:** o app roda como `faculdoug-app` e hoje não consegue ler `/var/lib/faculdoug-deploy`, que tem modo `0700` e pertence ao usuário `faculdoug`. A pasta passa a `0755` e o `state.json` passa a `0644`. O arquivo só tem hashes de commit, nomes de passo e datas.
- **Unidade do app:** passa a definir `FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` e `FACULDOUG_SYSTEMD_UNIT`.
- **Guia:** a seção da VPS cita a seção "Servidor" e o aviso no sino.

## Non-Goals

- **Widget no iPhone:** nem o do Tailscale nem um widget próprio.
- **Alerta de CPU ou de RAM baixa:** a carga sobe em todo build e sincronização, e o Linux usa a RAM livre como cache; os dois dariam alarme falso. A falta de memória de verdade aparece como reinício automático, que tem aviso.
- **Histórico ou gráfico de uso.**
- **Aviso fora do app** (push, e-mail, Telegram).
- **Mostrar o commit em execução** quando não houve falha.
- **Mudar a faixa do topo ou a pill de sincronização:** elas continuam cuidando só da sincronização.
- **Modo local:** sem as variáveis novas, a rota responde `{ enabled: false }` e a seção não aparece.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `deploy/vps/auto-deploy.ts:8-13` define `State` com `failedSha`, `step`, `at` e `inProgress` | VERIFIED | o app lê esses campos |
| `deploy/vps/auto-deploy.ts:104` grava o estado com `mode: 0o600` | VERIFIED | precisa passar a `0o644` |
| VM: `/var/lib/faculdoug-deploy` é `drwx------ faculdoug`, e `/var/lib/faculdoug-backup` é `drwx------ faculdoug-app` | verificado na VM em 04/12/2026 | o app já lê os backups; o estado do deploy precisa de leitura para outros |
| `deploy/vps/faculdoug.service` roda como `faculdoug-app` com `ProtectSystem=strict` | VERIFIED | leitura fora das pastas próprias continua permitida |
| `apps/server/src/backup.ts:19-42` nomeia `faculdoug-<yyyy-MM-dd>.db` e guarda 7 | VERIFIED | a data do último backup sai do `mtime` do arquivo mais novo |
| `packages/core/src/db/repositories/notifications.ts:21` faz `insertNotification` com `ON CONFLICT(dedupe_key) DO NOTHING` | VERIFIED | a deduplicação por commit e por dia usa a chave |
| `packages/core/src/domain/notification-rules.ts:98-111` monta `sync_error` com `formatTz` | VERIFIED | `server_alert` segue o mesmo padrão |
| `apps/web/src/routes/app/SettingsPage.tsx:641-654` lista as seções | VERIFIED | a seção nova entra depois de `GoogleSection` |
| `apps/web/src/routes/app/NotificationsPage.tsx:24-53` define o estilo por `kind` | VERIFIED | o kind novo precisa de estilo |
| `apps/web/e2e/support/global-setup.ts:75-95` define o ambiente do servidor do E2E | VERIFIED | o E2E aponta as variáveis novas para uma pasta temporária |
| `config.ts` não tem uma flag de modo VPS; a web só recebe `connectMode` | VERIFIED | a ativação usa variáveis próprias, não `FACULDOUG_PUBLIC_ORIGIN` |
| Widget do Tailscale no iOS: liga e desliga a conexão e troca o exit node | notas de versão e página da App Store | não serve para métricas |
| VM: `statfsSync('/')` e `df -B1 /` dão os mesmos números com `used = (blocks - bfree) * bsize` | verificado na VM em 04/12/2026 | o percentual do disco bate com o `df` |
| VM: unidade de teste com `Restart=on-failure`: três falhas deram `NRestarts=3`, e um `systemctl restart` manual voltou para 0; `faculdoug-app` lê `NRestarts` e `LoadState` de `faculdoug` sem `sudo`, também dentro de um sandbox igual ao da unidade; unidade inexistente dá `LoadState=not-found` | verificado na VM em 04/12/2026 | o aviso de reinício não dispara com o restart do deploy |
| `os.freemem()` no Linux devolve `MemAvailable` | verificado na VM em 04/12/2026 (524052 kB nos dois) | a RAM usada é `totalmem - freemem` |

## Impact

- **Specs:** nova capability `server-status`. O requirement de permissão de leitura do estado do auto-deploy também fica em `server-status`.
- **Código:**
  - `packages/core`: `api-types.ts`, `domain/notification-rules.ts` e `domain/bytes.ts` (o `formatBytes` sai de `apps/web/src/lib/submission.ts` e ganha a faixa de GB);
  - `apps/server`: `config.ts`, `server-status.ts` (novo), `routes/server.ts` (novo), `app.ts`, `context.ts` e `main.ts`;
  - `apps/web`: `lib/api.ts`, `lib/queries.ts`, `components/app/settings/ServerSection.tsx` (novo), `SettingsPage.tsx` e `NotificationsPage.tsx`;
  - `deploy/vps`: `auto-deploy.ts`, `faculdoug.service` e `faculdoug-deploy.service`;
  - testes e `docs/guia-de-configuracao.md`.
- **Banco:** nenhuma migration. `notifications.kind` já é texto livre.
- **Operação:** depois do merge na `main`, o auto-deploy atualiza o código sozinho. As unidades mudadas precisam ser copiadas à mão, com `daemon-reload`, e o app reiniciado.
