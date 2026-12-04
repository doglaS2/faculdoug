# Design: add-vps-hosting

As regras de `build-faculdoug-app/design.md` (§6.10, §7.2, §7.3, §10, §14, §16) e de `add-google-workspace-integration/design.md` (§5, §14, §15) continuam valendo, exceto onde esta change diz o contrário. Sem as configurações novas, nada muda no modo local.

## 1. Topologia

```text
iPhone / PC (Tailscale) --HTTPS--> tailscale serve (VM) --HTTP--> 127.0.0.1:4317 (faculdoug)
faculdoug --Moodle--> 127.0.0.1:1056 (proxy HTTP do tailscaled) --> exit node no iPhone --> moodle.unipampa.edu.br
faculdoug --GURI, Google--> internet, direto pela Azure
```

- O servidor continua escutando só em `127.0.0.1` (`main.ts:58`). Nenhuma porta do app é aberta no NSG da Azure.
- O `tailscaled` roda em modo userspace (`--tun=userspace-networking --socks5-server=127.0.0.1:1055 --outbound-http-proxy-listen=127.0.0.1:1056`). Nesse modo, o exit node só vale para o tráfego que passa pelos proxies, e não para o resto da VM.
- `tailscale serve --bg --https=443 http://127.0.0.1:4317` publica o app em `https://<máquina>.<tailnet>.ts.net`, com certificado válido, só dentro da rede Tailscale. Isso pede que o aluno ative MagicDNS e HTTPS Certificates no painel do Tailscale.
- **Fronteira de acesso:** quem está na rede Tailscale do aluno acessa o app. O app não ganha login próprio. O README diz isso com todas as letras e recomenda não compartilhar a máquina na rede Tailscale.

Alternativas descartadas:
- **Abrir uma porta pública com login no app:** aumenta a superfície de ataque e exige autenticação, limite de tentativas e TLS próprio.
- **Escutar no IP da rede Tailscale:** no modo userspace não existe interface de rede da Tailscale. Além disso, o certificado HTTPS só vem pelo `tailscale serve`.
- **Exit node para a VM inteira (Tailscale em modo kernel):** GURI e Google também passariam pelo iPhone e parariam junto com ele.

## 2. Configuração (`apps/server/src/config.ts`)

`Config` ganha três campos:

| Variável | Campo | Valor aceito | Sem a variável |
|---|---|---|---|
| `FACULDOUG_PUBLIC_ORIGIN` | `publicOrigin: string \| null` | uma origem `https://<host>` (ou `https://<host>:<porta>`), sem caminho, query nem fragmento | `null` |
| `MOODLE_PROXY_URL` | `moodleProxyUrl: string \| null` | uma URL `http://<host>:<porta>`, sem credenciais, caminho, query nem fragmento | `null` |
| `FACULDOUG_CREDENTIALS_KEY_FILE` | `credentialsKeyFile: string \| null` | caminho de arquivo | `null` |

- `FACULDOUG_CREDENTIALS` passa a aceitar `file`: `credentials: 'keyring' | 'memory' | 'file'`.
- `loadConfig` lança `Error('FACULDOUG_PUBLIC_ORIGIN inválida')` ou `Error('MOODLE_PROXY_URL inválida')` quando o valor existe e não segue a regra. Vale o mesmo para `FACULDOUG_CREDENTIALS=file` sem `FACULDOUG_CREDENTIALS_KEY_FILE`, com `Error('FACULDOUG_CREDENTIALS_KEY_FILE ausente')`. O processo não sobe com uma configuração errada, e a mensagem nunca inclui o valor recebido.
- `publicOrigin` é guardada normalizada por `new URL(v).origin`.

## 3. Host e Origin (`security.ts`)

- `allowedHosts(port, publicOrigin)` devolve os dois hosts locais de hoje e, com `publicOrigin`, também `new URL(publicOrigin).host`.
- `allowedOrigins(config)` devolve as origens de hoje e, com `publicOrigin`, também `publicOrigin`.
- `securityMiddleware` recebe `Pick<Config, 'port' | 'nodeEnv' | 'publicOrigin'>`. O resto da regra de §7.2 não muda: `X-Faculdoug: 1` em `/api/*`, `Origin` aceito em requisição mutante e nenhum header CORS.
- `isFaculdougRunning` e a URL impressa no início continuam em `127.0.0.1`.

