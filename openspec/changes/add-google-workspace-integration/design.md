# Design: integração Google Workspace (Agenda, E-mail e Chat)

> Executor: leia este documento inteiro antes da primeira task. As regras de `openspec/changes/build-faculdoug-app/design.md` continuam valendo onde este documento não diz o contrário. As principais são: §6.10 (banco e transação sem rede), §7.2 (segurança da API), §10 (gates e E2E) e §14 (protocolo executor ↔ auditor). Quando os dois divergem, prevalece este.

## 1. Context

- A conta institucional `@unipampa.edu.br` é Google Workspace. O aprovador criou na organização um projeto de teste com tela de consentimento "Interno", as APIs Gmail, Calendar e Chat ativadas e um cliente OAuth do tipo "App para computador".
- Uma sondagem, só leitura e fora do repositório, confirmou:
  - o fluxo loopback com PKCE: servidor HTTP efêmero em `127.0.0.1:<porta 0>`, redirect `http://127.0.0.1:<porta>` (raiz, sem path) e `prompt=select_account consent`;
  - a emissão do refresh token;
  - leitura com 200 em `gmail/v1/users/me/profile`, `messages.list`, `calendar/v3/users/me/calendarList`, `calendars/primary/events`, `chat/v1/spaces` e `spaces/*/messages`.
- Fatos da documentação oficial usados aqui (consultada em 30/11/2026):
  - **OAuth:**
    - cliente Desktop é público e o `client_secret` é opcional na troca do código;
    - PKCE é obrigatório na prática;
    - autorização incremental não é suportada para installed apps;
    - o refresh token expira após 6 meses sem uso ou quando revogado;
    - o limite é 100 refresh tokens por conta e cliente, e o mais antigo é invalidado sem aviso;
    - revogação por `POST https://oauth2.googleapis.com/revoke`.
  - **Gmail:**
    - custos em unidades: `messages.list` 5, `messages.get` (`format=metadata`) 20 e `format=full` 60, `messages.modify` 5, `messages.send` 100;
    - limite de 6.000 unidades/min por usuário;
    - resposta em thread exige `threadId`, `In-Reply-To`, `References` e `Subject` igual ao da thread;
    - o envio vai em `raw` (RFC 2822 em base64url).
  - **Calendar:**
    - `singleEvents=true` expande recorrências;
    - `syncToken` não combina com `timeMin`/`timeMax`;
    - dia inteiro usa `start.date`, e evento com hora usa `start.dateTime`;
    - campos de convite: `attendees[].self`, `attendees[].responseStatus` (`needsAction|declined|tentative|accepted`) e `organizer.self`;
    - quota de 600 requisições/min por usuário.
  - **Chat (user auth):**
    - `spaces.list` aceita `chat.spaces.readonly`, `messages.list` aceita `chat.messages.readonly` e `messages.create` aceita `chat.messages.create`;
    - não há sync token: a leitura incremental usa `filter=createTime > "RFC3339"`;
    - `sender.displayName` só vem preenchido em DM ou quando o remetente é membro do espaço;
    - `requestId` torna `messages.create` idempotente;
    - o limite é 1 escrita/s por espaço.
  - **Admin:** o admin do Workspace pode bloquear apps, inclusive internos. Nesse caso o consentimento devolve erro.

## 2. Goals / Non-Goals

**Goals:** os itens de `proposal.md` "What Changes", em quatro etapas (G1 a G4), sem dependência nova e sem nenhum segredo no repositório.

**Non-Goals:** os de `proposal.md`. Em especial: nada de escrita no Google Agenda, nada de anexos, nada de push em tempo real e nada de redesenho visual.

## 3. Decisões

| # | Decisão | Alternativas descartadas |
|---|---|---|
| D1 | Cada aluno carrega o JSON do **próprio** cliente OAuth Desktop em Configurações. O servidor guarda `{clientId, clientSecret}` no chaveiro. | Cliente embutido no repo (vaza segredo e exige app Externo verificado); variável de ambiente (fica em arquivo ou histórico de shell). |
| D2 | O callback OAuth usa um **servidor HTTP efêmero** em `127.0.0.1:0`, path `/`, igual à sondagem. O servidor fecha depois do callback ou em 5 min. | Callback no próprio servidor do app em `/oauth/callback`: path no redirect loopback não foi verificado, e o callback teria que fugir do header `X-Faculdoug`. |
| D3 | O conjunto de escopos é calculado pelas etapas **implementadas** (§5.3). Uma etapa nova pede reconexão com a lista inteira. | Autorização incremental (não suportada para installed apps); pedir todos os escopos já na G1 (pede acesso que o app ainda não usa). |
| D4 | A Agenda funciona por **retrato de janela fixa** (hoje − 31 dias até hoje + 180 dias), substituído numa transação a cada sincronização. | `syncToken`, que é incompatível com `timeMin`/`timeMax` e traz eventos de anos. |
| D5 | O E-mail funciona por **retrato da caixa de entrada**: os 200 ids mais novos com `labelIds=INBOX`, mais o conjunto de não lidos. Só ids novos pedem `messages.get` com `format=metadata`. | `history.list`: mais complexo, expira em cerca de 1 semana e exige full sync de qualquer jeito. |
| D6 | O corpo do e-mail é buscado **na hora** de abrir (`format=full`) e não é gravado no banco. | Gravar corpos: mais dado pessoal em disco, sem ganho, porque leitura offline não é objetivo. |
| D7 | O HTML do e-mail é mostrado num `iframe` com `sandbox` sem `allow-scripts` nem `allow-same-origin`, `srcdoc` e CSP própria. Imagens remotas ficam bloqueadas até o clique em "Mostrar imagens". | Sanitizador (dependência nova); renderizar no DOM do app (XSS). |
| D8 | A classificação usa uma **lista ordenada de regras** editáveis, em que a primeira que casa vence. A lista começa com regras-semente, inclusive a regra especial "assunto cita uma cadeira do semestre". | Classificador estatístico ou IA (opaco e fora do escopo); detectar professor pelo Moodle (origem do e-mail não verificada). |
| D9 | O Google tem **agendador próprio**, a cada 5 min, independente do agendador de 30 min da Unipampa. | Juntar no agendador de 30 min: e-mail e Chat ficariam com até 30 min de atraso. |
| D10 | O Chat faz consulta a cada 5 min em segundo plano e a cada 10 s com a conversa aberta. "Visto" é estado local do app. | Pub/Sub ou Workspace Events (exigem infraestrutura hospedada); escopo `chat.users.readstate` (mais um escopo, e o local basta). |
| D11 | Escopos mínimos por etapa: `gmail.modify` na G2 (ler, marcar como lido e, na G3, enviar: `messages.send` aceita `gmail.modify`), e `chat.spaces.readonly` + `chat.messages.readonly` + `chat.messages.create` na G4. Mais `openid email` desde a G1. A G3 não pede reconexão. | `gmail.send` separado na G3: forçaria mais uma reconexão sem reduzir privilégio, porque `gmail.modify` já permite enviar; `chat.messages`: cobre ler e enviar, mas é Restricted e mais amplo; `gmail.readonly` na G2 não permite marcar como lido. |
| D12 | Envio de e-mail só em texto simples, com `clientId` (UUID gerado no front) para impedir envio duplicado. O app nunca reenvia sozinho. | HTML no envio (fora do escopo); reenvio automático (risco de duplicar e-mail real). |

## 4. Estrutura (arquivos novos e tocados)

```text
packages/core/src/google/
  oauth.ts          # PKCE, URL de autorização, troca de código, refresh, revogação, decodificação do id_token
  client.ts         # GoogleClient: fetch autenticado, refresh single-flight, mapeamento de erros
  calendar.ts       # calendarList + events -> GoogleEventRow[]
  gmail.ts          # list, metadata, full, modify, send
  mime.ts           # parse do payload (texto/HTML, anexos) e montagem RFC 2822 de envio
  classify.ts       # regras de classificação do e-mail
  chat.ts           # spaces, messages.list, messages.create
  sync.ts           # runGoogleSync (agenda, e-mail, chat por etapas)
packages/core/src/db/repositories/google-*.ts, mail-*.ts, chat-*.ts
packages/core/src/queries/mail.ts, chat.ts (calendar.ts tocado)
apps/server/src/google/
  loopback.ts       # servidor efêmero do callback
  credentials.ts    # entradas do chaveiro Google
  scheduler.ts      # agendador Google (5 min)
apps/server/src/routes/google.ts, mail.ts, chat.ts
apps/web/src/routes/app/InboxPage.tsx (+ MailTab.tsx, ChatTab.tsx, MailReader.tsx, Composer.tsx, RulesSheet.tsx)
apps/web/src/components/app/settings/GoogleSection.tsx
packages/mock-unipampa/src/google-data.ts (+ rotas /google/* em server.ts)
scripts/smoke-google.ts
```

Os nomes de arquivo dentro dessas pastas são sugestão (o executor PODE dividir de outro jeito, §14 do MVP). Os contratos de API, tabelas, textos e regras abaixo são fixos.

## 5. Conta Google (G1)

### 5.1 Cliente OAuth

