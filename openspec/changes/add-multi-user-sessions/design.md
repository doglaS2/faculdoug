# Design: add-multi-user-sessions

Este documento fecha todas as decisões. O executor implementa exatamente o que está aqui. Onde um nome, um número, um texto ou uma ordem aparece, ele é normativo. Nada aqui pede escolha ao executor; se o código real impedir algo escrito aqui, o executor para e registra `PARKED_SPEC_DRIFT`.

## 1. Contexto e metas

O faculdoug hoje roda na VPS para um aluno só. Esta change o transforma num serviço para vários alunos, com tudo o que existe hoje, sem guardar senha de ninguém. O resultado é homologado na VPS atual com o operador e quatro alunos convidados, e depois uma change curta leva o mesmo sistema para a VM do campus.

Metas:

1. A senha da Unipampa existe só durante a requisição de login, em memória. Nunca vai para disco, banco, log, variável de ambiente ou resposta.
2. Cada aluno vê e altera só os próprios dados. Um teste automático de isolamento entre alunos roda no CI, e o deploy automático só publica commit com CI verde.
3. Tudo o que funciona hoje continua funcionando para cada aluno: sincronização do GURI e do Moodle, entrega de trabalho, Google (Agenda, e-mail com envio, Chat com envio), RU, biblioteca, anotações, notificações, links.
4. O operador administra sem ver dados de aluno.

## 2. Fases, branches e entrega

| Fase | Branch | O que sai | Como publica |
|---|---|---|---|
| S — sessão sem senha | `session-only` | Core sem re-login, sessões persistidas no cofre atual, login nos dois sistemas, pausa `session_expired`, "Sair", re-login na entrega, remoção da senha guardada | PR para `dev`, release para `main`, deploy automático. Nenhuma unidade systemd muda. |
| M — multiusuário | `multi-user` (criada da `dev` com S já mergeada) | Registro, contextos por aluno, cookie do app, termos, limites, inatividade, admin, Google Web, dados públicos compartilhados, chave mestra, remoção de chaveiro, backup e instalação local, migração da instalação atual | PR para `dev`, release para `main` com o timer de deploy parado e o roteiro manual da seção 12.6 |
| H — homologação | nenhuma (operação) | Roteiro da seção 12.7 com cinco alunos por 7 dias | Feita pelo auditor com o operador |

A Fase S entrega cedo a parte de maior risco (viver sem senha) para uso real do operador. A Fase M reescreve o que S fez no servidor de um aluno só; isso é aceito porque S é pequena e valida o comportamento das sessões com dados reais antes da reestruturação.

Gates por fase: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets`, os E2E afetados durante o trabalho e o E2E completo uma vez no fim da fase (`FACULDOUG_PHASE=s1` na Fase S, `FACULDOUG_PHASE=m1` na Fase M).

## 3. Fatos medidos que sustentam o desenho

Medidos na VPS em 2026-12-10 e 2026-12-11, com a conta do operador, por um script temporário que leu a senha do cofre só em memória:

- Moodle: sessão parada expira em 14400 s. `core_session_time_remaining` com `nosessionupdate=true` lê o tempo sem renovar. `GET /moodle/my/` só com o cookie devolve a página com `"sesskey":"…"` e `"userId":N`, e o `sesskey` é o mesmo do login. `GET /login/logout.php?sesskey=…` encerra só aquela sessão.
- GURI: sessão parada responde normalmente depois de 300 min. As páginas trazem `TEMPO_SESSAO_TOTAL=14400`, que é só o contador da tela. A sessão restaurada de um jar serializado num cliente novo funciona. O logout é `GET /ptl/sistema/logout` (função `logout()` de `public/js/admin.js`), e numa medição a sessão continuou respondendo depois dele.
- Os dois sistemas aceitam duas sessões simultâneas da mesma conta.
- Com uso a cada 30 min, as duas sessões ficaram vivas por pelo menos 18 h, incluindo a madrugada.

Consequência: o sync de 30 min (`SYNC_INTERVAL_MS`, `apps/server/src/scheduler.ts:6`) é o keep-alive. Não existe mecanismo de keep-alive separado.

## 4. Sessões da Unipampa no core

### 4.1 HttpClient

`packages/core/src/http/types.ts`, interface `HttpClient` ganha dois métodos:

```ts
exportCookies(): Promise<string>;          // JSON de tough-cookie `jar.serialize()`
importCookies(serialized: string): Promise<void>; // substitui o jar por `CookieJar.deserialize(JSON.parse(serialized))`
```

`createFetchHttpClient` implementa com o jar atual. `withThrottle` repassa os dois. Um `importCookies` com JSON inválido lança `SessionExpired`. Os testes que implementam `HttpClient` à mão ganham os dois métodos.

### 4.2 MoodleClient

Em `packages/core/src/moodle/client.ts`:

- Remover o campo `credential`. `login(username, password)` mantém o comportamento atual, sem guardar a senha.
- Novo `restore(): Promise<MoodleSession>`: `GET {base}/my/`. Se a URL final terminar em `/login/index.php`, lança `SessionExpired`. Senão aplica as mesmas regex de `login()` (`/"sesskey":"([^"]+)"/`, `/"userId":(\d+)/` com o fallback `data-userid`), extraídas para uma função `parseSession(html)` usada pelos dois. Sem `sesskey` ou `userId`, lança `SessionExpired`. Guarda e devolve a sessão.
- `withSession(fn)`: executa `fn`. Se `fn` lançar `SessionExpired`, chama `restore()` uma vez (com ou sem sessão em memória) e repete `fn` uma vez. Se `restore()` lançar, o erro sobe. Nunca faz login.
- Distinção entre sessão perdida e falha de transporte, para um soluço do proxy ou do Moodle não virar pausa:
  - `ajax()`: resposta com status ≥ 500, ou corpo que não é JSON, ou JSON sem `[0]`, lança `HttpTransportError('network', 'moodle_ajax_<status>')`. Só os `errorcode` de `SESSION_ERRORS` lançam `SessionExpired`. Sem sessão em memória continua lançando `SessionExpired`.
  - `page()`: status ≥ 500 lança `HttpTransportError('network', 'moodle_page_<status>')`; URL final em `/login/index.php` lança `SessionExpired`.
  - `restore()`: status ≥ 400 que não seja redirecionamento para o login lança `HttpTransportError('network', 'moodle_restore_<status>')`.
  - `HttpTransportError` vira `network` no sync e não pausa a fonte (regra atual de `errorCodeFor`).
- Novo `logout(): Promise<void>`: sem sessão em memória, tenta `restore()` (engolindo `SessionExpired` e `HttpTransportError`). Com sessão, `GET {base}/login/logout.php?sesskey=<sesskey>`, engolindo erros de rede. Depois zera a sessão e limpa os cookies.
- `forget()` zera a sessão. Não limpa cookies (igual a hoje para o GURI).

### 4.3 GuriClient

Em `packages/core/src/guri/client.ts`:

- Remover o campo `credential`. `login()` mantém o comportamento atual e marca `this.hasSession = true` no sucesso.
- `withRelogin` vira `withSessionCheck`: faz a requisição; status ≥ 500 lança `HttpTransportError('network', 'guri_<status>')`; senão, se a página for de sessão expirada (`isGuriSessionExpired`), marca `hasSession = false` e lança `SessionExpired`. Nunca faz login.
- `loggedIn` é removido. Novo getter `hasSession: boolean`, `true` depois de `login()` ou de `importCookies` bem-sucedido feito por `restore(serialized)`.
- Novo `restore(serialized: string): Promise<void>`: `http.importCookies(serialized)` e `hasSession = true`. A validade é descoberta na primeira página.
- Novo `logout(): Promise<void>`: `GET /ptl/sistema/logout`, erros de rede engolidos; depois `hasSession = false` e limpa os cookies.
- `forget()` marca `hasSession = false`.

### 4.4 Erros e sincronização

- `packages/core/src/errors.ts`: `AuthCode` passa a ser `'invalid_credentials' | 'captcha_required' | 'session_expired'`. `isAuthCode` aceita os três.
- `runSync` (`packages/core/src/sync/engine.ts`) perde a opção `credentials`. Em `runSource`, `SessionExpired` passa a gerar `authCode = 'session_expired'` com a mesma gravação de pausa e notificação que os outros códigos (`engine.ts:79-84`). `errorCodeFor` continua devolvendo `session_expired`.
- `syncMoodle` passo 1: `if (!moodle.currentSession) await moodle.restore();`. `restore()` sem cookie válido lança `SessionExpired`, que vira a pausa.
- `syncGuri` passo 1: `if (!guri.hasSession) throw new SessionExpired();`.
- `invalid_credentials` e `captcha_required` só nascem no login (seção 6.1), nunca no sync, porque o sync não faz login.
- `syncErrorNotification` (`packages/core/src/domain/notification-rules.ts:100`) ganha o caso `session_expired`: título `Sessão do Moodle expirou` ou `Sessão do GURI expirou`, corpo `Entre de novo no faculdoug para voltar a sincronizar.` O caso de captcha muda o corpo para `Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo no faculdoug.` O caso `invalid_credentials` muda o corpo para `Entre de novo no faculdoug com a senha atual.` A chave de dedupe continua `err:<fonte>:<dia>`.