## 4. Proxy do Moodle

- `FetchHttpClientOptions` (`packages/core/src/http/fetch-client.ts`) ganha `fetch?: typeof globalThis.fetch`, com default no `fetch` global. O core continua sem `node:*`.
- `apps/server/src/moodle-proxy.ts` (novo) exporta `proxiedFetch(proxyUrl): typeof fetch`. Ele usa o `fetch` e o `ProxyAgent` do pacote `undici`, com `dispatcher: new ProxyAgent(proxyUrl)`. Usa os dois do pacote, e não o `fetch` global com um `dispatcher` de outra versão.
- **`FormData`:** o `fetch` do pacote `undici` não reconhece o `FormData` global do Node, que é de outra cópia do undici. O upload de entrega (`packages/core/src/moodle/submission.ts:148`) usa o `FormData` global. Por isso, quando `body instanceof globalThis.FormData`, o `proxiedFetch` serializa o corpo com `new Response(body)` (global). Depois envia os bytes de `arrayBuffer()`, com o `content-type` dessa `Response`, que leva o boundary. Os outros tipos de corpo (`URLSearchParams`, `string`, `Uint8Array`, `Blob`) passam direto.
- `createContext` (`context.ts:123`): com `config.moodleProxyUrl`, o contexto cria **uma vez** `const moodleFetch = proxiedFetch(url)`. A fábrica padrão de `MoodleClient` passa a usar `http: withThrottle(createFetchHttpClient({ userAgent, fetch: moodleFetch }), { minIntervalMs: 400 })`. Ela roda a cada login (`routes/session.ts:29`) e reusa o mesmo `ProxyAgent`. Sem a configuração, nada muda. `createMoodleClient` injetado pelos testes continua tendo precedência.
- O GURI, o Google e o `isFaculdougRunning` nunca usam o proxy.
- Com o proxy fora do ar (iPhone sem rede), o `fetch` falha e o erro vira `HttpTransportError('network')`, que já tem tratamento na sincronização. Um log `{ event: 'moodle_proxy_error' }` é gravado uma vez por sincronização com falha de rede no Moodle, sem a URL do proxy.

Alternativas descartadas:
- `NODE_USE_ENV_PROXY` com `HTTPS_PROXY`: vale para o processo inteiro, e `NO_PROXY` não expressa "só o Moodle".
- SOCKS5: o `undici` não fala SOCKS. O `tailscaled` já oferece o proxy HTTP com `CONNECT`, que foi o testado.

## 5. Cofre em arquivo

`apps/server/src/file-vault.ts` (novo):

```ts
export function fileEntryFactory(opts: { dir: string; keyFile: string }): (name: string) => KeyringEntry;
```

- Cada entrada é o arquivo `<dir>/<name>.enc`. Os nomes são `unipampa`, `google-client` e `google-token`, os mesmos do chaveiro. `dir` é `<dataDir>/credentials`, criado com modo `0700`.
- Formato: `v1:` seguido do base64 de `iv (12 bytes) || tag (16 bytes) || texto cifrado`, com AES-256-GCM de `node:crypto`. O AAD é o nome da entrada, então um arquivo trocado de nome não decifra.
- A chave tem 32 bytes, lidos de `keyFile` como 64 caracteres hexadecimais (espaços nas pontas são ignorados). A chave é lida a cada criação de entrada e nunca vai para log.
- `getPassword()`: arquivo inexistente devolve `null`. Chave ausente, chave inválida, formato desconhecido ou falha de decifragem **lançam**. A falha cai no caminho existente: `CredentialStore` e `KeyringSlot` passam para `memory`, e a tela mostra o aviso de chaveiro indisponível que já existe.
- `setPassword(v)`: grava `<name>.enc.tmp` com modo `0600`, faz `fsync` e renomeia sobre `<name>.enc`.
- `deletePassword()`: apaga o arquivo e devolve `true`. Arquivo inexistente devolve `false`.
- `CredentialStore` e `GoogleCredentialStore` aceitam o modo `'file'` e se comportam como em `'keyring'` (`configured === 'file'` segue os mesmos caminhos de `readOk` e `clear`). `createContext` passa `fileEntryFactory` quando `config.credentials === 'file'`. Os testes continuam injetando fábricas falsas.
- No systemd, a chave vem de `LoadCredential=faculdoug-key:/etc/faculdoug/credentials.key`, com `FACULDOUG_CREDENTIALS_KEY_FILE=%d/faculdoug-key`. O arquivo em `/etc/faculdoug` é `root:root 0600`, e o serviço só o lê pelo diretório de credenciais do systemd.
- O que isso protege: uma cópia do diretório de dados ou um backup do banco não expõe a senha sem a chave. O que não protege: quem tem root na VM lê a chave.