- `PUT /api/google/client {json: string}`:
  - o servidor faz `JSON.parse` e lê `installed` (rejeita `web`);
  - exige `client_id` terminando em `.apps.googleusercontent.com` e `client_secret` string não vazia;
  - inválido: 400 `{error:'invalid_client_json'}`.
- Grava no chaveiro `new Entry('faculdoug', 'google-client')` com `JSON.stringify({clientId, clientSecret})`. O JSON enviado **nunca** é gravado em disco, no SQLite ou em log.
- O front lê o arquivo escolhido em `<input type="file" accept="application/json">` com `file.text()` e envia o conteúdo. O arquivo não sai da máquina.
- `DELETE /api/google/client`: faz a mesma rotina de `DELETE /api/google/connection` (§5.5) e depois apaga a entrada `google-client`.

### 5.2 Conectar

`POST /api/google/connect`:
- sem cliente: 409 `{error:'client_missing'}`;
- já existe conexão em andamento: o servidor fecha o listener anterior e abre outro.

`POST /api/google/connect/cancel`: fecha o listener em andamento (se houver) e zera `connecting`. Não toca em token, cliente nem dados. 204 sempre.

Passos:
1. Gera `verifier` (32 bytes aleatórios em base64url), `challenge = base64url(SHA-256(verifier))` via `crypto.subtle` e `state` (16 bytes).
2. Sobe o listener efêmero (`apps/server/src/google/loopback.ts`) com `http.createServer` em `127.0.0.1`, porta `0`. Só um `GET /` com o parâmetro `state` ou `error` consome o callback: confere `state`, responde HTML curto e fecha. `GET /` sem esses parâmetros (por exemplo, prefetch) responde 400 sem fechar. Qualquer outro path responde 404. Timeout de 5 min.
3. Responde 200 `{authUrl}` com `https://accounts.google.com/o/oauth2/v2/auth?client_id&redirect_uri=http://127.0.0.1:<porta>&response_type=code&scope=<escopos §5.3 separados por espaço>&code_challenge&code_challenge_method=S256&state&prompt=select_account consent&access_type=offline`.
4. O front abre `authUrl` com `window.open(authUrl, '_blank', 'noopener')`.
5. No callback:
   - com `code`: o servidor troca em `POST https://oauth2.googleapis.com/token` (`code`, `client_id`, `client_secret`, `code_verifier`, `grant_type=authorization_code` e o `redirect_uri` idêntico);
   - decodifica o payload do `id_token` (sem verificar assinatura: o token veio direto do endpoint do Google por TLS) e lê `email` e `sub`;
   - se já havia um token guardado, revoga o refresh token antigo (melhor esforço, como §5.5 passo 2);
   - se `meta.google_sub` existe e é diferente do novo `sub` (outra conta), apaga os dados Google como §5.5 passo 4, mantendo `mail_rules`;
   - grava no chaveiro `new Entry('faculdoug','google-token')` com `JSON.stringify({refreshToken, scopes: string[], email, sub})`;
   - grava `meta.google_email` e `meta.google_sub`, limpa `meta.google_auth_problem` e dispara uma sincronização Google.
6. HTML do callback, sempre em pt-BR e sem dados:
   - sucesso: "Conta Google conectada. Pode fechar esta aba e voltar ao FaculDoug.";
   - `error=access_denied`: "Você cancelou a conexão. Pode fechar esta aba.";
   - `error=admin_policy_enforced` ou `org_internal`: "A Unipampa bloqueou este app para a sua conta. Veja a seção Conta Google do README.";
   - outro erro, `state` inválido ou troca falha: "Não deu para conectar. Feche esta aba e tente de novo em Configurações.".
   - O código do erro vai para `connectError` em memória, lido por `GET /api/google/status`.
7. Sem refresh token na resposta da troca: trata como erro `no_refresh_token`. Não acontece com installed app, mas fica tratado.

### 5.3 Escopos e funcionalidades

```ts
// packages/core/src/google/oauth.ts
export const GOOGLE_FEATURES = {
  agenda: ['https://www.googleapis.com/auth/calendar.readonly'],                 // G1
  email: ['https://www.googleapis.com/auth/gmail.modify'],                       // G2 (leitura, marcar como lido e, desde a G3, envio)
  chat: ['https://www.googleapis.com/auth/chat.spaces.readonly',
         'https://www.googleapis.com/auth/chat.messages.readonly',
         'https://www.googleapis.com/auth/chat.messages.create'],               // G4
} as const;
export type GoogleFeature = keyof typeof GOOGLE_FEATURES;
export const IMPLEMENTED_FEATURES: GoogleFeature[] = ['agenda']; // cada etapa acrescenta a sua
export const BASE_SCOPES = ['openid', 'email'];
```

- Escopos pedidos no connect: `BASE_SCOPES` mais a união dos escopos de `IMPLEMENTED_FEATURES`.
- `grantedFeatures` traz as funcionalidades com **todos** os seus escopos dentro de `scopes` concedidos. O Google devolve `email` e `openid` normalizados como `https://www.googleapis.com/auth/userinfo.email` e `openid`; a comparação usa a lista devolvida em `scope` da troca.
- `missingFeatures` = `IMPLEMENTED_FEATURES − grantedFeatures`.
- Funcionalidade sem escopo não sincroniza, e a tela correspondente mostra "Reconecte sua conta Google em Configurações para liberar {nome}." com o botão "Reconectar", que abre `/app/configuracoes` (onde a seção Conta Google mostra o "Reconectar" do §12.2, item 5). Nomes: agenda "a Agenda", email "o E-mail", chat "o Chat". O aviso só aparece com a conta conectada e a funcionalidade implementada e não concedida.

### 5.4 Token de acesso

- O access token vive só em memória no `GoogleClient`, com `expiresAt = now + expires_in − 60 s`.
- O refresh (`grant_type=refresh_token`) é single-flight: chamadas concorrentes esperam a mesma promise.
- Resposta `400 invalid_grant` no refresh, ou `401` numa API depois de um refresh bem-sucedido, lança `GoogleAuthError('reconnect_required')`. O sync grava `meta.google_auth_problem = 'reconnect_required'`, cria `sync_error` com source `google` e pausa o agendador Google até um novo connect.
- `403` com `reason` em `insufficientPermissions` ou `ACCESS_TOKEN_SCOPE_INSUFFICIENT` vira `GoogleApiError('scope_missing')` e só pula aquela funcionalidade.
- `403` com `reason` em `accessNotConfigured` ou `SERVICE_DISABLED` (API não ativada no projeto do aluno, ou serviço desligado pela organização) vira `GoogleApiError('api_disabled')`: pula aquela funcionalidade, com `error_code='api_disabled:<feature>'`. Configurações mostra "A API {Google Calendar|Gmail|Google Chat} não está ativada no seu projeto. Veja o passo 3 do README." enquanto o último `error_code` for esse.
- `429`, ou `403` com `reason` em `rateLimitExceeded` ou `userRateLimitExceeded`: espera 2 s, 4 s e 8 s e repete, no máximo 3 vezes. Depois disso, `error_code='google_rate_limited'`.
- Erro de rede ou timeout: `error_code='network'`, sem pausa.

### 5.5 Desconectar e apagar

`DELETE /api/google/connection`, em ordem:
1. trava o agendador Google e espera a execução em curso;
2. `POST https://oauth2.googleapis.com/revoke` com o refresh token, como melhor esforço: falha só gera log `google_revoke_failed`, sem token;
3. apaga a entrada `google-token`;
4. numa transação, apaga `google_events`, `mail_messages`, `chat_messages`, `chat_spaces` e as chaves `meta.google_*`. `mail_rules` fica: são preferências do aluno;
5. destrava. Resposta 204.

`DELETE /api/session` (rotina `wipeData` do MVP): o passo 1 trava também o agendador Google e espera a execução Google em curso; depois do passo de apagar a credencial da Unipampa, apaga também `google-token` (com revogação de melhor esforço) e `google-client`. Como o banco é apagado inteiro, `mail_rules` some junto.

### 5.6 Chaveiro

- Entradas novas: `faculdoug`/`google-client` e `faculdoug`/`google-token`. Mesma política do MVP §7.3: sem chaveiro, o modo é `memory`, e `GET /api/google/status` devolve `keyring:'unavailable'`. Nesse caso a Configurações mostra "Sem chaveiro do sistema: a conta Google será desconectada quando o faculdoug fechar.".
- `FACULDOUG_CREDENTIALS=memory` (testes e E2E) vale também para as entradas Google.
- Aviso no README: o chaveiro é do usuário do sistema, não da cópia do repositório. Duas cópias do faculdoug na mesma máquina compartilham as entradas.

### 5.7 Configuração

| Variável | Padrão | Uso |
|---|---|---|
| `GOOGLE_BASE_URL` | vazio | Se definida, todo endpoint Google vira `${GOOGLE_BASE_URL}/<serviço>/...` (§9). Só testes e E2E usam. |
| `FACULDOUG_GOOGLE_SYNC_INTERVAL_MS` | `300000` | intervalo do agendador Google; o E2E usa o padrão e dispara com `POST /api/google/sync` |

Endpoints reais (com `GOOGLE_BASE_URL` vazio):