### 4.5 Entrega de trabalho

Em `packages/core/src/moodle/submission.ts`, `atStep(err, step)` repassa `SessionExpired` sem embrulhar. Assim qualquer passo que encontre a sessão expirada termina em `SessionExpired`. A rota responde `401 {error:'session_expired', source:'moodle', step}` (seção 6.4). Refazer a ação depois do re-login é uma nova ação do aluno, e o fluxo já é idempotente: ele relê o formulário e remove o arquivo de mesmo nome antes do upload.

## 5. Cofre e chaves

### 5.1 Fase S

A Fase S usa o cofre atual (`apps/server/src/file-vault.ts`, chave `FACULDOUG_CREDENTIALS_KEY_FILE`) e os modos atuais (`keyring`, `file`, `memory`). Muda só o conteúdo:

- Os tipos `KeyringEntry` e `EntryFactory` saem de `credentials.ts` para o módulo novo `apps/server/src/vault-entry.ts`. `EntryFactory` passa a ser `(name: string) => KeyringEntry`, e `defaultEntryFactory(name)` cria `new Entry('faculdoug', name)`. `file-vault.ts`, `google/credentials.ts` e o contexto passam a importar de `vault-entry.ts`.
- `CredentialStore` (`apps/server/src/credentials.ts`, arquivo removido nesta fase) é substituído por `SessionStore` em `apps/server/src/unipampa-sessions.ts`, sobre a `EntryFactory`, com a entrada `unipampa-sessions`. `SessionStore` copia a política do `CredentialStore`: no modo `keyring`/`file`, falha de leitura ou gravação cai para memória e `keyring` passa a `unavailable`; `clear()` relança uma falha real de apagamento quando a leitura inicial funcionou, e a ignora quando o chaveiro nunca esteve disponível.

```ts
interface UnipampaSessions { username: string; moodle: string | null; guri: string | null; savedAt: number }
class SessionStore { load(): UnipampaSessions | null; save(s: UnipampaSessions): void; clear(): void }
```

- Na construção do contexto, se a entrada antiga `unipampa` existir, ela é apagada com `deleteLegacyPassword` (seção 5.4) e o log registra `{event:'legacy_password_removed'}`.

### 5.2 Fase M: chave mestra

- Variável `FACULDOUG_MASTER_KEY_FILE`, obrigatória. Sem ela, ou com conteúdo que não seja 64 caracteres hexadecimais (com `\n` final opcional), `loadConfig` lança `FACULDOUG_MASTER_KEY_FILE ausente` ou `chave mestra inválida`. As variáveis `FACULDOUG_CREDENTIALS` e `FACULDOUG_CREDENTIALS_KEY_FILE` deixam de existir.
- A chave mestra em memória é `Buffer.from(hex, 'hex')`, 32 bytes.
- Derivação: `deriveKey(master, context) = hkdfSync('sha256', master, Buffer.from('faculdoug-vault-v1'), Buffer.from(context), 32)`. Contextos: `user:<userId>`, `global`, `admin:<adminId>`.
- `file-vault.ts` passa a expor `createVault({ dir, key }: { dir: string; key: Buffer }): (name: string) => KeyringEntry`, com o mesmo formato `v1:` + base64(iv‖tag‖ciphertext), AES-256-GCM, AAD = nome da entrada, diretório `0700`, arquivo `0600`, escrita atômica. A leitura do arquivo de chave sai de dentro do cofre e vai para `loadMasterKey(path)` em `apps/server/src/master-key.ts`.
- Cofres:
  - por aluno: `<dataDir>/users/<userId>/vault/`, chave `user:<userId>`, entradas `unipampa-sessions` e `google-token`;
  - global: `<dataDir>/vault/`, chave `global`, entrada `google-client`;
  - TOTP do admin: o segredo é guardado no `registry.db` como texto `v1:` produzido pela função `sealString(key, name, plaintext)` / `openString(key, name, sealed)` de `file-vault.ts`, com chave `admin:<adminId>` e nome `totp`.
- Removidos: `@napi-rs/keyring` (dependência), `defaultEntryFactory` de `vault-entry.ts`, `apps/server/src/google/credentials.ts` com o `KeyringSlot` (o parse do JSON do cliente sai para `google/client-json.ts`), `test-support/keyring-guard.ts` e a sua configuração no vitest, o banner de chaveiro e os campos `keyring` das respostas.

### 5.3 Desenvolvimento e testes

`pnpm dev` e o E2E criam uma chave temporária: o `global-setup.ts` do E2E grava 64 hex aleatórios em `<tmp>/master.key` e passa `FACULDOUG_MASTER_KEY_FILE`. Os testes de servidor usam o helper `testMasterKey()` de `apps/server/src/test-support/context.ts` (novo, seção 14.2), que grava uma chave num diretório temporário.

### 5.4 Apagamento seguro

`deleteLegacyPassword(path)` e `secureDelete(path)` em `file-vault.ts`: abrem o arquivo, sobrescrevem com bytes aleatórios do mesmo tamanho, `fsync`, fecham e fazem `unlink`. Arquivo inexistente não é erro. Em SSD isso não garante apagamento físico; por isso a chave que cifrava a senha também é destruída (seção 12.6). No chaveiro do sistema (só Fase S, modo `keyring`), a remoção é `deletePassword()` da entrada `faculdoug/unipampa`.

## 6. Login, re-login, expiração e saída

Esta seção vale para as duas fases. Na Fase S o "aluno" é o único da instalação. Na Fase M as mesmas regras valem por aluno, com a conta do app da seção 8.

### 6.1 Login

`POST /api/session`, corpo `{ username: /^\d{6,12}$/, password: string 1..200, acceptTerms?: string }` (`acceptTerms` só na Fase M, seção 8.3).

1. (Fase M) limite de tentativas, seção 8.4.
2. Cria um `MoodleClient` e um `GuriClient` novos, com jars novos, e roda `moodle.login` e `guri.login` em paralelo com `Promise.allSettled`.
3. Classifica cada fonte: `ok`; `invalid_credentials` (`AuthError('invalid_credentials')`); `captcha_required` (só GURI); `unavailable` (`AuthError('login_unexpected')` ou `HttpTransportError`). Qualquer outro erro é relançado (500).
4. Decide:
   - Moodle `invalid_credentials` → `401 {error:'invalid_credentials'}`, qualquer que seja o desfecho do GURI. O Moodle é a autoridade da identidade: a matrícula digitada só vira conta se o Moodle a aceitar ou estiver fora do ar;
   - nenhuma fonte `ok` e GURI `invalid_credentials` → `401 {error:'invalid_credentials'}`;
   - nenhuma fonte `ok`, sem `invalid_credentials`, e GURI `captcha_required` → `401 {error:'captcha_required'}`;
   - nenhuma fonte `ok` nos outros casos → `502 {error:'unipampa_unreachable'}`;
   - pelo menos uma `ok` → login aceito.
5. Login aceito: exporta os cookies das fontes `ok`, salva `UnipampaSessions` (fontes não `ok` gravam `null`), instala os clientes novos no contexto (os antigos recebem `forget()`), grava `meta.username`, define `authProblem` por fonte (`ok` → `null`; `invalid_credentials`, `captcha_required` → o próprio código; `unavailable` → `session_expired`), grava a pausa. Tudo isso roda com o agendador Unipampa do aluno travado (`syncGate.lockAndWait()`), e na Fase M também com o agendador Google travado; os dois são destravados no `finally`, e só depois `scheduler.trigger('session')` é chamado. O gravador de sessões depois do sync (seção 6.3) usa sempre os clientes atuais do contexto e não grava nada quando a execução terminou abortada (o `lockAndWait` aborta a execução em curso), então um sync antigo nunca regrava sessões ou pausas por cima de um login novo.
6. Resposta `200 { authenticated: true, firstName, sources: { moodle: SourceLogin, guri: SourceLogin } }`, com `SourceLogin = 'ok' | 'invalid_credentials' | 'captcha_required' | 'unavailable'`.
7. A senha é uma variável local do handler. Não é passada a nenhuma função além de `login()` dos dois clientes, não entra em log (o `LOG_REDACT` continua cobrindo `password`) e não é guardada em nenhum objeto que viva além da requisição.