Alternativas descartadas:
- **Arquivo em texto puro com modo `0600`:** qualquer cópia do diretório de dados vazaria a senha.
- **`systemd-creds encrypt`:** é só leitura em tempo de execução, e o app regrava o token Google e a senha.

## 6. Conexão Google colando o endereço

Com `publicOrigin`, o fluxo de §5.2 G continua igual até o Google redirecionar o navegador para `http://127.0.0.1:<porta>/?code=...&state=...`. Num aparelho que não é a VM, essa página não abre, e o aluno copia o endereço da barra.

- `Loopback` (`loopback.ts`) ganha `deliver(params: CallbackParams): Promise<'ok' | 'consumed'>`:
  - usa a mesma trava `consumed` do listener e chama o mesmo `onCallback`;
  - quando o listener já consumiu, ou foi fechado por timeout, cancelamento ou `close()`, devolve `'consumed'` sem chamar nada;
  - **espera o `onCallback` terminar** (troca do código e adoção do token, com sucesso ou falha), fecha o listener e só então devolve `'ok'`. Assim, quando a rota responde, `GET /api/google/status` já mostra `connected` ou `connectError`. O front só consulta o status a cada 2 s enquanto `connecting` (`apps/web/src/lib/queries.ts:123-129`).
  - quem chama garante `state !== null || error !== null` antes, igual à regra do listener HTTP (`loopback.ts:60`).
- `GoogleAccount.deliverCallback(url: string): Promise<'ok' | 'no_connect' | 'invalid_url'>`. Ordem das checagens: primeiro, sem listener em andamento, devolve `no_connect` sem olhar a URL. Depois vêm as regras de `invalid_url`. Por último, `deliver`:
  - `invalid_url`: `url` não é uma URL, não tem protocolo `http:`, não tem host `127.0.0.1` ou `localhost`, não tem caminho `/`, a porta é diferente da do listener em andamento, ou a query não tem `state` nem `error`. Nesses casos `deliver` não é chamado, e a trava continua livre: o aluno pode colar de novo.
  - `no_connect`: não há listener em andamento, ou `deliver` devolveu `'consumed'`.
  - `ok`: o callback foi entregue. O resultado (conectado, `state_mismatch`, `access_denied` e os outros) aparece em `GET /api/google/status`, em `connected` e `connectError`, como hoje.
- Rota `POST /api/google/connect/callback`, com corpo `{ url: string }` (zod, `max(4000)`, `strict`):
  - `ok`: 204, depois que a conexão terminou;
  - `invalid_url`: 400 `{ error: 'invalid_callback_url' }`;
  - `no_connect`: 409 `{ error: 'no_connect_in_progress' }`.
  - A URL colada nunca vai para log nem para o banco. `LOG_REDACT` já cobre `code`.
- A rota existe em qualquer modo. A tela só mostra o campo com `publicOrigin`.
- `GoogleStatus` ganha `connectMode: 'loopback' | 'paste'`, que é `'paste'` com `publicOrigin`.
- O timeout do listener continua de 5 minutos.

Front (`GoogleSection.tsx`), só com `connectMode === 'paste'` e enquanto `connecting`:
- Texto: "Depois de autorizar, o Google abre uma página que não carrega. Copie o endereço dessa página e cole aqui."
- Campo `input[data-google-callback-url]` com rótulo "Endereço da página" e botão "Concluir conexão" (`button[data-google-callback-submit]`).
- Erros, em `[data-google-callback-error]`:
  - `invalid_callback_url`: "Esse endereço não é o da página de retorno. Copie o endereço inteiro, que começa com http://127.0.0.1.";
  - `no_connect_in_progress`: "A conexão expirou. Clique em Conectar de novo."
- No modo `loopback`, a tela não muda.