| Serviço | Base real | Base com mock |
|---|---|---|
| auth | `https://accounts.google.com/o/oauth2/v2/auth` | `${B}/oauth/auth` |
| token | `https://oauth2.googleapis.com/token` | `${B}/oauth/token` |
| revoke | `https://oauth2.googleapis.com/revoke` | `${B}/oauth/revoke` |
| calendar | `https://www.googleapis.com/calendar/v3` | `${B}/calendar/v3` |
| gmail | `https://gmail.googleapis.com/gmail/v1` | `${B}/gmail/v1` |
| chat | `https://chat.googleapis.com/v1` | `${B}/chat/v1` |

### 5.8 HTTP

- `GoogleClient` usa o `HttpClient` do core (`createFetchHttpClient`, timeout de 30 s, sem cookies relevantes) envolvido em `withThrottle` por host: gmail 250 ms, calendar 100 ms e chat 100 ms.
- Todas as chamadas usadas são `GET` ou `POST`. O corpo JSON vai como string com `content-type: application/json`.
- Base64url e SHA-256 no core usam `TextEncoder`, `btoa`/`atob` e `crypto.subtle`, sem `Buffer`: o core continua sem dependência exclusiva de Node.

## 6. Banco

### 6.1 M6 (G1)

```sql
CREATE TABLE sync_runs_new (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL CHECK (source IN ('moodle','guri','google')), started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, error_code TEXT);
INSERT INTO sync_runs_new (id, source, started_at, finished_at, ok, error_code) SELECT id, source, started_at, finished_at, ok, error_code FROM sync_runs;
DROP TABLE sync_runs;
ALTER TABLE sync_runs_new RENAME TO sync_runs;
CREATE TABLE google_events (id TEXT PRIMARY KEY, calendar_id TEXT NOT NULL, calendar_name TEXT NOT NULL, calendar_color TEXT, title TEXT NOT NULL, all_day INTEGER NOT NULL, start_at INTEGER, end_at INTEGER, start_date TEXT, end_date TEXT, location TEXT, html_link TEXT, meet_url TEXT, organizer_self INTEGER NOT NULL, organizer_name TEXT, series_key TEXT NOT NULL, response_status TEXT CHECK (response_status IN ('needsAction','declined','tentative','accepted')), first_seen_at INTEGER NOT NULL);
CREATE INDEX idx_google_events_start ON google_events(start_at);
CREATE INDEX idx_google_events_start_date ON google_events(start_date);
```

- `id` = `<calendarId>|<eventId>`.
- Evento com hora: `start_at`/`end_at` em segundos Unix, com `start_date`/`end_date` nulos.
- Dia inteiro: `start_date`/`end_date` em `YYYY-MM-DD`, com `end_date` **exclusivo**, como no Google, e `start_at`/`end_at` nulos.
- `response_status` é o do attendee com `self = true`, ou nulo quando não há attendees.
- `series_key` = `recurringEventId` do Google, ou o próprio `eventId` quando o evento não é recorrente.
- `title` = `summary`, ou "(sem título)" quando vazio.
- `first_seen_at` é preservado entre retratos (upsert por id).

### 6.2 M7 (G2)

```sql
CREATE TABLE mail_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, position INTEGER NOT NULL, field TEXT NOT NULL CHECK (field IN ('from_email','from_contains','subject_contains','subject_mentions_course')), pattern TEXT NOT NULL DEFAULT '', category TEXT NOT NULL CHECK (category IN ('professores','coordenacao','secretaria','outros')), course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL);
CREATE TABLE mail_messages (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, from_name TEXT NOT NULL, from_email TEXT NOT NULL, to_json TEXT NOT NULL, cc_json TEXT NOT NULL, subject TEXT NOT NULL, snippet TEXT NOT NULL, message_id_header TEXT, references_header TEXT, internal_date INTEGER NOT NULL, unread INTEGER NOT NULL, category TEXT NOT NULL CHECK (category IN ('professores','coordenacao','secretaria','outros')), course_id INTEGER, first_seen_at INTEGER NOT NULL);
CREATE INDEX idx_mail_messages_date ON mail_messages(internal_date DESC);
INSERT INTO mail_rules (position, field, pattern, category) VALUES (1,'from_contains','moodle','outros'), (2,'subject_mentions_course','','professores'), (3,'from_contains','coord','coordenacao'), (4,'from_contains','direcao','coordenacao'), (5,'from_contains','diretor','coordenacao'), (6,'from_contains','secretaria','secretaria'), (7,'from_contains','prograd','secretaria');
```

As regras-semente são palpites razoáveis e editáveis. O README diz isso. A regra 1 manda os e-mails automáticos do Moodle para Outros: o app já notifica esses avisos pela sincronização do Moodle, e classificá-los como Professores duplicaria a notificação.

### 6.3 M8 (G4)

```sql
CREATE TABLE chat_spaces (name TEXT PRIMARY KEY, space_type TEXT NOT NULL CHECK (space_type IN ('DIRECT_MESSAGE','GROUP_CHAT','SPACE')), display_name TEXT NOT NULL, last_active_at INTEGER, last_synced_create_time TEXT, seen_at INTEGER, first_synced_at INTEGER NOT NULL);
CREATE TABLE chat_messages (name TEXT PRIMARY KEY, space_name TEXT NOT NULL REFERENCES chat_spaces(name) ON DELETE CASCADE, sender_id TEXT NOT NULL, sender_name TEXT NOT NULL, text TEXT NOT NULL, create_time INTEGER NOT NULL, thread_name TEXT, client_id TEXT UNIQUE);
CREATE INDEX idx_chat_messages_space_time ON chat_messages(space_name, create_time);
```

### 6.4 Chaves de `meta` novas

| Chave | Conteúdo |
|---|---|
| `google_email` | e-mail da conta conectada |
| `google_sub` | `sub` do `id_token` (id numérico da conta, o mesmo de `users/{id}` no Chat; conferido no smoke da G4) |
| `google_auth_problem` | `reconnect_required` ou ausente |
| `last_google_sync_at` | carimbo da última sincronização Google bem-sucedida |
| `google_agenda_synced`, `google_mail_synced` | `1` depois do primeiro retrato de cada um; sem essa chave não há notificação (linha de base) |

## 7. Sincronização Google (`packages/core/src/google/sync.ts`)

`runGoogleSync({ db, google, now, features, signal })`:
- roda as funcionalidades concedidas, na ordem agenda, email, chat;
- a falha de uma não impede as outras;
- grava **uma** linha em `sync_runs` com `source='google'`. `ok = 1` só se todas as concedidas passaram. `error_code` é o da primeira falha (`network`, `google_rate_limited`, `scope_missing:<feature>`, `reconnect_required` ou `parse_google_<feature>`);
- `GoogleAuthError('reconnect_required')` interrompe tudo e pausa (§5.4);
- confere `signal` entre requisições: se abortado, para sem gravar.

Agendador (`apps/server/src/google/scheduler.ts`):
- primeira execução 5 s depois do início, se houver token e não houver `google_auth_problem`; depois a cada `FACULDOUG_GOOGLE_SYNC_INTERVAL_MS`;
- single-flight, com o mesmo SyncGate (`lockAndWait`/`unlock`) usado por `wipeData`;
- `POST /api/sync` (botão "Sincronizar" da topbar) também dispara uma execução Google quando conectada e sem pausa, sem afetar a resposta da sincronização da Unipampa;
- `POST /api/google/sync`: 202 `{started:true}`, 409 `{error:'already_running'}` ou 409 `{error:'not_connected'}`.

### 7.1 Agenda

1. `GET calendar/v3/users/me/calendarList?minAccessRole=reader&maxResults=250`. Usa só as agendas com `selected === true` e `hidden !== true`, a mesma escolha que o aluno fez no Google Agenda.
2. Para cada agenda: `GET calendars/<id>/events?singleEvents=true&orderBy=startTime&eventTypes=default&timeMin=<hoje−31d 00:00 America/Sao_Paulo>&timeMax=<hoje+180d 00:00>&maxResults=2500&fields=items(id,status,summary,start,end,location,htmlLink,hangoutLink,conferenceData/entryPoints,organizer(self,displayName,email),attendees(self,responseStatus),recurringEventId),nextPageToken`, com paginação por `nextPageToken`. `eventTypes=default` deixa de fora local de trabalho, ausência e tempo de foco.
3. Descarta eventos com `status='cancelled'` e eventos em que o attendee `self` tem `responseStatus='declined'`.
4. O mesmo evento em duas agendas, por exemplo o convite na agenda principal e numa agenda compartilhada, aparece uma vez por agenda. Isso é aceito: o Google Agenda mostra igual.
5. `meet_url`: `hangoutLink`, ou o `uri` do primeiro `conferenceData.entryPoints[]` com `entryPointType='video'`. `meet_url` e `html_link` só são gravados se `new URL(x).protocol === 'https:'`; qualquer outro valor (por exemplo `javascript:`) vira NULL.
   `organizer_name` = `organizer.displayName || organizer.email`.