Fase S: um `username` diferente do `meta.username` gravado continua apagando os dados antes (comportamento atual, `session.ts:43-44`). Na Fase M isso deixa de existir: cada matrícula tem a própria conta.

Front, `LoginPanel`: com `200` e alguma fonte diferente de `ok`, o painel não navega. Ele mostra no lugar do erro um aviso `[data-login-partial]` com o texto da tabela abaixo e o botão `Continuar` (`[data-login-continue]`), que navega para `/app`.

| Fonte | Texto |
|---|---|
| Moodle `unavailable` | `Entrei no GURI, mas o Moodle não respondeu. As cadeiras e tarefas do Moodle ficam paradas até você entrar de novo.` |
| GURI `unavailable` | `Entrei no Moodle, mas o GURI não respondeu. Frequência, histórico e horas ficam parados até você entrar de novo.` |
| GURI `captcha_required` | `Entrei no Moodle, mas o GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.` |
| GURI `invalid_credentials` com Moodle `ok` | `Entrei no Moodle, mas o GURI recusou a senha. Ele fica parado até você entrar de novo.` |

Erros do login (`apps/web/src/lib/login-error.ts`): `invalid_credentials` → `Matrícula ou senha incorretas.`; `captcha_required` → `O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e tente de novo.`; `unipampa_unreachable` → `O Moodle e o GURI não responderam. Tente de novo em alguns minutos.`; `too_many_attempts` → `Muitas tentativas. Espere 15 minutos e tente de novo.`. O texto fixo `Sua senha fica só no chaveiro deste computador.` vira `Sua senha não é guardada: ela só é usada agora, para entrar no Moodle e no GURI.`

### 6.2 Estado da sessão

`GET /api/session`:

- Fase S: `{ authenticated, username?, firstName?, authProblem }`. `authenticated` é `true` quando existe `meta.username` e `SessionStore.load()` não é `null`. O campo `keyring` sai.
- Fase M: seção 8.2.

### 6.3 Expiração

- A pausa `session_expired` de uma fonte faz o sync pular a fonte (regra atual de pausa), cria a notificação da seção 4.4 e mostra o banner `[data-shell-banner="expired-moodle"]` ou `expired-guri` com o texto `Sua sessão do {Moodle|GURI} expirou. Entre de novo para voltar a sincronizar.` e o botão `Entrar de novo`, que leva a `/login?reauth=1`.
- O banner de captcha (`captcha-guri`) muda o texto para `O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.` e o botão vira `Entrar de novo`, levando a `/login?reauth=1`.
- `invalid_credentials` mantém o banner atual, com o texto `O {Moodle|GURI} recusou a senha. Entre de novo.`.
- A rota `POST /api/sync/resume` e `resumeSync()` do front são removidas. O único caminho para tirar uma pausa é um login aceito para aquela fonte.
- Depois de cada execução de sync de uma fonte que rodou sem pausa nova, o servidor exporta os cookies dos dois clientes e regrava `UnipampaSessions` (`savedAt` = agora). Uma fonte que acabou de pausar com `session_expired` grava `null` no seu campo.
- Na inicialização, o contexto lê `UnipampaSessions`: `moodle` presente → `moodle.http.importCookies(...)` (a sessão em memória fica `null` e `withSession`/`restore` a recuperam); `guri` presente → `guri.restore(...)`.

### 6.4 Entrega de trabalho

- `ensureMoodle` (`apps/server/src/routes/assignments.ts:41-47`) vira: sem `currentSession`, chama `moodle.restore()`. As rotas de entrega traduzem `SessionExpired` em `401 {error:'session_expired', source:'moodle', step?}` e, antes de responder, gravam `authProblem.moodle = 'session_expired'` e a pausa. `not_authenticated` deixa de existir nessas rotas: sem sessão do app, a Fase M responde antes no despacho (seção 7.3), e na Fase S sem sessões salvas a resposta é `session_expired`.
- Front, `SubmissionDialog`: um `ApiError` com `code === 'session_expired'` em qualquer chamada (carregar formulário, enviar, ler declaração, enviar para avaliação) troca o corpo do diálogo pelo painel `[data-submission-reauth]`, sem fechar o diálogo nem tocar no estado `file`, `step` e declaração:
  - título `Sua sessão do Moodle expirou`;
  - texto `Entre de novo para continuar. O arquivo que você escolheu continua aqui.`;
  - matrícula da sessão do app, só leitura; campo de senha `[data-submission-reauth-password]`; botão `Entrar e continuar` (`[data-submission-reauth-submit]`).
  - O botão chama `login(username, password)`. Com `200` e `sources.moodle === 'ok'`, o painel some e a ação que falhou roda de novo com o mesmo estado. Com `200` e Moodle diferente de `ok`, ou com erro, o painel mostra a mensagem de `login-error.ts` correspondente (ou, para Moodle `unavailable`, `O Moodle não respondeu. Tente de novo em alguns minutos.`) e continua aberto.
- `errorMessage` (`apps/web/src/lib/submission.ts`) ganha o caso `session_expired` com o mesmo título, usado só se o painel não puder abrir.

### 6.5 Sair

`POST /api/session/logout` (Fase S e M):

1. Trava o agendador do aluno (`lockAndWait`).
2. `moodle.logout()` e `guri.logout()` em paralelo, com os clientes do contexto.
3. Apaga `UnipampaSessions` do cofre.
4. Fase M: apaga a linha da sessão do app e responde com o cookie expirado (seção 8.1).
5. Define `authProblem` dos dois como `session_expired` e grava.
6. Destrava. Responde `204`.

Os dados ficam. A conta Google continua conectada. Entrar de novo com a mesma matrícula volta aos mesmos dados.

Front: Configurações ganha o botão `Sair` (`[data-sign-out-keep]`), acima de `Sair e apagar dados`, sem confirmação. Ele chama `POST /api/session/logout`, limpa o cache do React Query e navega para `/login`.

### 6.6 Sair e apagar dados

`DELETE /api/session`:

- Fase S: o `wipeData` atual, com `moodle.logout()` e `guri.logout()` antes de apagar, e `SessionStore.clear()` no lugar de `credentials.clear()`.
- Fase M: exclusão da conta do aluno (seção 8.6), motivo `self`, e cookie expirado.

O texto do diálogo de confirmação vira: título `Sair e apagar dados?`, corpo `Isso apaga sua conta no faculdoug e tudo o que ele guardou: os dados copiados do GURI e do Moodle, suas anotações, links e a conexão com o Google. Nada muda no GURI, no Moodle ou no Google.`

## 7. Arquitetura multiusuário (Fase M)

### 7.1 Visão geral

```
            requisição
                │
   accessLog → securityMiddleware (Host, X-Faculdoug, Origin)
                │
       ┌────────┴──────────────────────────────────────┐
       │ rotas globais (app raiz)                      │
       │  /api/health                                  │
       │  /api/session (GET, POST login)               │
       │  /api/terms/accept                            │
       │  /api/library/search, /titles/:id/copies      │
       │  /api/google/callback                         │
       │  /api/admin/*                                 │
       └────────┬──────────────────────────────────────┘
                │ demais /api/*: cookie faculdoug_session → userId
                ▼
        Students.get(userId) → StudentContext
                │
        studentApp(userId).fetch(request)  — rotas atuais, fechadas sobre o contexto do aluno
```

- `ServerContext` (global, `apps/server/src/server-context.ts`): `config`, `logger`, `masterKey`, `registry` (seção 7.2), `students` (`Students`), `library` (`LibraryService` único), `ruMenu` (agendador global, seção 11.1), `googleClient` (cliente OAuth global, seção 10.1), `serverStatusDeps`, `serverWatch`, `unipampaSlots` e `googleSlots` (semáforos, seção 7.5), `moodleFetch` (o `fetch` pelo proxy, quando houver).
- `StudentContext` (`apps/server/src/student-context.ts`) tem a forma do `AppContext` atual, menos `credentials`, `library`, `ruMenu`, `serverWatch` e `serverStatusDeps`, mais `userId`, `matricula` e `sessions: SessionStore` (sobre o cofre do aluno). Os campos `db`, `moodle`, `guri`, `authProblem`, `scheduler`, `syncGate`, `google`, `createMoodleClient` mantêm nome e significado. `library` e `config` são referências às instâncias globais, para as rotas atuais continuarem compilando sem mudança.
- `createStudentApp(student: StudentContext, server: ServerContext): Hono` registra o mesmo `onError` do app raiz (log só com `name` e `message`, resposta `500 {error:'internal'}`) e o mesmo `app.all('/api/*')` 404 JSON, e monta exatamente as rotas de aluno de hoje: dashboard, courses, calendar, notifications, hours, academic, links, notes, assignments, sync (sem `resume`), google (sem as rotas de cliente, callback colado e loopback), mail, chat, `GET /api/library/bibliography`, `POST /api/session/logout`, `DELETE /api/session`. Mais `GET /api/server/status` sai daqui e vai para o admin (seção 9.4).