Alternativas descartadas:
- **Cliente OAuth "Aplicativo da Web" com `redirect_uri` no host `ts.net`:** obriga o aluno a criar outro cliente no Google Cloud e a registrar o host. Isso foge do passo a passo do README.
- **Túnel SSH até a porta do listener:** não funciona no iPhone.

## 7. Backup (`apps/server/src/backup.ts`)

- `runBackup({ dataDir, backupDir, keep = 7, now = new Date() })`:
  1. apaga `<backupDir>/faculdoug-YYYY-MM-DD.db.tmp`, se sobrou de uma execução interrompida, porque `VACUUM INTO` falha com o destino existente;
  2. abre `<dataDir>/faculdoug.db` com `better-sqlite3`, o mesmo driver do app (`db-node.ts:1`), com `busy_timeout = 5000`;
  3. executa `VACUUM INTO ?`, com o caminho do `.tmp` como parâmetro;
  4. aplica o modo `0600`, renomeia para `faculdoug-YYYY-MM-DD.db` (substituindo um backup do mesmo dia) e apaga os `faculdoug-*.db` além dos `keep` mais recentes, pela ordem do nome.
- Executável como `node --import tsx src/backup.ts` a partir de `apps/server`, com `FACULDOUG_DATA_DIR` e `FACULDOUG_BACKUP_DIR`. O código de saída é 0 em sucesso e 1 em erro. Nada do conteúdo do banco vai para a saída.
- O `VACUUM INTO` lê um snapshot consistente mesmo com o app gravando em WAL.

## 8. Implantação (`deploy/vps/`)

- `faculdoug.service`:
  - `User=faculdoug-app` (usuário de sistema sem shell);
  - `WorkingDirectory=/opt/faculdoug/apps/server`;
  - `ExecStart=/usr/bin/node --import tsx src/main.ts`: o mesmo comando do script `start` (`apps/server/package.json:7`), sem `--open`;
  - `Environment=NODE_ENV=production FACULDOUG_PORT=4317 FACULDOUG_DATA_DIR=/var/lib/faculdoug FACULDOUG_CREDENTIALS=file FACULDOUG_CREDENTIALS_KEY_FILE=%d/faculdoug-key`;
  - `EnvironmentFile=-/etc/faculdoug/env` (onde ficam `FACULDOUG_PUBLIC_ORIGIN` e `MOODLE_PROXY_URL`, que dependem da rede do aluno);
  - `LoadCredential=faculdoug-key:/etc/faculdoug/credentials.key`;
  - `StateDirectory=faculdoug`, `StateDirectoryMode=0700`;
  - `Restart=on-failure`;
  - `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`;
  - `MemoryMax=700M`.
- `faculdoug-backup.service` e `faculdoug-backup.timer`:
  - diário às 04:00 UTC, com `Persistent=true`;
  - `WorkingDirectory=/opt/faculdoug/apps/server` e `ExecStart=/usr/bin/node --import tsx src/backup.ts`;
  - o mesmo usuário, `UMask=0077`, `ProtectSystem=strict`, `ProtectHome=yes`, `NoNewPrivileges=yes`, `PrivateTmp=yes` (o `tsx` grava o cache em `/tmp`, que o `ProtectSystem=strict` deixa só leitura);
  - `StateDirectoryMode=0700`, igual ao do app, porque o systemd aplica o modo da unidade que inicia a `/var/lib/faculdoug` também;
  - `StateDirectory=faculdoug faculdoug-backup`: o backup precisa gravar os arquivos `-shm` e `-wal` do banco em WAL, mesmo só lendo, e o systemd cria `/var/lib/faculdoug-backup` com o dono certo;
  - `Environment=FACULDOUG_DATA_DIR=/var/lib/faculdoug FACULDOUG_BACKUP_DIR=/var/lib/faculdoug-backup`.
- `update.sh` roda com o usuário administrador dono de `/opt/faculdoug`, e não como root, para que os scripts de build das dependências (`better-sqlite3`) não rodem como root. Só o `restart` usa `sudo`:
  - `git -C /opt/faculdoug pull --ff-only`;
  - `pnpm install --frozen-lockfile`;
  - `pnpm build`;
  - `sudo systemctl restart faculdoug`;
  - imprime o commit novo.
  - Ele para no primeiro erro (`set -euo pipefail`), e o app antigo continua rodando até o `restart`.