6. Numa transação: upsert dos eventos do retrato, preservando `first_seen_at`, e `DELETE` dos ids fora do retrato.
7. Convites novos: evento com `response_status='needsAction'` e `organizer_self=0` cujo `series_key` (na mesma agenda) não existia no retrato anterior, com `meta.google_agenda_synced` já definida. Gera **uma** `calendar_invite` por série (§8), com a instância mais próxima no título e no corpo. Assim, uma série recorrente que ganha instância nova na borda da janela não notifica de novo.
8. Grava `meta.google_agenda_synced = '1'`.

### 7.2 E-mail (G2)

1. `GET gmail/v1/users/me/messages?labelIds=INBOX&maxResults=200` dá os ids da janela, no máximo 200, os mais novos.
2. `GET ...messages?labelIds=INBOX&labelIds=UNREAD&maxResults=500` dá o conjunto de não lidos.
3. Para cada id da janela sem linha em `mail_messages`: `GET messages/<id>?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References`.
   - `From` vira `from_name`/`from_email`: parse de `"Nome" <e-mail>`, `Nome <e-mail>` ou `e-mail`, com o nome vazio virando o e-mail. `To`/`Cc` viram lista JSON de e-mails.
   - Cabeçalho com RFC 2047 (`=?UTF-8?B?...?=` ou `?Q?`) é decodificado.
   - O `format=metadata` não traz as partes, então a lista não indica anexo; os anexos aparecem só na leitura (§7.2.1).
4. Classifica cada mensagem nova (§7.3).
5. Numa transação: insere as novas, atualiza `unread` de todas a partir do passo 2 e apaga as linhas fora da janela.
6. Notificação `mail_new` para cada mensagem nova com `unread = 1`, categoria `professores` ou `coordenacao` e `meta.google_mail_synced` definida. No máximo 5 por execução: as mais novas. Depois grava `meta.google_mail_synced = '1'`.

#### 7.2.1 Abrir e marcar como lido

- `GET /api/mail/messages/:id`:
  - o servidor faz `GET messages/<id>?format=full` e monta `MailDetail` (§10) com `mime.ts`;
  - texto: concatena as partes `text/plain` fora de anexos; HTML: a primeira `text/html`. a API do Gmail entrega `body.data` já em UTF-8, mesmo quando o header da parte declara outro charset (verificado na conta real; emenda da auditoria G2–G4). O corpo é decodificado como UTF-8 estrito, e o charset do header (`iso-8859-1`, `windows-1252`, via `TextDecoder`) só é usado quando os bytes não são UTF-8 válido;
  - anexos: partes com `filename` não vazio, com nome e tamanho;
  - id desconhecido localmente: 404 `{error:'not_found'}`.
- `POST /api/mail/messages/:id/read`:
  - `POST messages/<id>/modify {removeLabelIds:['UNREAD']}`, depois `unread = 0` local; 204;
  - mensagem já lida: 204 sem chamar o Google.
  - O front chama essa rota ao abrir uma mensagem com `unread = true`.

### 7.3 Classificação (`classify.ts`)

- `norm(s)` = `normalizeName` do core: minúsculas, sem acento, espaços colapsados.
- Para cada mensagem, percorre `mail_rules` por `position` crescente. A primeira que casa define `category` e `course_id`:
  - `from_email`: `norm(from_email) === norm(pattern)`.
  - `from_contains`: `norm(from_name + ' ' + from_email)` contém `norm(pattern)`.
  - `subject_contains`: `norm(subject)` contém `norm(pattern)`.
  - `subject_mentions_course`: para cada cadeira do Moodle do **termo atual**, gera rótulos a partir do `shortname` **e** do `fullname`: para cada um, se o texto começa com dígitos (≥ 4) seguidos de `-`, os rótulos são esses dígitos e o resto depois do `-`; senão, o texto inteiro. Todos normalizados. Casa se `norm(subject)` contém algum rótulo com ≥ 6 caracteres. A cadeira casada vira `course_id` e a categoria vem da regra. Se mais de uma cadeira casar, vence o rótulo mais longo.
- Nenhuma regra casou: `outros`, com `course_id` nulo.
- Regra com `course_id` definido impõe esse `course_id`, menos `subject_mentions_course`, que usa a cadeira casada.
- `PUT /api/mail/rules` e o fim de cada sincronização do Moodle reclassificam **todas** as linhas de `mail_messages`, numa transação, sem rede. O gancho do Moodle fica no servidor (`performSync` em `apps/server/src/context.ts`), depois de `runSync`, para o core de sync do Moodle não depender do e-mail.

### 7.4 Chat (G4)

1. `GET chat/v1/spaces?pageSize=1000` (com paginação), com upsert em `chat_spaces`. Espaços que sumiram são apagados, e as mensagens vão junto por cascata.
2. `display_name`:
   - `SPACE` e `GROUP_CHAT` com `displayName` não vazio usam esse valor;
   - `DIRECT_MESSAGE`, ou grupo sem nome, usam os nomes distintos dos remetentes que não são `users/<google_sub>` nas mensagens guardadas, sem o nome de reserva "Alguém", unidos por ", ". Sem nenhum nome conhecido: "Conversa".
3. Busca mensagens dos espaços com `lastActiveTime` maior que o `last_active_at` guardado, ou sem `first_synced_at`:
   - primeira vez (`last_synced_create_time` nulo, inclusive quando a primeira busca não trouxe nada): `GET spaces/<id>/messages?pageSize=50&orderBy=createTime desc&filter=createTime > "<now − 30 d>"`, uma página só;
   - depois: `filter=createTime > "<last_synced_create_time>"`, `orderBy=createTime asc`, `pageSize=200`, paginando por `nextPageToken` até esgotar.
   - As mensagens são gravadas com upsert por `name`.
   - Grava `sender_id = sender.name`, `sender_name = sender.displayName || 'Alguém'`, `text = text || ''` (mensagem só com anexo vira "[anexo]"), `create_time` e `thread_name = thread.name`.
   - Atualiza `last_synced_create_time` com o `createTime` RFC 3339 mais novo **lido nesta busca**, e `last_active_at` com o `lastActiveTime` do espaço. Só a busca do passo 3 move esses dois campos.
4. Mantém no máximo 500 mensagens por espaço, apagando as mais antigas.
5. Notificação `chat_message`: para cada espaço `DIRECT_MESSAGE` ou `GROUP_CHAT` com mensagens novas de outra pessoa, sem ser a primeira busca do espaço, cria **uma** notificação por execução, com o dedupe da última mensagem nova.
6. Leitura com a conversa aberta: `GET /api/chat/spaces/:id/messages?refresh=1` roda o passo 3 só para aquele espaço, com consulta ao Google, e devolve o resultado. O front chama a cada 10 s enquanto a aba Chat está visível (`document.visibilityState === 'visible'`) com a conversa aberta.
7. Rodar o passo 3 com o mesmo espaço em paralelo é serializado por um mutex por espaço.
8. Mensagem enviada pelo app (`POST /api/chat/spaces/:id/messages`) é gravada com upsert por `name`, com `client_id`. O envio **nunca** move `last_synced_create_time` nem `last_active_at`: mensagens de outras pessoas entre o cursor e o envio continuam sendo lidas pela busca seguinte.

## 8. Notificações novas

| kind | Título | Corpo | dedupe_key | url |
|---|---|---|---|---|
| `calendar_invite` | `Convite: {title}` | `{dd/mm HH:mm} · de {organizer_name ou 'alguém'}` (dia inteiro: `{dd/mm} · dia inteiro · de ...`) | `inv:<id>` | `html_link` |
| `mail_new` | `E-mail de {from_name}` | `{subject}` (máx. 140 caracteres, com "…") | `mail:<id>` | `/app/caixa/email?id=<id>` |
| `chat_message` | `{sender_name} no Chat` | `{text}` (máx. 140, com "…"); se houver mais de uma nova: `{n} mensagens novas em {display_name}` | `chat:<message name>` | `/app/caixa/chat?space=<id>` |
| `sync_error` (source google) | `Sua conta Google desconectou` | `Conecte de novo em Configurações.` | `err:google:<yyyy-mm-dd>` | `/app/configuracoes` |

- Na tela Notificações, esses kinds têm a fonte "Google", com o ícone `Mail`, `CalendarDays` ou `MessageCircle`.
- `url` começando com `/` abre dentro do app pelo roteador (na tela Notificações, no dropdown do sino e no toast); `url` absoluto abre em nova aba. O tratamento de `url` relativo é novo nesta change.
- `calendar_invite` usa `html_link` já filtrado por `https:` (§7.1); sem link, `url` é `/app/calendario`.

## 9. Mock (`packages/mock-unipampa`)

Prefixo `/google`:
- `GET /google/oauth/auth`: valida `client_id`, `redirect_uri` (loopback), `code_challenge` e `state` presentes. Responde 302 para `<redirect_uri>/?code=mock-code-<n>&state=<state>`. Com o cenário `google-denied`, responde `?error=access_denied&state=...`.
- `POST /google/oauth/token`:
  - `authorization_code`: confere o `code_verifier` contra o `code_challenge` guardado (S256) e devolve `access_token`, `expires_in: 3600`, `refresh_token`, `scope` com os escopos pedidos e um `id_token` não assinado com `{email:'aluno.teste@unipampa.edu.br', sub:'100000000000000000001'}`;
  - `refresh_token`: devolve um novo `access_token`. Com o cenário `google-revoked`, responde 400 `{error:'invalid_grant'}`.
  - Com o cenário `google-narrow-scope`, o `scope` devolvido na troca contém só `openid`, `https://www.googleapis.com/auth/userinfo.email` e `https://www.googleapis.com/auth/calendar.readonly`, qualquer que seja o pedido.