### 7.2 Registro global

Arquivo `<dataDir>/registry.db`, aberto com `openNodeDb`, com migrações próprias em `apps/server/src/registry/migrations.ts` (tabela `meta(key, value)` com `schema_version`, mesmo mecanismo de `runMigrations`). Migração R1:

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,               -- 32 hex aleatórios (randomBytes(16))
  matricula TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,       -- segundos Unix
  last_seen_at INTEGER NOT NULL,
  terms_version TEXT,                -- versão aceita; NULL = nunca aceitou
  terms_accepted_at INTEGER
);
CREATE TABLE app_sessions (
  token_hash TEXT PRIMARY KEY,       -- hex de sha256(token)
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  admin_id TEXT REFERENCES admins(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK ((user_id IS NULL) <> (admin_id IS NULL))
);
CREATE INDEX app_sessions_user ON app_sessions(user_id);
CREATE TABLE login_attempts (
  kind TEXT NOT NULL CHECK (kind IN ('matricula','ip','admin')),
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX login_attempts_key ON login_attempts(kind, key, at);
CREATE TABLE admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,       -- scrypt$32768$8$1$<salt b64>$<hash b64>
  totp_sealed TEXT NOT NULL,         -- v1:... (seção 5.2)
  totp_last_step INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE TABLE server_alerts (
  dedupe_key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
```

`admins` é criada antes de `app_sessions` no SQL real, para a referência valer. O registro é o único lugar onde a matrícula aparece fora da base do próprio aluno.

### 7.3 Despacho por aluno

Middleware `studentDispatch` no app raiz, depois das rotas globais:

1. Lê o cookie `faculdoug_session`. Sem cookie, ou sem linha em `app_sessions` com `user_id` e `expires_at > agora`: `401 {error:'not_authenticated'}`.
2. Usuário com `terms_version` diferente de `TERMS_VERSION` (seção 8.3): `403 {error:'terms_required'}`, exceto para `POST /api/session/logout` e `DELETE /api/session`.
3. Atualiza `last_used_at` e `expires_at = agora + 30 dias` quando `last_used_at` tem mais de 1 hora, e nesse caso reenvia o cookie com o novo `Max-Age`. Atualiza `users.last_seen_at` na mesma condição.
4. `const student = await students.get(userId)`; responde com `studentApp(userId).fetch(c.req.raw, c.env)`. O app de cada aluno é criado uma vez e guardado em `Students` junto do contexto.

O app de aluno não lê cookies nem o registro. Ele só conhece o próprio contexto. Isso é a fronteira de isolamento: uma rota de aluno não tem como alcançar o contexto de outro aluno.

### 7.4 Ciclo de vida dos contextos

- `Students` (`apps/server/src/students.ts`) mantém `Map<userId, { ctx: StudentContext; app: Hono }>`.
- Na inicialização, abre o contexto de todos os usuários do registro com termos aceitos na versão atual, e inicia os agendadores deles. Os demais abrem na primeira requisição autenticada depois de aceitarem os termos.
- `get(userId)` abre sob um lock por `userId` (`createLock` de `@faculdoug/core`), para duas requisições simultâneas não abrirem a mesma base duas vezes. `get` toma o lock e chama a função interna `openLocked(userId)`, que supõe o lock já tomado. `openLocked` confere que a linha existe em `users`; se não existir (conta excluída entre a validação do cookie e a abertura), lança `NotAuthenticated`, que o despacho responde com `401 {error:'not_authenticated'}`. Se o contexto já estiver aberto, devolve-o. `deleteStudent` toma o mesmo lock uma vez, usa `openLocked` no passo 1 da seção 8.6 e roda os passos 1 a 6 sem chamar `get`.
- Agendadores: `openLocked` só inicia os agendadores Unipampa e Google do aluno quando `terms_version === TERMS_VERSION`. Um contexto aberto com termos pendentes (por `logout` ou `DELETE /api/session`) fica sem agendadores; `POST /api/terms/accept` inicia os agendadores do contexto já aberto.
- Abrir um contexto: `openDatabase(<dataDir>/users/<userId>)` (a função atual, com o caminho do aluno), cria o cofre do aluno, lê `UnipampaSessions` e restaura os clientes (seção 6.3), carrega `authProblem`, cria o `Scheduler` Unipampa e a `GoogleAccount` do aluno, e inicia os dois agendadores pela regra do item anterior.
- `close(userId)`: para os agendadores, cancela conexão Google pendente, fecha a base. Usado na exclusão e no desligamento.
- O desligamento do processo (`close()` de `main.ts`) fecha todos os contextos. `main.ts` passa a registrar `process.once('SIGTERM', ...)` e `process.once('SIGINT', ...)` chamando `close()` e depois `process.exit(0)`.

### 7.5 Concorrência de sincronização

- `unipampaSlots = createSemaphore(2)` e `googleSlots = createSemaphore(2)`, em `apps/server/src/semaphore.ts` (`acquire(): Promise<() => void>`, FIFO).
- `performSync` do aluno adquire uma vaga de `unipampaSlots` antes de `runSync` e libera no `finally`. O runner Google do aluno faz o mesmo com `googleSlots`.
- O sinal de abortar continua funcionando enquanto espera a vaga: se o sinal disparar antes da vaga, a execução termina sem rodar.
- O intervalo de cada agendador continua 30 min (Unipampa) e 5 min (Google). `Scheduler.start(firstRunDelayMs = FIRST_RUN_DELAY_MS)` passa a receber o atraso da primeira execução. Na inicialização do processo, o agendador Unipampa de cada aluno recebe `5000 + índice × 20000` ms, na ordem de `created_at`; os demais casos usam o padrão.

## 8. Conta do app (Fase M)

### 8.1 Cookie de sessão do app

- Nome `faculdoug_session`; valor 32 bytes aleatórios em base64url; no registro só o `sha256` hex.
- Atributos: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000` (30 dias). `Secure` quando o `Host` da requisição é o host de `FACULDOUG_PUBLIC_ORIGIN`. `SameSite=Lax` é necessário para o retorno do Google (navegação de topo vinda de `accounts.google.com`); a proteção contra CSRF continua sendo o `X-Faculdoug: 1` e o `Origin` obrigatório das requisições mutantes.
- Validade: 30 dias desde o último uso, renovada como na seção 7.3. Sessões vencidas são apagadas pelo trabalho diário da seção 8.5.
- Login aceito cria uma linha nova; "Sair" e "Sair e apagar dados" apagam a linha atual e devolvem o cookie com `Max-Age=0`. A exclusão da conta apaga todas as linhas do aluno (cascata).

### 8.2 `GET /api/session` na Fase M

Global (não passa pelo despacho):

- sem sessão do app válida: `{ authenticated: false, termsVersion: TERMS_VERSION }`;
- com sessão: `{ authenticated: true, username, firstName?, termsAccepted: boolean, termsVersion: TERMS_VERSION, authProblem }`. `firstName` e `authProblem` vêm do contexto do aluno, aberto só se `termsAccepted`; sem termos aceitos, `authProblem` é `{ moodle: null, guri: null }`.

### 8.3 Termos de uso

- `TERMS_VERSION = '1'` e o texto da seção 18 ficam em `packages/core/src/terms.ts`, exportados para o servidor e o front.
- Login de matrícula sem conta, ou de conta com `terms_version` diferente de `TERMS_VERSION`: se o corpo não trouxer `acceptTerms === TERMS_VERSION`, o servidor responde `409 {error:'terms_required', termsVersion}` **antes** de contatar o Moodle e o GURI e antes de contar tentativa. Nada é gravado.
- Com `acceptTerms` correto e login aceito: cria a conta (se não existir) com `terms_version` e `terms_accepted_at`, e segue a seção 6.1.
- Front: `LoginPanel` recebe `409 terms_required`, abre o diálogo `[data-terms-dialog]` com o texto da seção 18 (rolável), a caixa `Li e aceito os termos de uso` (`[data-terms-accept]`) e os botões `Cancelar` e `Aceitar e entrar` (`[data-terms-submit]`, desabilitado sem a caixa marcada). `Aceitar e entrar` reenvia o mesmo login com `acceptTerms`. A senha fica só no estado do formulário do navegador.
- Conta existente logada cuja versão ficou antiga (texto mudou): `GET /api/session` devolve `termsAccepted: false`; `RequireSession` redireciona para `/termos`, uma página com o mesmo texto e a mesma caixa, que chama `POST /api/terms/accept {version}` (global, exige sessão do app; `204`). Até aceitar, o despacho responde `403 terms_required` a toda rota de aluno, exceto `POST /api/session/logout` e `DELETE /api/session`, e o agendador do aluno não roda. A página `/termos` desse caso tem também o botão `Recusar e apagar meus dados` (`[data-terms-decline]`), que abre a confirmação de "Sair e apagar dados" e chama `DELETE /api/session`.
- Página pública `/termos` também acessível sem login, só leitura, linkada no rodapé do painel de login (`Termos de uso`).

### 8.4 Limite de tentativas

- Contagem em `login_attempts` com `kind='matricula'` (chave = matrícula) e `kind='ip'` (chave = IP), janela de 900 s.
- IP: quando a conexão vem de `127.0.0.1` ou `::1` e há `X-Forwarded-For`, o último valor da lista; senão o endereço remoto do socket (`c.env.incoming.socket.remoteAddress`). Endereço remoto ausente (requisições de teste com `app.request`) conta como `127.0.0.1`. `createTestServer` aceita `remoteAddress` e cabeçalhos por requisição. Medido em 2026-12-11: o `tailscale serve` desta VPS substitui o `X-Forwarded-For` pelo IP de tailnet do cliente e descarta o valor enviado pelo cliente. A change do campus revisa a regra para o proxy de lá.
- Reserva antes de contatar a Unipampa, numa transação do registro: insere uma linha `matricula` e uma `ip` com `at = agora`, depois conta as linhas da janela. Se a matrícula passar de 5 ou o IP passar de 20 (contando as recém-inseridas), apaga as duas linhas recém-inseridas e responde `429 {error:'too_many_attempts'}` sem contatar ninguém. Assim logins simultâneos não escapam do limite.
- Desfecho `401 invalid_credentials`: as duas linhas ficam. Login aceito: apaga todas as linhas `matricula` daquela matrícula e a linha `ip` desta tentativa. Qualquer outro desfecho (`502`, `401 captcha_required`, erro interno): apaga as duas linhas desta tentativa.
- O admin usa `kind='admin'` (chave = username) com o mesmo limite de 5, mais o limite de IP de 20 compartilhado.
- Linhas com mais de 1 dia são apagadas pelo trabalho diário.

### 8.4.1 Ordem do login na Fase M

1. Valida o corpo (`400 invalid_body`).
2. Termos (seção 8.3): conta inexistente ou versão antiga sem `acceptTerms === TERMS_VERSION` → `409 terms_required`.
3. Reserva e limite (seção 8.4) → `429 too_many_attempts`.
4. Contata o Moodle e o GURI e decide (seção 6.1, passos 2 a 4). Recusado: ajusta as reservas e responde.
5. Aceito, nesta ordem:
   1. upsert em `users` (nova: `id` aleatório, `created_at`; sempre: `last_seen_at = agora`; com `acceptTerms`: `terms_version`, `terms_accepted_at`);
   2. `Students.get(userId)` abre o contexto (cria `users/<id>/`, a base e o cofre na primeira vez);
   3. com os dois agendadores do aluno travados, instala os clientes novos, salva `UnipampaSessions`, grava `meta.username` e `authProblem`, e destrava (seção 6.1, passo 5);
   4. cria a linha em `app_sessions` e define o cookie;
   5. ajusta as reservas (seção 8.4);
   6. `scheduler.trigger('session')` do aluno.
6. Responde `200` (seção 6.1, passo 6).

### 8.5 Trabalho diário

`apps/server/src/registry/daily.ts`, rodando na inicialização (depois de 60 s) e a cada 24 h:

1. Exclui (seção 8.6, motivo `inactive`) todo usuário com `last_seen_at < agora - 180 dias`.
2. Apaga `app_sessions` com `expires_at <= agora`.
3. Apaga `login_attempts` com `at < agora - 86400`.
4. Apaga `server_alerts` com `created_at < agora - 30 dias`.
5. Apaga, com `secureDelete` no `vault/`, todo diretório em `<dataDir>/users/` sem linha correspondente em `users` (resto de uma exclusão interrompida).

### 8.6 Exclusão de aluno

`deleteStudent(server, userId, reason: 'self' | 'admin' | 'inactive')` em `apps/server/src/students.ts`:

1. Toma o lock do aluno e chama `openLocked(userId)` (seção 7.4), para ter os clientes e a conta Google.
2. Trava os agendadores do aluno.
3. `google.forgetCredentials()` (revoga o token no Google, melhor esforço, e apaga a entrada).
4. `moodle.logout()` e `guri.logout()`.
5. `close(userId)`.
6. `DELETE FROM users WHERE id = ?` (cascata apaga as sessões do app).
7. Apaga `<dataDir>/users/<userId>/` inteiro, com `secureDelete` em cada arquivo de `vault/` antes do `rm -rf`. Uma queda entre 6 e 7 é limpa pelo passo 5 do trabalho diário.
8. Log `{event:'student_deleted', reason}` sem matrícula nem `userId`.

## 9. Administrador (Fase M)

### 9.1 Conta

- Criada só pela CLI `apps/server/scripts/admin.ts`, com o script `admin` em `apps/server/package.json` (`node --import tsx scripts/admin.ts`).
- Comandos:
  - `create <username>`: `username` em `/^[a-z][a-z0-9_-]{2,31}$/`, diferente de qualquer matrícula (`/^\d+$/` é recusado pela regex). Pede a senha duas vezes no terminal sem eco (mínimo 12 caracteres). Gera o segredo TOTP (20 bytes aleatórios, base32 sem padding), imprime a URI `otpauth://totp/faculdoug:<username>?secret=<base32>&issuer=faculdoug&algorithm=SHA1&digits=6&period=30` e pede um código atual. Só grava se o código for válido.
  - `reset-totp <username>`: gera e confirma um segredo novo do mesmo jeito.
  - `reset-password <username>`: pede senha nova duas vezes.
  - `delete <username>`.
  - `list`: imprime username, criação e último login.
- Usuários da VM: `faculdoug` é dono do código em `/opt/faculdoug` (deploy); `faculdoug-app` roda o serviço e é dono de `/var/lib/faculdoug` (`User=` de `deploy/vps/faculdoug.service`). A CLI roda como `faculdoug-app`.
- A chave mestra chega à CLI pela entrada padrão quando ela é chamada com `--key-stdin` (só o root lê `/etc/faculdoug/master.key`). Sem `--key-stdin`, a CLI lê `FACULDOUG_MASTER_KEY_FILE`. Comando exato na VM:
  `sudo cat /etc/faculdoug/master.key | sudo -u faculdoug-app sh -c 'cd /opt/faculdoug/apps/server && FACULDOUG_DATA_DIR=/var/lib/faculdoug exec node --import tsx scripts/admin.ts --key-stdin create <username>'`
  A CLI sempre roda com `apps/server` como diretório corrente, porque `--import tsx` resolve o pacote a partir dele (igual ao `WorkingDirectory=` da unidade).
  Com `--key-stdin`, a senha e o código são lidos de `/dev/tty`.
- A lógica fica em `apps/server/src/admin/accounts.ts`, exportando `createAdmin(registry, masterKey, { username, password, totpSecret })`, `generateTotpSecret()`, e `totpCode(secret, nowMs)` (de `admin/totp.ts`); a CLI só lê o terminal e chama essas funções. O `global-setup` do E2E usa as mesmas funções para criar o admin de teste `e2e-admin`, e a fixture gera o código com `totpCode`.
- Hash: `scrypt` do `node:crypto` com `N=32768, r=8, p=1, keylen=32`, salt de 16 bytes, `maxmem` de 64 MiB, formato `scrypt$32768$8$1$<salt b64>$<hash b64>`, comparação com `timingSafeEqual`.

### 9.2 TOTP

`apps/server/src/admin/totp.ts`, RFC 6238: HMAC-SHA1, passo de 30 s, 6 dígitos, aceita os passos `t-1`, `t` e `t+1`. Um código só vale se o passo for maior que `totp_last_step`; ao aceitar, grava o passo. Sem dependência externa. Testes com os vetores do apêndice B da RFC 6238 (SHA1).

### 9.3 Login do admin

- `POST /api/admin/session {username, password, code}`: limite de tentativas (seção 8.4); confere senha e TOTP; falha em qualquer um responde `401 {error:'invalid_admin_credentials'}` e conta tentativa. Sucesso cria `app_sessions` com `admin_id`, validade fixa de 8 h (sem renovação), e devolve o cookie `faculdoug_admin` (mesmos atributos do cookie de aluno, `Max-Age=28800`).
- `POST /api/admin/session/logout` apaga a linha e expira o cookie.
- `GET /api/admin/session` → `{ authenticated: boolean, username? }`.
- Todas as rotas `/api/admin/*` além de login e estado exigem sessão de admin válida, senão `401 {error:'not_authenticated'}`.
- O cookie de admin nunca é aceito pelo despacho de aluno, e o cookie de aluno nunca é aceito pelas rotas de admin.

### 9.4 O que o admin vê e faz

- `GET /api/admin/students` → `[{ id, matricula, createdAt, lastSeenAt }]`, ordenado por `lastSeenAt` decrescente. Nada além disso: o admin não abre nenhuma base de aluno.
- `DELETE /api/admin/students/:id` → `deleteStudent(..., 'admin')`, `204`.
- `GET /api/admin/server/status` → a resposta atual de `/api/server/status`, sem a linha de backup.
- `GET /api/admin/server/alerts` → as 50 linhas mais recentes de `server_alerts`.
- `PUT /api/admin/google/client {json}` e `DELETE /api/admin/google/client` → seção 10.1.
- Front: rota `/admin` (fora de `/app`, sem o shell do aluno), com login (`[data-admin-login]`: usuário, senha, código) e, autenticado, uma página com três seções: `Alunos` (tabela `[data-admin-students]` com matrícula, cadastro, último acesso e o botão `Excluir`, que abre confirmação pedindo para digitar a matrícula), `Servidor` (o `ServerSection` atual, movido para `apps/web/src/routes/admin/`) com a lista de avisos, e `Google` (envio do JSON do cliente Web e estado). Botão `Sair` no topo.
- A seção `Servidor` sai das Configurações do aluno, e `server_alert` deixa de ser gravado em base de aluno.

## 10. Google com cliente Web (Fase M)

### 10.1 Cliente global

- O JSON do cliente Web (chave `web`) é enviado pelo admin. `parseClientJson` passa a aceitar só `web`, exige `client_id`, `client_secret` e que `redirect_uris` contenha `<FACULDOUG_PUBLIC_ORIGIN>/api/google/callback`; senão `400 {error:'invalid_client_json'}`. Guarda `{clientId, clientSecret}` na entrada `google-client` do cofre global.
- `GoogleAccount` (`apps/server/src/google/account.ts`) deixa de receber `GoogleCredentialStore`. O construtor recebe `client: () => { clientId: string; clientSecret: string } | null` (lê a entrada global, com cache invalidado por `PUT`/`DELETE` do admin) e `tokenEntry: KeyringEntry` (entrada `google-token` do cofre do aluno, com o mesmo JSON de hoje: `refreshToken`, `scopes`, `email`, `sub`). As regras de `adopt`, geração, revogação, `disconnect` e `forgetCredentials` continuam as atuais.
- `DELETE /api/admin/google/client` apaga a entrada. As contas conectadas dos alunos continuam guardadas, mas não sincronizam até um cliente existir de novo (o status do aluno mostra `no-client`).

### 10.2 Conectar

- `POST /api/google/connect` (rota de aluno): sem cliente global → `409 {error:'no_client'}`. Senão gera PKCE e `state` (32 bytes base64url), guarda num `Map` global do `ServerContext` `state → { userId, verifier, redirectUri, generation, expiresAt: agora + 10 min }` (`generation` é a geração atual da `GoogleAccount` do aluno). Cada `connect` apaga as entradas vencidas e a entrada anterior do mesmo aluno, então há no máximo um estado por aluno. e responde `{ authUrl }` com `redirect_uri` da seção 10.3, `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`, `hd=unipampa.edu.br` e os escopos atuais.
- O front navega na mesma aba: `window.location.assign(authUrl)`.
- `GET /api/google/callback` (global): isento da exigência de `X-Faculdoug` (só esse caminho e só `GET`). Exige o cookie `faculdoug_session` válido. Busca e remove o `state`; `state` ausente, vencido ou de outro `userId` → redireciona para `/app/configuracoes?google=erro`. Com `error` na query → `/app/configuracoes?google=cancelado`. Senão troca o código com o mesmo `redirectUri` guardado; se a geração da `GoogleAccount` mudou desde o `connect` (desconexão ou exclusão no meio), revoga o token recebido e redireciona com `?google=erro`; senão adota o token (a lógica atual de `adopt` e revogação do token anterior, dentro de `exclusive()`) e redireciona para `/app/configuracoes?google=conectado`.
- Removidos: listener loopback (`google/loopback.ts`), `connect/callback` colado, `connect/cancel`, `PUT/DELETE /api/google/client` de aluno, estados `connecting` de polling no front.
- Front `GoogleSection`: estados `no-client` (`O administrador ainda não configurou o Google neste servidor.`), `ready` (botão `Conectar Google`), `connected` (como hoje). Lê `?google=` uma vez e mostra o resultado em `[data-google-result]`: `conectado` → `Conta Google conectada.`; `cancelado` → `Conexão cancelada.`; `erro` → `Não consegui conectar. Tente de novo.`; depois remove o parâmetro da URL.

### 10.3 Endereço de retorno

- Requisição cujo `Host` é o host de `FACULDOUG_PUBLIC_ORIGIN`: `redirect_uri = <PUBLIC_ORIGIN>/api/google/callback`.
- Outro `Host` permitido (desenvolvimento, E2E): `redirect_uri = http://<Host>/api/google/callback`.
- O mock do Google (`packages/mock-unipampa/src/server.ts`, rota `/google/oauth/auth`) passa a aceitar `redirect_uri` `http(s)://<host>/api/google/callback` e redireciona para `${redirect}?code=…&state=…`.

### 10.4 Migração das contas Google

A conta Google ligada ao cliente Desktop atual não é migrada. O roteiro da seção 12.6 manda desconectar o Google na versão S antes do deploy da M (o que revoga o token), e o operador conecta de novo pelo cliente Web.

## 11. Dados públicos (Fase M)

### 11.1 RU

`ruMenu` vira um agendador global: o runner busca o cardápio uma vez (a lógica atual de `refreshRuMenu` até o parse) e depois percorre uma cópia da lista de contextos abertos de `Students`. Para cada um, pula se o contexto já saiu do mapa e chama `replaceRuWeek(student.db, week, now)` num try/catch próprio: a falha de um aluno registra `ru_menu_error {code:'db'}` e o laço segue para o próximo. `close(userId)` remove o contexto do mapa antes de fechar a base, então a exclusão não precisa travar o `ruMenu`. Um contexto aberto depois recebe a última semana buscada, guardada em memória no `ServerContext`, logo ao abrir. A tabela `ru_meals` continua na base do aluno, e `calendarQuery` não muda.

### 11.2 Biblioteca

`LibraryService` único no `ServerContext`. A busca e os exemplares são rotas globais que exigem sessão de aluno válida (verificada no app raiz, sem abrir contexto). `bibliography` é rota de aluno, porque lê as turmas do aluno, e usa o serviço global. A exclusão de aluno não chama `library.forget()`.

## 12. Operação

### 12.1 Estado do servidor e avisos

- `checkServerAlerts` grava em `registry.server_alerts`, não em base de aluno: cada `NewNotification` de `serverAlertNotifications` vira uma linha com `dedupe_key`, `title`, `body` e `created_at` dela (`INSERT OR IGNORE`); `kind`, `url` e `course_id` não são guardados.
- A linha de backup sai de `readServerStatus`, do tipo de resposta e do front. A regra de aviso `backup:<dia>` sai.

### 12.2 Backup

Removidos: `apps/server/src/backup.ts`, `backup.test.ts`, `deploy/vps/faculdoug-backup.service`, `deploy/vps/faculdoug-backup.timer`, a variável `FACULDOUG_BACKUP_DIR` e as menções no guia. O app não faz cópia de dados de aluno.

### 12.3 Instalação local para usuário final

Removidos: `apps/server/src/service/` (Windows e Linux), `apps/server/scripts/service.ts`, o script `service` do `package.json`, as seções do guia sobre instalação local e chaveiro. `pnpm dev` continua para desenvolvimento.

### 12.4 Unidade systemd

`deploy/vps/faculdoug.service`: troca `FACULDOUG_CREDENTIALS=file FACULDOUG_CREDENTIALS_KEY_FILE=%d/faculdoug-key` por `FACULDOUG_MASTER_KEY_FILE=%d/master-key` e `LoadCredential=faculdoug-key:/etc/faculdoug/credentials.key` por `LoadCredential=master-key:/etc/faculdoug/master.key`. Remove `FACULDOUG_BACKUP_DIR` da linha `Environment=`. Adiciona `TimeoutStopSec=30`. `isServerStatusActive` passa a ser `deployStateFile !== null || systemdUnit !== null`. `scripts/deploy.test.ts` acompanha.

### 12.5 Migração da instalação atual

Na inicialização da Fase M, antes de abrir o registro para requisições, `migrateLegacy(server)` em `apps/server/src/legacy.ts`:

1. Retomada: se existir `<dataDir>/legacy-migration.json` (`{id, matricula}`), a migração anterior foi interrompida. Executa os subpassos 2.3 a 2.7 com esses valores (todos são idempotentes) e segue para o passo 3.
2. Se existir `<dataDir>/faculdoug.db` e o registro não tiver usuários:
   1. abre a base só para leitura, lê `meta.username` e fecha;
   2. `meta.username` ausente (instalação sem login): aplica `secureDelete` em `faculdoug.db`, `-wal` e `-shm`, registra `{event:'legacy_migrated', empty:true}` e segue para o passo 3. Senão, gera o `id` e grava `legacy-migration.json` com escrita atômica;
   3. move para `<dataDir>/users/<id>/` cada um de `faculdoug.db`, `faculdoug.db-wal` e `faculdoug.db-shm` que ainda exista na origem (criando o diretório se preciso);
   4. cria o usuário com essa matrícula, `terms_version = NULL`, `created_at = last_seen_at = agora` (`INSERT OR IGNORE`);
   5. abre a base movida e apaga as linhas `kind='server_alert'` de `notifications` e as chaves `meta` `google_email`, `google_sub`, `google_auth_problem`;
   6. grava `auth_problem_moodle` e `auth_problem_guri` como `session_expired` e fecha a base;
   7. apaga `legacy-migration.json` e registra `{event:'legacy_migrated'}`.
3. Se existir `<dataDir>/credentials/`, aplica `secureDelete` em cada arquivo e remove o diretório.

O operador entra de novo (aceitando os termos) e encontra os dados de antes.

### 12.6 Roteiro de deploy da Fase M (VPS)

Executado pelo auditor com o operador presente, nesta ordem:

1. Na versão S em produção, o operador clica `Desconectar` no Google (revoga o token antigo).
2. `sudo systemctl stop faculdoug-deploy.timer`.
3. Merge do PR da Fase M na `dev` e da release na `main` (por ordem do operador).
4. `sudo systemctl stop faculdoug`. Cópia pontual de segurança, fora do app: `sudo apt-get install -y sqlite3` (se ausente), `sudo install -d -m 0700 /root/faculdoug-pre-m`, `sudo sqlite3 /var/lib/faculdoug/faculdoug.db ".backup /root/faculdoug-pre-m/faculdoug.db"`, `sudo cp -a /etc/systemd/system/faculdoug.service /root/faculdoug-pre-m/` e `sudo -u faculdoug git -C /opt/faculdoug rev-parse HEAD | sudo tee /root/faculdoug-pre-m/sha`. Confere que `/root/faculdoug-pre-m/sha` tem 40 caracteres hexadecimais antes de seguir.
5. Na VM: `sudo -u faculdoug git -C /opt/faculdoug pull --ff-only`, `sudo -u faculdoug pnpm -C /opt/faculdoug install --frozen-lockfile`, `sudo -u faculdoug pnpm -C /opt/faculdoug build`.
6. `sudo sh -c 'umask 077; openssl rand -hex 32 > /etc/faculdoug/master.key'`.
7. Copia `deploy/vps/faculdoug.service` para `/etc/systemd/system/`, `sudo systemctl disable --now faculdoug-backup.timer`, remove `faculdoug-backup.service` e `faculdoug-backup.timer` de `/etc/systemd/system/`, `sudo systemctl daemon-reload`, `sudo systemctl start faculdoug`.
8. Confere `journalctl -u faculdoug` com `legacy_migrated` e `GET /api/health` 200.
9. Cria o admin com a CLI (seção 9.1) e envia o JSON do cliente Web pela área `/admin`.
10. O operador entra, aceita os termos, confere os dados e conecta o Google.
11. Com o passo 10 conferido: `sudo shred -u /etc/faculdoug/credentials.key`, `sudo rm -rf /var/lib/faculdoug-backup`, `sudo shred -u /root/faculdoug-pre-m/faculdoug.db` e `sudo rm -rf /root/faculdoug-pre-m`.
12. `sudo systemctl start faculdoug-deploy.timer`.
13. O operador troca a senha da Unipampa (ela já esteve guardada em disco antes desta change).

Rollback, se o passo 8, 9 ou 10 falhar (antes do passo 11): `sudo systemctl stop faculdoug`; `sudo -u faculdoug git -C /opt/faculdoug reset --hard $(sudo cat /root/faculdoug-pre-m/sha)`, `sudo -u faculdoug pnpm -C /opt/faculdoug install --frozen-lockfile` e `sudo -u faculdoug pnpm -C /opt/faculdoug build`; `sudo cp -a /root/faculdoug-pre-m/faculdoug.service /etc/systemd/system/`; `sudo install -o faculdoug-app -g faculdoug-app -m 0600 /root/faculdoug-pre-m/faculdoug.db /var/lib/faculdoug/faculdoug.db`; `sudo rm -rf /var/lib/faculdoug/registry.db* /var/lib/faculdoug/users /var/lib/faculdoug/vault`; `sudo systemctl daemon-reload` e `sudo systemctl start faculdoug`. As unidades de backup não voltam. A chave antiga ainda existe (o passo 11 não rodou); o operador entra de novo na versão S e, se quiser o Google, reenvia o JSON do cliente Desktop. O timer de deploy fica parado até um revert da release na `main`.

### 12.7 Homologação (Fase H)

- Acesso dos 4 alunos convidados: compartilhamento do nó `faculdoug-vps` pelo Tailscale (convite por link, um por aluno). Se o aluno compartilhado não alcançar o HTTPS do `tailscale serve`, o plano B é convidar o aluno para a tailnet com uma regra de ACL que libera só `faculdoug-vps:443`.
- Critérios, ao longo de 7 dias corridos com os 5 alunos:
  1. os 5 entram, aceitam os termos e veem só os próprios dados (o auditor compara a matrícula e uma cadeira exibida com cada aluno);
  2. GURI e Moodle sincronizam para os 5, sem `session_expired` que não tenha causa explicada (iPhone fora do ar, logout, troca de senha);
  3. pelo menos 2 alunos conectam o Google e veem e-mail, Chat e Agenda;
  4. pelo menos 1 aluno lê o formulário de entrega de uma tarefa (sem enviar);
  5. "Sair" e entrar de novo mantém os dados para pelo menos 1 aluno;
  6. o admin lista os 5 e exclui uma conta de um aluno que aceitou ser excluído e entrar de novo;
  7. nenhum `PARKED`, nenhum erro `internal` no log sem causa corrigida.
- Resultado registrado no PR da Fase M como comentário de homologação.

## 13. Front (resumo dos pontos de contato)

- `apps/web/src/lib/api.ts`: `login(username, password, acceptTerms?)` com o novo tipo de resposta; `logoutKeep()` (`POST /api/session/logout`); `acceptTerms(version)`; remover `resumeSync`, `putGoogleClient`, `deleteGoogleClient`, `pasteGoogleCallback`, `cancelGoogleConnect`, `getServerStatus` de aluno; novo módulo `apps/web/src/lib/admin-api.ts` para as rotas de admin.
- Tratamento global de 401: a função `handleAuthResponse(status, code)` em `api.ts` é chamada por `request()`, pelo erro do XHR de `submitAssignment` e por `downloadMailAttachment`. Resposta `401` com `error === 'not_authenticated'` invalida a consulta de sessão (`queryClient.invalidateQueries({queryKey: keys.session})`), o que faz `RequireSession` levar ao `/login`. `403 terms_required` faz o mesmo, levando a `/termos`.
- `RequireSession`: sem sessão → `/login`; com sessão e `termsAccepted === false` → `/termos`.
- `ShellBanners`: banners `expired-moodle`, `expired-guri`, `invalid-moodle`, `invalid-guri`, `captcha-guri` (textos da seção 6.3), `google-reconnect` (atual); remover `keyring`.
- `SettingsPage`: botões `Sair` e `Sair e apagar dados` (seções 6.5 e 6.6); sem `ServerSection`.
- `LoginPanel`: seções 6.1 e 8.3; link `Termos de uso`.
- Novas rotas: `/termos` (pública e de aceite), `/admin`.
- Os novos elementos seguem `docs/design-system.md`: diálogos com `HtmlDialog` e as classes `modal-backdrop`/`modal-panel glass-surface`; a página `/admin` usa o fundo e o vidro do app, sem o shell do aluno.

## 14. Testes e mock

### 14.1 Mock da Unipampa

- `GET /moodle/my/`: com sessão autenticada, devolve o dashboard atual (`fixtures/moodle/dashboard.html`); sem, redireciona para `/moodle/login/index.php`.
- `GET /moodle/login/logout.php?sesskey=`: apaga a sessão do cookie e redireciona para `/moodle/`.
- `GET /guri/ptl/sistema/logout`: marca a sessão como não autenticada e redireciona para `/guri/ptl/sistema/showLoginAluno`.
- Segundo aluno de teste: `TEST_STUDENT_2 = { username: '0000000001', password: 'senha-teste-2', moodleUserId: 3 }`, com dados próprios em fixtures: um curso Moodle com nome `CADEIRA DO ALUNO DOIS` e uma turma GURI com o mesmo nome. O mock passa a guardar o aluno de cada sessão e serve os dados daquele aluno.
- Cenário `guri-down`: o POST de login do GURI responde 503. Cenário `moodle-down`: o POST de login do Moodle responde 503.
- Os contadores `moodleLoginPosts` e `guriLoginPosts` continuam e são usados para provar que nenhum login acontece fora de `POST /api/session`.
- O OAuth do Google aceita o `redirect_uri` da seção 10.3.

### 14.2 Testes de servidor

- `apps/server/src/test-support/context.ts`: helper único `createTestServer(opts)` que cria `dataDir` temporário, chave mestra temporária, `ServerContext`, app raiz e um `loginAs(username, password)` que devolve o cookie. Os arquivos de teste que hoje montam `AppContext` à mão passam a usá-lo.
- Teste de isolamento `apps/server/src/isolation.test.ts` (obrigatório, no CI):
  1. dois alunos (`0000000000` e `0000000001`) entram e sincronizam contra o mock;
  2. para cada rota de aluno de leitura, a resposta com o cookie do aluno 1 não contém `CADEIRA DO ALUNO DOIS` e a do aluno 2 contém;
  3. uma nota criada pelo aluno 1 não aparece para o aluno 2, e `PATCH`/`DELETE` com o id dela pelo aluno 2 respondem 404;
  4. o cookie do aluno 1 após "Sair" responde 401;
  5. o cookie de admin responde 401 em todas as rotas de aluno, e o cookie de aluno responde 401 em todas as rotas de admin;
  6. `GET /api/admin/students` não traz nenhum campo além de `id`, `matricula`, `createdAt`, `lastSeenAt`;
  7. excluir o aluno 2 pelo admin não muda nenhuma resposta do aluno 1 e apaga `users/<id2>/`.
- Teste "sem senha em disco": depois de login, sync e "Sair" de um aluno, nenhum arquivo sob `dataDir` contém a senha de teste em UTF-8, nem em Latin-1, nem em base64 (busca nos bytes de todos os arquivos, inclusive WAL).
- Teste "sem login em segundo plano": depois do login, com `expired-session` no mock, uma execução de sync termina com a pausa `session_expired` e os contadores de login do mock não aumentam.

### 14.3 E2E

- `fixture.ts`: `loginViaApi` passa a capturar o `Set-Cookie` da resposta e o injeta no agent-browser com `agent-browser cookies set faculdoug_session <valor> --url <APP_URL> --httpOnly` (agent-browser 0.14.0; `APP_URL` de `e2e/support/ab.ts`), antes de abrir a primeira página. O `beforeEach` apaga a conta do aluno de teste com `DELETE /api/session` usando o cookie atual (ignorando 401) e entra de novo com `acceptTerms = TERMS_VERSION`.
- `connectGoogle` da fixture passa a enviar o cliente Web pelo admin (um admin de teste criado no `global-setup` pela função interna da CLI, sem TTY) e a seguir o redirecionamento na mesma aba.
- Specs novas: `terms.spec.ts`, `admin.spec.ts`, `session-expiry.spec.ts` (banner, re-login, entrega com re-login sem perder o arquivo), `multi-user.spec.ts` (dois navegadores, sessões `e2e-multi-a` e `e2e-multi-b`, cada um vê só a própria cadeira).
- Specs que mudam: `login`, `settings`, `home` (banner), `submission`, `google-account`, `server-status` (vira parte de `admin`), `journey`, `shell`, `landing`, `attendance` (captcha).

## 15. Logs e observabilidade

- Eventos novos: `login_accepted {moodle, guri}` (desfechos por fonte), `login_rejected {reason}`, `login_rate_limited {kind}`, `session_expired {source}`, `student_deleted {reason}`, `legacy_password_removed`, `legacy_migrated`, `admin_login {ok}`, `terms_accepted`.
- `accessLog` troca o segmento depois de `/api/admin/students/` por `:id` antes de gravar o `path`.
- Nenhum log contém matrícula, `userId`, senha, cookie, token, e-mail ou nome. `LOG_REDACT` ganha `res.headers["set-cookie"]`, `*.token`, `code` (já existe) e `*.code`.
- `sync_finished` continua sem identificação do aluno.

## 16. Segurança e isolamento

- Senha: só no corpo da requisição de login, numa variável local; o teste "sem senha em disco" e a revisão do diff garantem.
- Sessões da Unipampa: cifradas por aluno com chave derivada da chave mestra; a chave mestra fica fora de `dataDir` e do disco de dados no campus. Quem tem root na VM e a chave pode decifrar sessões, que expiram em 4 h sem uso e não revelam a senha.
- Isolamento: o app de aluno só enxerga o próprio contexto; o registro não é alcançável por rota de aluno; teste de isolamento no CI.
- CSRF: `X-Faculdoug: 1` e `Origin` em toda mutação; o callback do Google é `GET`, não muda nada além do vínculo do próprio aluno e exige `state` do mesmo aluno.
- Admin: senha scrypt, TOTP com anti-reuso, limite de tentativas, sessão de 8 h, nenhum acesso a dados de aluno.

## 17. Riscos

| Risco | Mitigação |
|---|---|
| GURI ou Moodle passam a derrubar sessões mais cedo | Pausa `session_expired` com aviso; o evento `session_expired` no log mostra a frequência na homologação |
| Muitos alunos saindo pelo mesmo IP disparam captcha do GURI | Semáforo de 2 sincronizações simultâneas; captcha vira aviso de re-login |
| iPhone do operador (proxy do Moodle) fora do ar por mais de 4 h | Sessões do Moodle expiram e pedem re-login; no campus o Moodle é acessado direto |
| Compartilhamento do Tailscale não alcança o HTTPS | Plano B de convite com ACL (seção 12.7) |
| Contextos todos abertos não escalam para o campus | Fora desta change; a change do campus trata contextos ociosos |
| O `409 terms_required` revela se uma matrícula já tem conta, sem limite | Aceito na homologação (só a tailnet alcança o servidor); a change do campus passa a contar o 409 no limite por IP |
| Cinco senhas erradas travam a matrícula de outra pessoa por 15 minutos | Consequência aceita do limite definido pelo operador |

## 18. Termos de uso (texto normativo, versão 1)

**Termos de uso do faculdoug**

O faculdoug é um projeto de aluno, não é um sistema oficial da Unipampa. Ele junta num lugar só os seus dados do GURI, do Moodle e, se você quiser, do seu Google institucional.

**Sua senha.** O faculdoug não guarda a sua senha. Ela é usada só no momento em que você entra, para abrir uma sessão no Moodle e no GURI, e é descartada logo depois. O que fica guardado são essas sessões, cifradas. Elas expiram sozinhas depois de algumas horas sem uso, e então o faculdoug pede que você entre de novo.

**O que fica guardado.** Uma cópia dos seus dados acadêmicos (cadeiras, tarefas, prazos, frequência, histórico, horas complementares), as suas anotações e links, e, se você conectar o Google, uma cópia dos seus e-mails, conversas do Chat e eventos da Agenda. Esses dados ficam num arquivo só seu, separado dos outros alunos, num servidor mantido por um aluno. Outros alunos nunca veem os seus dados.

**O administrador.** A área de administração mostra só a lista de matrículas cadastradas, com a data de cadastro e do último acesso, e permite excluir uma conta. Ela não mostra nenhum dado seu. Quem mantém o servidor tem acesso técnico à máquina e, por isso, poderia ler os arquivos guardados nela; as sessões do Moodle, do GURI e do Google ficam cifradas.

**Exclusão.** Você pode apagar tudo a qualquer momento em Configurações, no botão "Sair e apagar dados". Se você ficar 180 dias sem entrar, a sua conta e todos os seus dados são apagados automaticamente. Dados apagados não podem ser recuperados.

**Envio de trabalhos e mensagens.** O faculdoug só envia trabalhos no Moodle, e-mails ou mensagens no Chat quando você pede, na hora.

**Mudanças.** Se estes termos mudarem, o faculdoug pede que você leia e aceite de novo antes de continuar.