- Nenhum desses arquivos tem host, IP, e-mail, nome de rede Tailscale ou segredo. Os valores do aluno ficam em `/etc/faculdoug/env`, fora do repositório.
- `pnpm check:secrets` (secretlint em `**/*`) já cobre `deploy/`.

## 9. README: "Rodar numa VPS (opcional)"

Uma seção nova, depois de "Onde fica a sua senha" (fora da faixa que `scripts/readme.test.ts:7` recorta, de "## Conta Google" a "## Onde ficam os seus dados"):

1. **É opcional:** sem VPS o app roda no computador como hoje. Uso Azure for Students porque não pede cartão. Também serve qualquer VM Linux com 1 GB de RAM e 2 GB de swap.
2. **Fronteira de acesso:** o app não tem login. Quem estiver na rede Tailscale acessa tudo.
3. Passo a passo:
   - criar a VM e liberar só o SSH;
   - instalar Node 24, pnpm e Tailscale;
   - configurar o `tailscaled` em userspace;
   - ativar MagicDNS e HTTPS Certificates;
   - rodar `tailscale serve`;
   - criar o usuário `faculdoug-app`, `/opt/faculdoug`, a chave (`openssl rand -hex 32`) e `/etc/faculdoug/env`;
   - instalar as unidades e ativar o timer.
4. **Moodle bloqueado:** se o Moodle responder 403 a partir da VM, use um celular como exit node do Tailscale e `MOODLE_PROXY_URL=http://127.0.0.1:1056`. O Moodle só sincroniza com o celular online.
5. Conectar a conta Google colando o endereço.
6. Atualizar com `update.sh`, e onde ficam os backups.
7. Levar os dados do computador para a VPS: parar o app local, copiar `faculdoug.db`, entrar de novo pelo navegador e apagar o app local.

Textos que mudam porque deixam de ser verdade no modo `file`:
- "Onde fica a sua senha" (`README.md:126-128`): a senha fica no chaveiro ou, com `FACULDOUG_CREDENTIALS=file`, só num arquivo cifrado. Nunca em texto puro, no banco, em log ou em variável de ambiente.
- O "Risco residual" (`README.md:139-141`) ganha a rede Tailscale: na VPS, qualquer dispositivo da rede Tailscale do aluno acessa o app.
- Os comentários de cabeçalho de `credentials.ts:20-22` e `google/credentials.ts:1-4` passam a citar o modo `file`.

## 10. Segurança

- **Ameaças novas:**
  - qualquer dispositivo na rede Tailscale do aluno;
  - leitura de backup ou do diretório de dados;
  - a URL de callback colada, que tem um `code` de uso único, válido por poucos minutos e preso ao PKCE do servidor.
- **Mitigações:**
  - sem porta pública;
  - HTTPS do `tailscale serve`;
  - `Host` e `Origin` com lista fechada;
  - cofre cifrado, com a chave fora do diretório de dados;
  - backup `0600`;
  - unidade systemd com `ProtectSystem=strict` e usuário próprio;
  - a URL colada e o proxy nunca vão para log.
- **Risco residual:** root na VM lê tudo. A conta Azure e a conta Tailscale do aluno passam a proteger os dados acadêmicos e a senha.

## 11. Falhas

- **Proxy fora:** a sincronização do Moodle falha com `network` e tenta de novo na próxima rodada. O GURI e o Google seguem.
- **Chave ausente ou trocada:** as credenciais ficam em `memory`, a tela mostra o aviso de chaveiro, e o aluno entra de novo. Os arquivos `.enc` antigos ficam no disco. Com a chave certa de volta, eles voltam a funcionar, a menos que tenham sido sobrescritos.
- **Falha no meio do `update.sh`:** a versão anterior continua rodando, porque o `restart` só acontece no fim.
- **Falta de memória no build:** o README pede 2 GB de swap.

## 12. Testes

- `config.test.ts`:
  - as três variáveis válidas;
  - cada forma inválida lança sem o valor na mensagem;
  - `file` sem chave lança.
- `security.test.ts` ou `app.test.ts`:
  - com `publicOrigin`, o host público passa, e o `Origin` público passa em POST;
  - outro host continua 403;
  - sem `publicOrigin`, o host público dá 403.