- `POST /google/oauth/revoke`: 200 e contador `googleRevokes`.
- `/google/calendar/v3/*`: `calendarList` e `events`, com os dados de `google-data.ts`.
- `/google/gmail/v1/*`: `messages` (list com `labelIds`), `messages/:id` (metadata e full), `messages/:id/modify` e `messages/send`. O send grava em `state.google.sent` e responde `{id, threadId}`.
- `/google/chat/v1/*`: `spaces`, `spaces/:id/messages` (list com `filter` `createTime >` e `orderBy`) e `messages.create`, que grava, respeita `requestId` e responde a mensagem.
- Toda rota de API exige `Authorization: Bearer <access_token emitido>`; sem isso, 401.
- Contadores em `state.counters`: `googleTokenCalls`, `gmailModifyCalls`, `gmailSendCalls` e `chatCreateCalls`.

Dados fictícios de `google-data.ts`, relativos ao relógio do mock:
- **Agenda:** duas agendas selecionadas ("Aluno Teste" principal, cor `#7986cb`, e "Grupo de Estudos") e uma não selecionada. Eventos:
  - "Reunião do PET" amanhã 14:00–15:00, com `hangoutLink`;
  - "Prova de Cálculo" em +3 dias, dia inteiro;
  - "Call do TCC" em +2 dias 19:00, convite de "Prof. Ana Exemplo" com `needsAction` e `conferenceData` video;
  - um evento cancelado e um convite recusado, que não podem aparecer;
  - um evento da agenda não selecionada, que não pode aparecer.
- **Gmail:** 9 mensagens na INBOX, 4 não lidas (1, 2, 3 e 9):
  1. "Prof. Ana Exemplo <ana.exemplo@unipampa.edu.br>", assunto "[447001] Lista 3 de Estruturas de Dados II";
  2. "Coordenação de Engenharia de Software <coord.es@unipampa.edu.br>", "Ajuste de matrícula";
  3. "Secretaria Acadêmica <secretaria.alegrete@unipampa.edu.br>", "Documentos pendentes";
  4. "Moodle Unipampa <noreply@moodle.unipampa.edu.br>", "CALCULO NUMERICO: novo aviso";
  5. "Colega Fictício <colega@unipampa.edu.br>", "Grupo do trabalho";
  6. "Boletim <boletim@exemplo.org>", "Novidades";
  7. "Direção do Campus <direcao.alegrete@unipampa.edu.br>", "Calendário acadêmico";
  8. "Prof. Bruno Exemplo <bruno.exemplo@unipampa.edu.br>", "Dúvida sobre a prova", com `To` = aluno e `Cc` = `colega@unipampa.edu.br` e `aluno.teste@unipampa.edu.br`;
  9. "Prof. Carla Exemplo <carla.exemplo@unipampa.edu.br>", "Trabalho final de Engenharia de Software I".
  - A mensagem 1 tem HTML com `<script>`, `<meta http-equiv="refresh" content="0;url=https://exemplo.org/">`, `<img src="https://exemplo.org/pixel.png">` e um link. A 3 tem um anexo `documentos.pdf`. A 8 só tem HTML (sem `text/plain`).
  - Classificação esperada com as regras-semente: 1 professores (447001, pelo código), 2 coordenacao, 3 secretaria, 4 outros (regra do Moodle), 5 outros, 6 outros, 7 coordenacao, 8 outros, 9 professores (447003, pelo nome "engenharia de software i").
- **Chat:**
  - uma DM com "Colega Fictício" (3 mensagens, a última dele);
  - um GROUP_CHAT "Trabalho de ES" (4 mensagens);
  - um SPACE "Monitoria de Cálculo" (2 mensagens).
- **Cenários novos:**
  - `google-denied`;
  - `google-revoked`;
  - `google-new-invite`: acrescenta um convite `needsAction`;
  - `google-new-mail`: acrescenta 1 mensagem não lida de `ana.exemplo@` com assunto "[447001] Aula extra";
  - `google-new-chat`: acrescenta uma mensagem do colega na DM;
  - `google-rate-limit`: as 2 próximas chamadas de API respondem 429;
  - `google-narrow-scope` (acima);
  - `google-other-account`: a próxima troca de código devolve um `id_token` com `{email:'outra.conta@unipampa.edu.br', sub:'100000000000000000002'}`;
  - `google-api-disabled`: toda chamada à API do Gmail responde 403 com `reason: 'accessNotConfigured'`;
  - `google-gmail-down`: toda chamada à API do Gmail falha com conexão recusada (erro de rede), a Agenda segue normal;
  - `google-bad-link`: o evento "Reunião do PET" passa a ter `hangoutLink: 'javascript:alert(1)'`;
  - `google-recurring-invite`: acrescenta um convite semanal pendente ("Monitoria semanal") com instâncias até +200 dias.
  - Cenários compõem com o default e são zerados por `__reset`.

## 10. API

Tipos novos em `packages/core/src/api-types.ts`:

```ts
type GoogleFeature = 'agenda' | 'email' | 'chat';
interface GoogleStatus { client: 'missing' | 'present'; connected: boolean; email: string | null; connecting: boolean; connectError: string | null; problem: 'reconnect_required' | null; implementedFeatures: GoogleFeature[]; grantedFeatures: GoogleFeature[]; missingFeatures: GoogleFeature[]; keyring: 'available' | 'unavailable'; lastRun: Run | null }
interface GoogleEvent { id: string; calendarName: string; calendarColor: string | null; title: string; allDay: boolean; startAt: ISO | null; endAt: ISO | null; startDate: string | null; endDate: string | null; location: string | null; htmlLink: string | null; meetUrl: string | null; invite: 'pending' | 'tentative' | 'accepted' | null; organizerName: string | null }
type MailCategory = 'professores' | 'coordenacao' | 'secretaria' | 'outros';
interface MailSummary { id: string; threadId: string; fromName: string; fromEmail: string; subject: string; snippet: string; date: ISO; unread: boolean; category: MailCategory; courseId: number | null; courseName: string | null }
interface MailListResponse { messages: MailSummary[]; counts: Record<MailCategory | 'todas' | 'naoLidas', number> }
interface MailDetail extends MailSummary { to: string[]; cc: string[]; text: string | null; html: string | null; attachments: { filename: string; size: number }[]; gmailUrl: string }
interface MailRule { id: number; position: number; field: 'from_email' | 'from_contains' | 'subject_contains' | 'subject_mentions_course'; pattern: string; category: MailCategory; courseId: number | null }
interface MailSendInput { to: string[]; cc: string[]; subject: string; body: string; replyToId: string | null; clientId: string }
interface ChatSpace { id: string; type: 'DIRECT_MESSAGE' | 'GROUP_CHAT' | 'SPACE'; displayName: string; lastActiveAt: ISO | null; lastMessage: { senderName: string; text: string; createdAt: ISO } | null; unseenCount: number }
interface ChatMessage { name: string; senderName: string; mine: boolean; text: string; createdAt: ISO; threadName: string | null }
```

- `GoogleEvent.invite`: `pending` = `needsAction` com `organizer_self = 0`; `tentative`/`accepted` = o status com `organizer_self = 0`; nulo quando o próprio aluno organizou ou não há attendees.
- `MailDetail.gmailUrl` = `https://mail.google.com/mail/?authuser=<google_email>#inbox/<threadId>`.
- `ChatSpace.id` = parte depois de `spaces/`.
- `unseenCount` = mensagens com `create_time > seen_at` (ou todas desde `first_synced_at`) e `sender_id != users/<google_sub>`.
- `ChatMessage.mine` = `sender_id === 'users/' + google_sub`.