- `fetch-client.test.ts`: a opção `fetch` é usada em todas as requisições, inclusive nos redirects.
- `moodle-proxy.test.ts`:
  - um proxy HTTP de teste em `127.0.0.1`, com `CONNECT` contado, recebe o tráfego do `MoodleClient` contra o mock;
  - `MoodleClient.submitFile` (multipart com `FormData` global) pelo proxy entrega ao mock o arquivo com o nome e o conteúdo enviados;
  - o GURI do mesmo contexto não passa por ele;
  - sem a configuração, nada passa pelo proxy.
- `file-vault.test.ts`, num diretório temporário:
  - ida e volta;
  - arquivo inexistente;
  - chave errada, arquivo adulterado e arquivo renomeado lançam;
  - `deletePassword` com arquivo inexistente devolve `false`;
  - o arquivo gravado não contém o texto puro;
  - no POSIX, os modos `0600` e `0700`;
  - `CredentialStore('file')` sobrevive a um novo `createContext`.
- `loopback.test.ts`: `deliver` antes do callback HTTP, depois dele, depois do timeout e depois de `close`; `deliver` só resolve depois que `onCallback` termina.
- `google-routes.test.ts` (`POST /api/google/connect/callback`):
  - conecta com a URL que o mock de OAuth gera;
  - URL de outra porta, de outro host, com `https` ou sem `state` e sem `error` dá 400, e uma URL certa colada depois ainda conecta;
  - logo depois do 204, `GET /api/google/status` já mostra `connected: true`;
  - sem conexão em andamento dá 409;
  - `state` trocado termina com `connectError: 'state_mismatch'`;
  - `connectMode` com e sem `publicOrigin`;
  - nada da URL aparece no log.
- `backup.test.ts`:
  - cópia legível com as mesmas linhas;
  - backup com outra conexão gravando no banco em WAL durante a cópia;
  - `.tmp` deixado por uma execução anterior não impede o backup;
  - substituição no mesmo dia;
  - poda para 7;
  - modo `0600` no POSIX.
- `readme.test.ts`: a seção existe, diz que é opcional, cita `MOODLE_PROXY_URL` e o aviso de que o app não tem login.
- E2E: o servidor do E2E é um só (`apps/web/e2e/support/global-setup.ts:75-91`). Por isso `global-setup.ts` passa a definir `FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net` para toda a suíte. O navegador continua usando `127.0.0.1`, que segue aceito. Em `google-account.spec.ts`:
  - o fluxo de colar conecta pelo mock;
  - aparecem os dois textos de erro;
  - screenshots dos dois temas e axe.
- O modo `loopback` sem o campo é coberto fora do E2E:
  - `google-routes.test.ts` confere `connectMode: 'loopback'` sem `publicOrigin`;
  - um teste unitário do web confere que a função que decide mostrar o campo (`showPasteField(status)`) devolve `false` com `connectMode: 'loopback'`.

## 13. Etapa e entrega

- Etapa única **V1** na branch `vps-hosting`, com gate `FACULDOUG_PHASE=v1` e screenshots em `docs/phase-reports/fase-v1/`.
- Depois do merge, e só com o aprovador presente, vem a **V1.O (operação)**:
  1. Na VM:
     - swap de 2 GB;
     - Node 24 e pnpm;
     - usuário `faculdoug-app`;
     - clone em `/opt/faculdoug` com uma deploy key só de leitura, criada pelo aprovador;
     - chave, `/etc/faculdoug/env`, `tailscale serve`, unidades e timer;
     - remoção do cron de teste do iPhone.
  2. O aprovador abre o app pelo iPhone e pelo PC.
  3. Mudança dos dados:
     - parar o app local;
     - copiar `faculdoug.db` (já com checkpoint) para `/var/lib/faculdoug`, com o dono certo;
     - o aprovador entra de novo com matrícula e senha, envia o JSON do cliente Google e conecta colando o endereço.
  4. Conferência: Moodle, GURI e Google sincronizam pela VPS, e um backup manual é gerado.
  5. Remoção local, com confirmação explícita do aprovador:
     - encerrar o servidor da porta 4318 pelo PID;
     - apagar o diretório de dados local;
     - apagar as entradas `faculdoug` do chaveiro do Windows.