| Método e rota | Corpo | Resposta |
|---|---|---|
| `GET /api/google/status` | — | `GoogleStatus` |
| `PUT /api/google/client` | `{json: string(1..20000)}` | 204 · 400 `invalid_client_json` |
| `DELETE /api/google/client` | — | 204 |
| `POST /api/google/connect` | — | 200 `{authUrl}` · 409 `client_missing` |
| `POST /api/google/connect/cancel` | — | 204 (fecha o listener; não toca em token nem dados) |
| `DELETE /api/google/connection` | — | 204 |
| `POST /api/google/sync` | — | 202 · 409 `already_running` · 409 `not_connected` |
| `GET /api/calendar?month=YYYY-MM` | — | **muda:** `{days: {date, deadlines, notes, events: GoogleEvent[]}[]}`. `events` é sempre um array, vazio sem conta Google |
| `GET /api/mail/messages?category=&courseId=&unread=1&q=` | — | `MailListResponse`. Filtros combinam com AND; `q` busca em `norm(subject + from_name + from_email + snippet)`; ordem `internal_date` decrescente. `counts` ignora os filtros. 409 `{error:'feature_unavailable'}` sem o escopo `email` |
| `GET /api/mail/messages/:id` | — | `MailDetail` · 404 · 502 `{error:'google_unreachable'}` |
| `POST /api/mail/messages/:id/read` | — | 204 · 404 · 502 |
| `GET /api/mail/messages/:id/attachments/:n` | — | bytes do anexo `n` (na ordem de `MailDetail.attachments`), `application/octet-stream`, `Content-Disposition: attachment` com o nome limpo (sem controle, aspas e barras; `filename*` UTF-8), `nosniff`, `no-store` · 404 (mensagem ou anexo) · 409 `feature_unavailable` · 502. Usa `body.data` da parte ou `messages.attachments.get`; acima de 25 MB, 502; nada é gravado |
| `GET /api/mail/rules` | — | `MailRule[]` por `position` |
| `PUT /api/mail/rules` | `{rules: {field, pattern(0..200), category, courseId}[]}` (máx. 100; `position` = índice + 1; `pattern` não vazio exceto em `subject_mentions_course`) | `MailRule[]`; reclassifica tudo · 400 `invalid_body` |
| `POST /api/mail/send` | `MailSendInput` (`to` com 1 a 50 e-mails; `cc` com 0 a 50; cada e-mail casa `^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$` também no servidor, o que rejeita vírgula, `<>`, aspas e CR/LF; `subject` 1..300; `body` 1..50000; `clientId` UUID) | 201 `{id}` · 409 `{error:'duplicate'}` (mesmo `clientId` em envio ou já enviado desde o início do processo) · 409 `feature_unavailable` (sem `email`) · 404 (`replyToId` desconhecido) · 502 `google_unreachable` |
| `GET /api/chat/spaces` | — | `ChatSpace[]` por `lastActiveAt` decrescente; `lastActiveAt` é o maior entre o `last_active_at` do sync e a mensagem mais nova guardada, para a mensagem enviada pelo app subir a conversa na hora sem mover o cursor do item 8 da §7 · 409 `feature_unavailable` |
| `GET /api/chat/spaces/:id/messages?refresh=0\|1` | — | `ChatMessage[]` crescente por tempo (últimas 200) · 404 · 502 com `refresh=1` |
| `POST /api/chat/spaces/:id/messages` | `{text: 1..4096, clientId: UUID}` | 201 `ChatMessage` (com `requestId = clientId` no Google; repetido devolve a mesma mensagem) · 404 · 502 |
| `POST /api/chat/spaces/:id/seen` | — | 204 (`seen_at = now`) |
| `GET /api/sync/status` | — | **muda:** `lastRun` ganha `google?: Run`. O resto igual |

Todas seguem o MVP §7.2: `X-Faculdoug`, Origin nas mutantes e zod `.strict()`.

`LOG_REDACT` ganha `refresh_token`, `access_token`, `client_secret`, `code`, `id_token`, `*.json` e `authorization`. Nenhum log de corpo de e-mail, texto de Chat, assunto ou endereço.

## 11. Envio de e-mail (G3, `mime.ts`)

- Remetente: `meta.google_email`, sem nome. O Gmail aplica o nome da conta.
- Montagem, com CRLF:

```text
From: <google_email>
To: a@x, b@y
Cc: ...                                  (só se houver)
Subject: =?UTF-8?B?<base64>?=            (sempre codificado; dividido em encoded-words de no máximo 75 caracteres cada, separadas por CRLF + espaço, sem partir um caractere UTF-8 entre duas)
MIME-Version: 1.0
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: base64
In-Reply-To: <Message-ID original>       (só em resposta)
References: <References original> <Message-ID original>   (só em resposta)

<corpo em base64, linhas de 76>
```

- `POST gmail/v1/users/me/messages/send {raw: base64url(mensagem), threadId}`. `threadId` só vai em resposta.
- **Resposta:**
  - `To` = remetente original;
  - assunto = original prefixado com "Re: " quando ainda não começa com `re:` (sem diferença de maiúsculas);
  - corpo pré-preenchido no front: duas linhas vazias, depois `Em {dd/mm/aaaa HH:mm}, {from_name} escreveu:` e o texto original com `> ` em cada linha (máx. 200 linhas citadas). Sem `text`, o texto citado sai do `html`: remove `<style>`/`<script>` com o conteúdo, troca `<br>`, `</p>` e `</div>` por quebra de linha, remove as demais tags, decodifica `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;` e `&nbsp;`, e colapsa mais de 2 linhas vazias seguidas.
- **Responder a todos:** `To` = remetente original; `Cc` = `to` + `cc` originais, sem o próprio e-mail e sem duplicatas.
- **Duplicidade:** o servidor **reserva** o `clientId` num conjunto em memória ao receber a requisição, antes de chamar o Google. Outra requisição com o mesmo `clientId`, em voo ou já enviada, recebe 409 `duplicate` sem chamar o Google. Se o envio falhar, a reserva é liberada para o reenvio manual; se der certo, o `clientId` fica marcado como enviado até o processo encerrar. O front gera um `clientId` novo a cada abertura do compositor e desabilita "Enviar" durante a requisição.
- **Falha:** mostra "Não consegui enviar. Seu texto continua aqui; tente de novo." e mantém o texto. Nunca reenvia sozinho.
- **Sucesso:** toast "E-mail enviado." e a mensagem aparece na caixa na próxima sincronização, se o Gmail a puser na INBOX.

## 12. Front

### 12.1 Rotas e navegação

| Rota | Tela | Etapa |
|---|---|---|
| `/app/caixa` | redireciona para `/app/caixa/email`, ou para `/app/caixa/chat` quando só o Chat está concedido | G2 |
| `/app/caixa/email` | aba E-mail (`?id=<mailId>` abre a mensagem) | G2 |
| `/app/caixa/chat` | aba Chat (`?space=<id>` abre a conversa) | G4 |

- Item novo "Caixa de entrada" (ícone lucide `Inbox`) em `SIDEBAR_ITEMS`, logo depois de Calendário, e no trilho. Abaixo de 1024 px fica em `MORE_ITEMS`, antes de Horas. Título em `PAGE_TITLES`: "Caixa de entrada".
- O item aparece desde a G2, com ou sem conta conectada. Sem conta, a tela mostra "Conecte sua conta Google da Unipampa em Configurações para ver seus e-mails e conversas aqui." e o botão "Abrir Configurações".
- Abas "E-mail" e "Chat" no topo da tela (`role="tablist"`). Antes da G4 só existe a aba E-mail.
- Visual: os tokens, `glass-surface` e componentes atuais. Contraste do axe **ligado** nessas telas (não são portadas de design).

### 12.2 Configurações: seção "Conta Google" (G1)

`data-settings-section="google"`, entre a grade Conta/Sincronização e Vínculos. Estados:

1. **Sem cliente:** texto "Conecte o e-mail, a agenda e o chat da Unipampa. Primeiro crie seu próprio projeto no Google Cloud seguindo o passo a passo do README (uns 10 minutos)." Link "Ver passo a passo" para `https://github.com/doglaS2/faculdoug#conta-google` e botão "Carregar arquivo do cliente (.json)".
2. **Cliente presente e desconectado:** botão "Conectar conta Google" e o link "Trocar arquivo do cliente".
3. **Conectando:** "Termine a conexão na aba do Google que abriu…" com spinner, o link "Abrir a página do Google" (o mesmo `authUrl`, para quando o navegador bloquear a aba nova) e o botão "Cancelar", que chama `POST /api/google/connect/cancel` e nunca apaga nada. O front consulta `GET /api/google/status` a cada 2 s enquanto `connecting = true`, e para no máximo em 5 min. `connecting = true` tem precedência sobre os estados 4 e 5: durante uma reconexão, a seção mostra este estado e, ao cancelar, volta ao estado 4 com a conta e os dados intactos.
4. **Conectado:** "Conectado como {email}", a lista de funcionalidades concedidas (Agenda, E-mail, Chat), "Última sincronização há {x}" e os botões "Sincronizar agora", "Desconectar" (confirmação: "Desconectar a conta Google? Os eventos, e-mails e conversas guardados neste computador serão apagados.") e "Remover arquivo do cliente".
5. `missingFeatures` não vazio: aviso "Há funcionalidades novas. Reconecte para liberar: {lista}." com o botão "Reconectar", que roda o mesmo fluxo de conectar. Com `problem = 'reconnect_required'`, a seção mostra "Sua conta Google desconectou. Reconecte para voltar a sincronizar." com o mesmo botão "Reconectar", no lugar de "Sincronizar agora"; os dados guardados continuam até a nova conexão, e a conexão bem-sucedida limpa a pausa e o banner (emenda da auditoria G1).
6. Último `lastRun.google.errorCode` começando com `api_disabled:` mostra "A API {Google Calendar|Gmail|Google Chat} não está ativada no seu projeto. Veja o passo 3 do README.".
7. `connectError` define a mensagem: `access_denied` "Você cancelou a conexão."; `admin_policy_enforced`/`org_internal` "A Unipampa bloqueou este app para a sua conta."; outro "Não deu para conectar. Tente de novo.".

Banner global no shell para `problem = 'reconnect_required'`: "Sua conta Google desconectou. Conecte de novo em Configurações." com o botão "Abrir Configurações".

### 12.3 Calendário e Início (G1)

- **Grade do mês:** cada dia ganha `data-event-count`. Com eventos, mostra um ponto da cor da agenda (padrão: o token de destaque) ao lado dos ícones atuais. Dia com convite pendente mostra o ponto com anel.
- **Painel do dia:** seção nova "Agenda" (`data-day-events`), **antes** de prazos. Cada evento (`data-day-event`) mostra:
  - horário `HH:mm–HH:mm`, ou "Dia inteiro";
  - título;
  - nome da agenda;
  - selo "Convite pendente" (`data-event-invite="pending"`) ou "Talvez";
  - botão-link "Entrar na call" (`meetUrl`, nova aba, `rel="noopener noreferrer"`);
  - link "Abrir no Google Agenda" (`htmlLink`).
- **Ordem no dia:** dia inteiro primeiro, depois por início.
- **Evento de vários dias:**
  - dia inteiro aparece em cada dia de `start_date` até `end_date − 1`;
  - evento com hora aparece em cada dia local (America/Sao_Paulo) que intercepta `[start_at, end_at)`.
- **Calendário da Semana do Início:**
  - `DayItem.tag` ganha `'Agenda'`;
  - itens de evento com id `e<id>`, `sub` com horário e agenda, `url = meetUrl ?? htmlLink`;
  - o clique abre a url em nova aba, e eventos não têm "feito";
  - ordem do dia: eventos (por início), depois prazos, depois notas.
- `useRefreshAfterSync` passa a invalidar `['calendar', *]` também quando `lastRun.google.finishedAt` muda, e `['mail', *]` e `['chat', *]` desde as etapas G2 e G4.

### 12.4 Aba E-mail (G2/G3)

**Layout:** ≥ 1024 px tem duas colunas (lista com 420 px e leitura). Abaixo disso, a lista ocupa a tela e a leitura abre por cima com o botão "Voltar".

**Barra de filtros:**
- chips `data-mail-filter` "Todas", "Professores", "Coordenação/Direção", "Secretaria/Institucional" e "Outros", cada um com a contagem;
- com "Professores" ativo, um segundo grupo de chips com as cadeiras do termo atual que têm e-mail mais "Sem cadeira";
- alternador "Só não lidas";
- campo de busca (debounce de 250 ms);
- botão "Regras";
- desde a G3, botão "Escrever".

**Lista:** item `data-mail-item="<id>"` com:
- ponto de não lida (`data-unread`);
- nome do remetente em negrito se não lida;
- data curta: hoje `HH:mm`, este ano `dd/mm`, senão `dd/mm/aa`;
- assunto e snippet com uma linha (a lista não indica anexo; §7.2);
- selo da categoria (Professores leva o nome curto da cadeira).

Vazio: "Nenhum e-mail aqui.".

**Leitura** (`data-mail-reader`):
- assunto, remetente com e-mail, para, cc e data completa;
- anexos com nome, tamanho e o botão "Baixar" (emenda da auditoria G2–G4, pedido do aprovador), com a nota "O arquivo é baixado sem ser aberto no app."; o front busca `GET /api/mail/messages/:id/attachments/:n` com `X-Faculdoug` e salva por um link temporário de `blob:`; falha mostra o toast "Não consegui baixar o anexo. Tente de novo ou abra no Gmail.";
- corpo:
  - antes de montar o `srcdoc`, o HTML do e-mail passa por `stripActiveTags` (`apps/web/src/lib/mail-html.ts`), que remove por regex, sem diferença de maiúsculas, as tags `<meta …>`, `<base …>`, `<link …>`, `<form …>`/`</form>` e os blocos `<script …>…</script>` e `<iframe …>…</iframe>`. Isso impede `<meta http-equiv="refresh">` de navegar o iframe;
  - HTML num `iframe` `sandbox="allow-popups allow-popups-to-escape-sandbox"` com `srcdoc` = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:{imgs}; font-src data:; form-action 'none'"><base target="_blank"><style>{aparência}</style></head><body>` + html + `</body></html>`. A aparência (emenda da auditoria G2–G4, pedido do aprovador) segue o tema: no claro, fundo `#F5F6FB` e texto `#111439`, com borda `var(--border)` no quadro para separar do painel; no escuro, "escuro adaptado": fundo `#16162A`, texto `#E7E8F2`, cores e fundos próprios do e-mail neutralizados (`color:inherit`, `background-color:transparent`, sem `background-image`) e links `#C4B5FD`, com o botão "Ver original" (`aria-pressed`, rótulo fixo) que mostra a versão branca original até o aluno soltar o botão ou trocar de tema; o `html,body` do escuro leva `!important` para o CSS do e-mail não repintar o fundo. As três aparências têm a mesma base tipográfica (system-ui 14px, entrelinha 1,6, padding 20px 24px, imagens e tabelas com largura máxima de 100%). A aparência nunca muda a CSP, o sandbox nem a remoção de tags ativas;
  - `{imgs}` vazio por padrão e ` https:` depois de "Mostrar imagens" (`data-mail-show-images`), visível só se o HTML contém `<img`;
  - a altura do iframe é fixa em 70 vh com rolagem interna, porque sem `allow-same-origin` não dá para medir;
  - sem HTML, o texto vai num `<pre>` com quebra (`white-space: pre-wrap`);
  - o fundo do corpo do e-mail é sempre claro, também no tema escuro, porque o HTML de terceiros assume fundo branco;
- botões:
  - "Responder" e "Responder a todos" (G3);
  - "Classificar remetente…", que abre um diálogo com categoria e cadeira opcional (quando Professores). Salvar cria uma regra `from_email` no **topo** da lista e reclassifica;
  - "Abrir no Gmail".
- Abrir mensagem não lida chama `POST /api/mail/messages/:id/read` e atualiza a lista de forma otimista.

**Regras** (sheet `data-mail-rules`):
- lista ordenada; cada linha tem campo ("Remetente é", "Remetente contém", "Assunto contém", "Assunto cita uma cadeira do semestre"), padrão, categoria e cadeira (quando Professores);
- botões subir, descer e excluir;
- "Adicionar regra", "Salvar" (`PUT /api/mail/rules`) e "Cancelar";
- nota: "A primeira regra que combinar decide a categoria. As regras que vieram prontas são palpites; ajuste para a sua caixa.".

**Compositor** (G3, diálogo `data-mail-composer`):
- campos Para, Cc (oculto até "Adicionar Cc"), Assunto e Mensagem (`textarea`);
- Para e Cc aceitam e-mails separados por vírgula ou ponto e vírgula, com a mesma regex do servidor (§10); inválido mostra "E-mail inválido: {x}";
- botões "Enviar" (primário) e "Descartar". Descartar com texto digitado pede confirmação "Descartar este e-mail?".

### 12.5 Aba Chat (G4)

**Layout:** igual ao E-mail: lista de conversas com 360 px e a conversa ao lado.

**Lista:** item `data-chat-space="<id>"` com:
- ícone por tipo (DM `User`, grupo `Users`, espaço `Hash`);
- nome e prévia "{remetente}: {texto}" com uma linha;
- hora;
- badge `data-chat-unseen` com `unseenCount` > 0.

**Conversa** (`data-chat-thread`):
- mensagens em ordem crescente, agrupadas por dia ("Hoje", "Ontem", `dd/mm`);
- `mine` alinhada à direita;
- nome do remetente acima do primeiro balão de cada sequência;
- texto como texto puro, sem HTML, com links `https?://` clicáveis em nova aba.
- Ao abrir: `POST /api/chat/spaces/:id/seen` e rolagem até o fim.

**Compositor:** `textarea` com 1 a 6 linhas. Enter envia e Shift+Enter quebra linha. O botão "Enviar" desabilita durante o envio. A mensagem aparece otimista com estado "Enviando…" e vira normal na resposta. Na falha mostra "Não enviada. Tentar de novo", sem reenvio automático.

Em espaço `SPACE` com threads, a mensagem enviada vai como mensagem nova no espaço, sem resposta em thread. Responder em thread fica fora deste escopo.

## 13. README: seção "Conta Google" (G1, âncora `#conta-google`)

Passo a passo, com print opcional (sem dados reais):
1. Entrar em `console.cloud.google.com` com a conta `@unipampa.edu.br` e conferir no seletor de organização que é `unipampa.edu.br`.
2. Criar o projeto (qualquer nome, por exemplo `faculdoug`).
3. "APIs e serviços" → "Biblioteca": ativar Gmail API, Google Calendar API e Google Chat API.
4. "Google Auth Platform" → "Branding": nome do app "faculdoug", e-mail de suporte = o próprio. "Público": **Interno**.
5. "Clientes" → "Criar cliente" → tipo **App para computador** → baixar o JSON.
6. No FaculDoug: Configurações → Conta Google → "Carregar arquivo do cliente (.json)" → "Conectar conta Google".
7. (G4) Se o envio no Chat falhar: "Google Chat API" → "Configuração", com nome, avatar e descrição (o passo exato é confirmado no spike da G4).

Avisos:
- o arquivo JSON contém um segredo do seu projeto: não envie para ninguém e não coloque no repositório (o `.gitignore` já ignora `client_secret*.json`);
- se a Unipampa bloquear o app, a conexão mostra o aviso, e só a TI da universidade pode liberar;
- o que o app guarda: eventos da janela de 6 meses, os 200 e-mails mais recentes da caixa de entrada (sem o corpo) e até 500 mensagens por conversa do Chat, tudo em `<dataDir>`;
- "Desconectar" apaga esses dados e revoga o acesso; "Sair e apagar dados" também;
- reconectar quando o app avisar (G2 e G4 trazem permissões novas; a G3 não).

`README.md` "Onde ficam os seus dados" e "Onde fica a sua senha" passam a citar as entradas `google-client` e `google-token`.

## 14. Testes e verificação

- **Unit/integração (Vitest, contra o mock):**
  - oauth: PKCE, URL, troca, refresh single-flight e invalid_grant;
  - calendar: retrato, filtro de cancelado/recusado/agenda não selecionada, `first_seen_at` e convite novo;
  - gmail: janela, unread, metadata e RFC 2047;
  - mime: parse de texto/HTML/charset/anexo e montagem de envio e resposta (bytes exatos num caso fixo);
  - classify: tabela de casos, incluindo os 9 do mock;
  - chat: primeira busca, incremental, nome de DM, limite de 500 e notificação por espaço;
  - rotas: contratos, 409, 404 e zod;
  - wipe: entradas Google apagadas e revoke chamado;
  - M6: preserva as linhas de `sync_runs`.
  - Cobertura do core continua ≥ 85% linhas e ≥ 80% branches.
- **E2E (agent-browser, modo mock, `GOOGLE_BASE_URL=http://127.0.0.1:4400/google` no `globalSetup`):**
  - a fixture ganha `connectGoogle()`: PUT client com JSON fictício (`client_id: 'mock-client.apps.googleusercontent.com'`), POST connect, `open(authUrl)` no agent-browser (o mock redireciona para o loopback), polling de status até `connected`, depois `POST /api/google/sync` e espera de `lastRun.google`;
  - specs: `google-account.spec.ts` (G1, com reconexão em G2), `google-calendar.spec.ts` (G1), `mail.spec.ts` (G2), `mail-send.spec.ts` (G3) e `chat.spec.ts` (G4);
  - cada etapa roda axe com contraste e `snap` nos dois temas em `docs/phase-reports/fase-g<n>/`.
- **Smoke real:** `pnpm smoke:google`, só leitura, manual, na auditoria.
  - Lê `google-client` e `google-token` do chaveiro e faz refresh.
  - Imprime **só** contagens e booleanos: `calendars`, `events`, `invitesPending`, `withMeet`; desde a G2 `inboxWindow`, `unread`, `byCategory`; desde a G4 `spaces`, `byType`, `messagesSample`, `selfIdMatches` (algum `sender.name === 'users/' + sub` nas mensagens lidas).
  - Nunca chama modify, send ou create.
- **Efeitos reais**, só com o aprovador presente e autorizando cada ação:
  - G2: abrir um e-mail não lido escolhido por ele e conferir no Gmail que ficou lido;
  - G3: enviar um e-mail para o próprio endereço, depois responder a ele;
  - G4: enviar uma mensagem numa conversa escolhida por ele. Se falhar por falta de configuração do Chat app, registrar a saída literal e seguir §13 passo 7 com ele.
- **Gate de cada etapa:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm --filter @faculdoug/web check:chunks && pnpm e2e && pnpm check:secrets`.

## 15. Segurança e privacidade

- Client secret, refresh token e access token: nunca em arquivo versionado, SQLite, log, relatório, fixture ou variável de ambiente. Ficam no chaveiro (ou só em memória), conforme §5.6.
- O listener efêmero escuta só em `127.0.0.1`, aceita um único callback com `state` válido e fecha.
- O HTML de e-mail é conteúdo hostil: tags ativas removidas (`stripActiveTags`), iframe sandbox sem script e sem mesma origem, CSP restritiva com `form-action 'none'` e imagens remotas bloqueadas por padrão (evita pixel de rastreio). "Mostrar imagens" é a única saída de rede permitida a partir do corpo do e-mail; links só abrem em nova aba por clique.
- Links vindos do Google (call, evento, notificação) só são usados se forem `https:` (§7.1).
- O texto do Chat é renderizado como texto, e links usam `rel="noopener noreferrer"`.
- O envio exige clique explícito. O app nunca envia e-mail ou mensagem sem ação do usuário, e nunca reenvia sozinho.
- Testes automáticos nunca acessam o Google real. `GOOGLE_BASE_URL` aponta para o mock em todo teste e E2E, e um teste de configuração falha se o E2E rodar sem essa variável.
- Fixtures do mock: só dados fictícios ("Aluno Teste", "Prof. Ana Exemplo", e-mails `*.exemplo` ou locais fictícios).
- O secretlint continua no gate.

## 16. Falhas e idempotência

| Falha | Comportamento |
|---|---|
| Sem internet ou timeout | `sync_runs(google).ok=0`, `error_code='network'`; nada apagado; repete no próximo ciclo |
| Refresh `invalid_grant` (revogado, 6 meses sem uso, senha trocada, admin) | pausa Google, banner, `sync_error`; dados mantidos até o aluno desconectar ou reconectar |
| Escopo faltando | só aquela funcionalidade para; aviso em Configurações e na tela |
| 429 / rate limit | backoff 2/4/8 s, depois `google_rate_limited` |
| API não ativada no projeto | `api_disabled:<feature>`; só aquela funcionalidade para; aviso com o passo 3 do README |
| Reconexão com outra conta | dados da conta anterior apagados (regras ficam); token antigo revogado |
| Formato inesperado | `parse_google_<feature>`; retrato anterior mantido (a transação não roda) |
| Processo morto no meio | transações garantem retrato consistente; a próxima execução refaz |
| Envio de e-mail falha | erro mostrado, texto preservado, sem reenvio; `clientId` reservado na chegada impede duplicar, inclusive em requisições simultâneas |
| Envio no Chat falha | balão "Não enviada"; reenvio só manual, com o mesmo `clientId` (o Google deduplica por `requestId`) |
| Duas sincronizações | single-flight; notificações com `ON CONFLICT(dedupe_key) DO NOTHING` |

## 17. Riscos

| Risco | Mitigação |
|---|---|
| A TI da Unipampa bloquear apps internos ou escopos restritos | mensagem própria no connect; README explica; nada no app quebra além da integração |
| Envio no Chat exigir configuração do Chat app | spike com o aprovador na G4; README passo 7; PARKED se nem assim funcionar |
| `sub` diferente do id `users/{id}` do Chat | `selfIdMatches` no smoke da G4; se falso, PARKED (o "mine" e o nome de DM dependem disso) |
| Regras-semente não baterem com os remetentes reais | todas editáveis; "Classificar remetente" em um clique |
| Caixa com muitas mensagens | janela fixa de 200; throttle no Gmail; primeira carga ≈ 200 × 20 = 4.000 unidades, abaixo de 6.000/min |
| Limite de 100 refresh tokens por cliente | cada reconexão revoga o token anterior (§5.2) e o Desconectar revoga o atual |

## 18. Etapas e entrega

- Uma etapa por vez, na branch `google-g<n>-<slug>` a partir de `main`.
- Relatório em `docs/phase-reports/google-g<n>.md` no formato do MVP §14, com screenshots em `docs/phase-reports/fase-g<n>/`; `FACULDOUG_PHASE=g<n>` nos E2E.
- O executor para ao fim de cada etapa. O auditor re-roda os gates e o `pnpm smoke:google`, faz os efeitos reais da etapa com o aprovador e emite PASS/FAIL. Merge só com PASS e ordem do aprovador.
- **Emenda de 01/12/2026 (pedido do aprovador):** depois do merge da G1, as etapas G2, G3 e G4 rodam juntas numa única branch `google-g2-g4-inbox`, na ordem G2, G3, G4 e com um commit por task. O gate completo roda uma vez, no fim, com `FACULDOUG_PHASE=g4`. O relatório único é `docs/phase-reports/google-g2-g4.md`, com uma seção por etapa, e os screenshots ficam em `docs/phase-reports/fase-g4/`. O spike da G4.1 e as verificações reais das G2.G, G3.G e G4.G passam para o auditor, com o aprovador presente, depois do gate e numa única reconexão com os três grupos de escopos. Se o spike ou uma verificação real divergir, o auditor abre uma task de correção por emenda.
- O executor NÃO PODE adicionar dependência, mudar contrato, tabela, texto, escopo ou ordem de etapas, nem chamar o Google real. Bloqueio: `PARKED` com a saída literal.

## 19. Open Questions

Nenhuma bloqueante. Resolvidas por spike, com PARKED se divergirem:
- se `messages.create` no Chat exige configuração do Chat app (G4, com o aprovador);
- se `sub` do `id_token` bate com `users/{id}` do Chat (G4, smoke);
- se `gmail.modify` é concedido pela organização como o `gmail.readonly` foi (G2, primeiro connect real; o smoke imprime `grantedFeatures`);
- se `messages.send` aceita `gmail.modify` na prática (G3, envio real com o aprovador; se falhar por escopo, PARKED e o aprovador decide sobre `gmail.send`).
