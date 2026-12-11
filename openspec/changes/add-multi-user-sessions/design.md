# Design: add-multi-user-sessions

Este documento fecha todas as decisões. O executor implementa exatamente o que está aqui. Onde aparece um nome, um número, um texto ou uma ordem, ele é normativo. Nada aqui pede escolha ao executor. Se o código real impedir algo escrito aqui, o executor para e registra `PARKED_SPEC_DRIFT` com o arquivo, a linha e o motivo, sem improvisar.

As linhas citadas são da `dev` em `16f9386` (merge da change `add-session-only-auth`, a "fase S").

## 1. Contexto e metas

A fase S já está em produção (release #60, `a8da3e9`). O faculdoug não guarda mais senha: o login usa a senha uma vez, entra no Moodle e no GURI, e guarda só os cookies (`apps/server/src/credentials.ts:6-13`). Ele restaura as sessões depois de reinício (`context.ts:123-128`) e regrava os cookies depois de cada sync (`context.ts:134-145`). Quando a sessão expira, a fonte pausa com `session_expired`. O app tem "Sair" (`routes/session.ts:112-123`) e re-login dentro da entrega.

O que falta é que o servidor ainda atende um aluno só: um banco, um par de clientes, uma conta Google. "Sair e apagar dados" apaga a instância inteira (`context.ts:262-311`).

Esta change transforma o faculdoug num serviço para vários alunos e mantém tudo o que a fase S entregou, por aluno. O resultado é homologado na VPS atual com o operador e quatro alunos convidados. Depois, uma change curta leva o mesmo sistema para a VM do campus.

Metas:

1. Cada aluno vê e altera só os próprios dados. Um teste automático de isolamento entre alunos roda no `pnpm test`, que é parte do CI (`.github/workflows/checks.yml:12-26`). O deploy automático só publica commit com CI verde (`deploy/vps/auto-deploy.ts:237-249`).
2. Tudo o que funciona hoje continua funcionando para cada aluno: sincronização do GURI e do Moodle, entrega de trabalho, Google (Agenda, e-mail com envio, Chat com envio), RU, biblioteca, anotações, links e notificações.
3. A senha continua existindo só durante `POST /api/session`, em memória. Saem o chaveiro do sistema e o modo `memory`: cookies e tokens ficam só no cofre cifrado por aluno.
4. O operador administra sem ver dados de aluno.

## 2. Entrega

- Branch `feat-multi-user`, criada de `origin/dev`. Um PR para `dev` no fim. O merge acontece só por ordem do operador.
- Gates de cada task: os testes citados em `Verify`. Gates do fim: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm check:secrets` e o E2E completo (`FACULDOUG_PHASE=m1 pnpm e2e`).
- A release para `main` não sai pelo deploy automático. Ela segue o roteiro manual da seção 13.6, com o timer de deploy parado.

## 3. O que a fase S entregou e continua igual

Estes comportamentos não mudam, agora por aluno. Nenhuma task desta change os reescreve, exceto onde a seção indicada diz o contrário:

- Core: `HttpClient.exportCookies/importCookies`, `MoodleClient.restore/withSession/logout`, `GuriClient.restore/hasSession/logout`, `AuthCode` com `session_expired`, sync sem login, `SessionExpired` na entrega, notificação `syncErrorNotification` (`packages/core/src/domain/notification-rules.ts:100-119`).
- Servidor: `restoreSessions`, `persistSessions` e `performSync` (`context.ts:123-177`). O `classify` e o `problemFor` do login, a decisão por fonte e a troca dos clientes sob `syncGate` (`routes/session.ts:19-108`). O `ensureMoodle` e o 401 `session_expired` da entrega (`routes/assignments.ts:42-44`).
- Front: aviso de login parcial (`LoginPanel.tsx:168-178`), mensagens de `login-error.ts`, banners `expired-*`, `invalid-*` e `captcha-guri` (`ShellBanners.tsx`), re-login dentro do `SubmissionDialog` (`SubmissionDialog.tsx:175-227`) e o botão `Sair` (`SettingsPage.tsx:121-128`).
- Mock: `/moodle/my/`, as duas rotas de logout, os cenários `guri-down`, `moodle-down`, `moodle-ajax-reject-once` e `moodle-ajax-502-once`, e os contadores de login e logout.

## 4. Chave mestra e cofres

### 4.1 Configuração

`apps/server/src/config.ts`:

- `Config` perde `credentials` (linha 17), `credentialsKeyFile` (linha 33) e `backupDir` (linha 37). Ganha `masterKeyFile: string | null`, lido de `FACULDOUG_MASTER_KEY_FILE` (vazio vira `null`). `loadConfig` não lê o arquivo e não lança por causa dele, para que `loadConfig({})` continue servindo aos testes.
- `loadConfig` para de ler `FACULDOUG_CREDENTIALS`, `FACULDOUG_CREDENTIALS_KEY_FILE` e `FACULDOUG_BACKUP_DIR`. As linhas 50-52 e 72 saem, e também `credentials,` (linha 60) e `credentialsKeyFile,` (linha 70) do objeto de retorno.
- `config.test.ts` acompanha: sai o teste de `credentials`/`credentialsKeyFile`, e saem as asserções de `backupDir` e `FACULDOUG_BACKUP_DIR` de `config.test.ts:101-123`. Entra `FACULDOUG_MASTER_KEY_FILE vira masterKeyFile; vazio vira null`.

### 4.2 `apps/server/src/master-key.ts` (novo)

```ts
/** Lê o arquivo da chave mestra: 64 caracteres hexadecimais, com espaço ou quebra de linha nas pontas. */
export function loadMasterKey(path: string): Buffer;
/** HKDF-SHA256 da chave mestra; salt `faculdoug-vault-v1`; info = contexto; 32 bytes. */
export function deriveKey(master: Buffer, context: string): Buffer;
/** CLI: com `--key-stdin` em argv, lê a chave da entrada padrão inteira; senão `loadMasterKey(env.FACULDOUG_MASTER_KEY_FILE)`. */
export async function readMasterKeyForCli(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<Buffer>;
```

- `loadMasterKey`: se a leitura falhar, lança `new Error('chave mestra ausente')`. Se o conteúdo, depois de `trim()`, não casar com `/^[0-9a-f]{64}$/i`, lança `new Error('chave mestra inválida')`. Devolve `Buffer.from(hex, 'hex')`.
- `deriveKey(master, context) = Buffer.from(hkdfSync('sha256', master, Buffer.from('faculdoug-vault-v1'), Buffer.from(context, 'utf8'), 32))`.
- Contextos: `user:<userId>` para o cofre do aluno, `global` para o cofre global, `admin:<adminId>` para o TOTP do admin.
- `readMasterKeyForCli` sem `--key-stdin` e sem `FACULDOUG_MASTER_KEY_FILE` lança `new Error('FACULDOUG_MASTER_KEY_FILE ausente')`. Com `--key-stdin`, o texto lido passa pela mesma validação de `loadMasterKey`.
- Teste `master-key.test.ts`:
  - chave válida com `\n` no fim;
  - arquivo ausente lança `chave mestra ausente`;
  - conteúdo com 63 caracteres lança `chave mestra inválida`;
  - `deriveKey` é determinístico e dá chaves diferentes para `user:a` e `user:b`.

### 4.3 `apps/server/src/file-vault.ts`

- `fileEntryFactory({dir, keyFile})` (linhas 51-119) vira `createVault({ dir, key }: { dir: string; key: Buffer }): (name: string) => KeyringEntry`. O comportamento é o mesmo:
  - formato `v1:`;
  - AES-256-GCM com AAD = nome;
  - regra de nome `/^[a-z][a-z-]*$/`;
  - diretório `0700` e arquivo `0600`;
  - escrita atômica com `.tmp` e `rename`.

  A diferença é que a chave chega pronta: `readKey` sai, e com ele as mensagens `chave do cofre ausente` e `chave do cofre inválida`. Uma chave com tamanho diferente de 32 bytes lança `VaultError('chave do cofre inválida')` já na chamada de `createVault`.
- Funções novas no mesmo arquivo:

```ts
/** Cifra um texto curto com a chave e o nome como AAD; devolve `v1:` + base64(iv‖tag‖ct). */
export function sealString(key: Buffer, name: string, plaintext: string): string;
/** Inverso de `sealString`; lança `VaultError('cofre ilegível')` se o formato, a chave ou o nome não baterem. */
export function openString(key: Buffer, name: string, sealed: string): string;
/** `secureDelete` em cada arquivo regular sob `dir` (recursivo) e depois `rmSync(dir, { recursive: true, force: true })`. Diretório ausente não é erro. */
export function secureDeleteTree(dir: string): void;
```

- `createVault` usa `sealString` e `openString` internamente, para que o formato seja um só.
- `file-vault.test.ts` passa a usar `createVault` com `randomBytes(32)`. Os testes que dependiam de `keyFile` ausente ou inválido viram estes dois: `chave de 16 bytes lança chave do cofre inválida` e `openString com outra chave lança cofre ilegível`. Entram também `sealString/openString ida e volta` e `secureDeleteTree apaga a árvore e não falha sem diretório`. O `describe` de `file-vault.test.ts:149-274` (cinco testes sobre `createContext`) sai inteiro. Destino de cada cobertura: gravação de `unipampa-sessions.enc` passa ao teste "sem senha em disco" (seção 16.3); remoção de `unipampa.enc` deixa de existir (seção 4.5); o teste de `:216` (outra chave) vira `SessionStore com chave errada devolve null` em `apps/server/src/credentials.test.ts` (novo, task 1.6); o de `:230` (apagar remove os `.enc`) é coberto pelo caso `DELETE /api/session apaga users/<id>/` de `session-routes.test.ts`; o de `:264` (desconectar remove `google-token.enc`) vira o caso `DELETE /api/google/connection apaga users/<id>/vault/google-token.enc e mantém vault/google-client.enc` em `routes/google-routes.test.ts`.

### 4.4 `apps/server/src/credentials.ts`

O arquivo fica, com isto:

- Ficam `UnipampaSessions` (linhas 6-13), `KeyringEntry` (linhas 15-19), `SESSIONS_ENTRY` (linha 23) e `parseSessions`.
- Saem o import de `@napi-rs/keyring`, `EntryFactory`, `LEGACY_PASSWORD_ENTRY`, `defaultEntryFactory`, `removeLegacyPassword` e todo o código de modo (`mode`, `keyring` e `fallBack`).
- `SessionStore` passa a ser:

```ts
export class SessionStore {
  private memory: UnipampaSessions | null = null;
  constructor(private readonly entry: KeyringEntry) {
    try {
      const raw = entry.getPassword();
      this.memory = raw ? parseSessions(raw) : null;
    } catch {
      this.memory = null; // cofre ilegível: o aluno entra de novo
    }
  }
  load(): UnipampaSessions | null { return this.memory; }
  save(s: UnipampaSessions): void { this.entry.setPassword(JSON.stringify(s)); this.memory = s; }
  clear(): void { this.memory = null; this.entry.deletePassword(); }
}
```

  `save` e `clear` deixam o erro do cofre subir.

### 4.5 Remoções ligadas ao chaveiro

- Dependência `@napi-rs/keyring` de `apps/server/package.json` (linha 18), removida com `pnpm --filter @faculdoug/server remove @napi-rs/keyring`.
- `test-support/keyring-guard.ts` (raiz do repo) e a entrada correspondente em `setupFiles` de `vitest.config.ts` na raiz. Se `setupFiles` ficar vazio, a chave sai.
- `removeLegacyPassword` e o log `legacy_password_removed`: a senha antiga já foi apagada na produção pela fase S, e a migração da seção 13.5 apaga o diretório `credentials/` inteiro.
- `sessionEntryFactory` de `context.ts:116-120`.

### 4.6 `apps/server/src/google/credentials.ts`

O arquivo é reescrito:

- Saem o import de `@napi-rs/keyring`, `GoogleEntryName`, `GoogleEntryFactory`, `defaultGoogleEntryFactory`, `KeyringSlot` e `GoogleCredentialStore`.
- Ficam `GoogleClientSecret`, `GoogleTokenRecord`, `parseClient`, `parseToken` e `parseJson`.
- Entra:

```ts
/** Um valor JSON numa entrada do cofre, com cópia em memória. Leitura ilegível vira `null`; gravar e apagar deixam o erro subir. */
export class JsonSlot<T> {
  private memory: T | null = null;
  constructor(private readonly entry: KeyringEntry, parse: (raw: unknown) => T | null) {
    try {
      const raw = entry.getPassword();
      this.memory = raw ? parseJson(raw, parse) : null;
    } catch {
      this.memory = null;
    }
  }
  load(): T | null { return this.memory; }
  save(value: T): void { this.entry.setPassword(JSON.stringify(value)); this.memory = value; }
  clear(): void { this.memory = null; this.entry.deletePassword(); }
}
export const clientSlot = (entry: KeyringEntry) => new JsonSlot(entry, parseClient);
export const tokenSlot = (entry: KeyringEntry) => new JsonSlot(entry, parseToken);
```

- `parseClientJson(json: string, publicOrigin: string | null): GoogleClientSecret | null` aceita só a chave `web` (o JSON com `installed` devolve `null`). As regras de `client_id` e `client_secret` são as atuais (linhas 139-141). Além delas, `redirect_uris` precisa ser um array de strings que:
  - contenha `${publicOrigin}/api/google/callback`, quando `publicOrigin !== null`;
  - tenha pelo menos um item terminado em `/api/google/callback`, quando `publicOrigin === null`.

  Fora disso, devolve `null`. O comentário de cabeçalho do arquivo passa a descrever o cofre por aluno (seção 6.3) e o cofre global.

## 5. Registro global

### 5.1 Arquivos

`apps/server/src/registry/`:

- `migrations.ts` exporta `REGISTRY_MIGRATIONS: readonly string[]`, com uma migração (R1).
- `db.ts` exporta `openRegistry(dataDir: string): Promise<NodeDb>`: faz `mkdirSync(dataDir, { recursive: true })`, depois `openNodeDb(join(dataDir, 'registry.db'))` e `runMigrations(db, REGISTRY_MIGRATIONS)` (de `@faculdoug/core`).
- `users.ts`, `app-sessions.ts`, `login-attempts.ts`, `admins.ts` e `server-alerts.ts`: funções da seção 5.3.

### 5.2 Migração R1

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  matricula TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  terms_version TEXT,
  terms_accepted_at INTEGER
);
CREATE TABLE admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_sealed TEXT NOT NULL,
  totp_last_step INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE TABLE app_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  admin_id TEXT REFERENCES admins(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK ((user_id IS NULL) <> (admin_id IS NULL))
);
CREATE INDEX app_sessions_user ON app_sessions(user_id);
CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('matricula','ip','admin')),
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX login_attempts_key ON login_attempts(kind, key, at);
CREATE TABLE server_alerts (
  dedupe_key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
```

Todos os tempos estão em segundos Unix. `openNodeDb` já liga `foreign_keys = ON` (`db-node.ts:20`), então a cascata vale sem pragma extra.

### 5.3 Funções do registro

Todas recebem `db: DbAdapter` (ou `DbTx`) como primeiro argumento:

```ts
// users.ts
export interface UserRow { id: string; matricula: string; createdAt: number; lastSeenAt: number; termsVersion: string | null; termsAcceptedAt: number | null }
export function findUserByMatricula(db, matricula: string): Promise<UserRow | null>;
export function findUserById(db, id: string): Promise<UserRow | null>;
export function insertUser(db, row: { id: string; matricula: string; now: number }): Promise<void>; // created_at = last_seen_at = now; termos NULL
export function acceptTerms(db, id: string, version: string, now: number): Promise<void>;
export function touchUser(db, id: string, now: number): Promise<void>; // last_seen_at = now
export function listUsers(db): Promise<UserRow[]>; // ORDER BY last_seen_at DESC
export function listUsersWithTerms(db, version: string): Promise<UserRow[]>; // terms_version = version ORDER BY created_at
export function listInactiveUserIds(db, before: number): Promise<string[]>; // last_seen_at < before
export function deleteUser(db, id: string): Promise<void>;

// app-sessions.ts
export function createAppSession(db, owner: { userId: string } | { adminId: string }, now: number, ttlSeconds: number): Promise<string>; // devolve o token
export function findAppSession(db, token: string, now: number): Promise<{ tokenHash: string; userId: string | null; adminId: string | null; lastUsedAt: number } | null>; // só expires_at > now
export function renewAppSession(db, tokenHash: string, now: number, ttlSeconds: number): Promise<void>;
export function deleteAppSession(db, token: string): Promise<void>;
export function deleteExpiredAppSessions(db, now: number): Promise<void>;

// login-attempts.ts
export type AttemptKind = 'matricula' | 'ip' | 'admin';
export function reserveAttempts(db, keys: { kind: AttemptKind; key: string; limit: number }[], now: number): Promise<number[] | null>; // ids reservados, ou null se algum limite estourou
export function releaseAttempts(db, ids: number[]): Promise<void>;
export function clearAttempts(db, kind: AttemptKind, key: string): Promise<void>;
export function deleteOldAttempts(db, before: number): Promise<void>;

// admins.ts
export interface AdminRow { id: string; username: string; passwordHash: string; totpSealed: string; totpLastStep: number; createdAt: number; lastLoginAt: number | null }
export function findAdminByUsername(db, username: string): Promise<AdminRow | null>;
export function findAdminById(db, id: string): Promise<AdminRow | null>;
export function insertAdmin(db, row: Omit<AdminRow, 'totpLastStep' | 'lastLoginAt'>): Promise<void>;
export function updateAdminPassword(db, id: string, passwordHash: string): Promise<void>;
export function updateAdminTotp(db, id: string, totpSealed: string): Promise<void>; // zera totp_last_step
export function recordAdminLogin(db, id: string, step: number, now: number): Promise<boolean>; // UPDATE ... WHERE id=? AND totp_last_step < step; true se mudou 1 linha
export function deleteAdmin(db, username: string): Promise<boolean>;
export function listAdmins(db): Promise<AdminRow[]>;

// server-alerts.ts
export function insertServerAlert(db, a: { dedupeKey: string; title: string; body: string; createdAt: number }): Promise<void>; // INSERT OR IGNORE
export function listServerAlerts(db, limit: number): Promise<{ title: string; body: string; createdAt: number }[]>; // ORDER BY created_at DESC
export function deleteOldServerAlerts(db, before: number): Promise<void>;
```

- Token da sessão do app: `randomBytes(32).toString('base64url')`. No banco vai só `token_hash = createHash('sha256').update(token).digest('hex')`.
- `id` de usuário e de admin: `randomBytes(16).toString('hex')`.
- `reserveAttempts` roda numa transação. Ela insere uma linha por chave com `at = now` e, para cada chave, conta as linhas com `at > now - 900`. Se alguma contagem passar do `limit` da chave, apaga as linhas recém-inseridas e devolve `null`. Senão devolve os ids inseridos.
- Testes em `apps/server/src/registry/registry.test.ts`, num registro temporário:
  - CRUD de cada função;
  - `deleteUser` apaga as `app_sessions` do usuário (cascata);
  - `findAppSession` não devolve sessão vencida;
  - `reserveAttempts` com limite 5 aceita a 5ª reserva e recusa a 6ª, sem deixar a 6ª gravada;
  - `recordAdminLogin` recusa um passo igual ao último.

## 6. Contextos

### 6.1 `ServerContext` (novo, `apps/server/src/server-context.ts`)

```ts
export interface ServerContext {
  config: Config;
  logger: Logger;
  masterKey: Buffer;
  registry: NodeDb;
  students: Students;
  library: LibraryService;
  /** Agendador global do cardápio do RU (seção 11.1). */
  ruMenu: Scheduler;
  /** Última semana do RU buscada, para contextos abertos depois (seção 11.1). */
  ruWeek: RuMenuWeek | null;
  /** Cliente OAuth Web do servidor, na entrada `google-client` do cofre global (seção 10.1). */
  googleClient: JsonSlot<GoogleClientSecret>;
  serverStatusDeps: ServerStatusDeps;
  serverWatch: ServerWatch;
  unipampaSlots: Semaphore;
  googleSlots: Semaphore;
  /** Fábricas dos clientes, uma por servidor, usadas pelo login e pelos contextos de aluno. */
  createMoodleClient(): MoodleClient;
  createGuriClient(): GuriClient;
}

export interface ServerContextOptions {
  config: Config;
  logger: Logger;
  masterKey: Buffer;
  /** `true` só em `startServer`: abrir um contexto inicia os agendadores dele (seção 6.4). */
  startSchedulers: boolean;
  syncRunner?: SyncRunner;
  createMoodleClient?: () => MoodleClient;
  createGuriClient?: () => GuriClient;
  createPergamumClient?: () => PergamumClient;
  google?: Pick<GoogleAccountOptions, 'http' | 'syncRunner'>;
  serverStatusDeps?: ServerStatusDeps;
}

export async function createServerContext(opts: ServerContextOptions): Promise<ServerContext>;
export async function closeServerContext(server: ServerContext): Promise<void>;
```

- `RuMenuWeek` é o tipo que `parseRuMenu` devolve (`packages/core/src/ru/menu-parser.ts:58`), importado de `@faculdoug/core`.
- `createServerContext`, nesta ordem:
  1. `registry = await openRegistry(config.dataDir)`;
  2. `googleClient = clientSlot(createVault({ dir: join(config.dataDir, 'vault'), key: deriveKey(masterKey, 'global') })('google-client'))`;
  3. `library` com o `defaultPergamumClient` atual (`context.ts:194-200`) ou `opts.createPergamumClient()`;
  4. os dois semáforos (seção 6.6);
  5. `ruMenu` (seção 11.1), `serverStatusDeps` e `serverWatch` (seção 13.1);
  6. `students = new Students(server, opts)` (seção 6.4).

  O `defaultMoodleFactory` (`context.ts:183-191`) e a fábrica do GURI (`context.ts:206`) vão para `server-context.ts`. `server.createMoodleClient` e `server.createGuriClient` são `opts.createMoodleClient ?? defaultMoodleFactory(config)` e `opts.createGuriClient ?? (() => new GuriClient({ baseUrl: config.guriBaseUrl, userAgent: userAgent() }))`, criados uma vez por servidor e repassados a cada `openStudentContext`.
- `closeServerContext`: `await students.closeAll()`, `await ruMenu.stop()`, `await serverWatch.stop()`, `registry.close()`.

### 6.2 `AppContext` (o contexto de um aluno)

O nome `AppContext` e o arquivo `apps/server/src/context.ts` continuam, para as rotas de aluno não mudarem de assinatura.

- Campos que saem: `ruMenu`, `serverStatusDeps` e `serverWatch`.
- Campos que entram:
  - `userId: string`;
  - `matricula: string`;
  - `dataDir: string`, que é `join(config.dataDir, 'users', userId)`;
  - `slots: { unipampa: Semaphore; google: Semaphore }`, as instâncias globais.
- `config` e `library` são referências às instâncias do `ServerContext`.
- `db`, `sessions`, `moodle`, `guri`, `authProblem`, `syncGate`, `scheduler`, `google`, `createMoodleClient` e `createGuriClient` mantêm nome e significado.
- `createContext(opts: ContextOptions)` sai. No lugar dela entra:

```ts
/** Abre o contexto do aluno: base em `users/<id>/faculdoug.db`, cofre em `users/<id>/vault/`, sessões restauradas. Não inicia agendadores. */
export async function openStudentContext(server: ServerContext, user: { id: string; matricula: string }, opts: StudentContextOptions): Promise<AppContext>;
export interface StudentContextOptions {
  syncRunner?: SyncRunner;
  createMoodleClient: () => MoodleClient;
  createGuriClient: () => GuriClient;
  google?: Pick<GoogleAccountOptions, 'http' | 'syncRunner'>;
}
```

  Passos, na ordem do `createContext` atual (`context.ts:202-244`), menos o que saiu:
  1. `db = await openDatabase(dataDir)`;
  2. `const vault = createVault({ dir: join(dataDir, 'vault'), key: deriveKey(server.masterKey, \`user:${user.id}\`) })`;
  3. `sessions = new SessionStore(vault(SESSIONS_ENTRY))`;
  4. objeto do contexto e `restoreSessions(ctx)`;
  5. `Scheduler` com `performSync`, como hoje;
  6. `google = new GoogleAccount({ config, host: ctx, client: server.googleClient, token: tokenSlot(vault('google-token')), slot: server.googleSlots, ...opts.google })` e `loadProblem()`;
  7. se `server.ruWeek !== null`, `replaceRuWeek(db, server.ruWeek, agora)` num `try/catch` que registra `ru_menu_error {code:'db'}`.
- `performSync`: logo depois do `if (!ctx.sessions.load()) return;`, faz `const release = await ctx.slots.unipampa.acquire(opts.signal); if (release === null) return;` e libera com `release()` num `finally` que envolve o resto da função.
- `openDatabase`, `saveAuthProblem`, `restoreSessions` e `persistSessions` continuam em `context.ts`. Saem `wipeData`, `wipeLocked`, `wipeLock`, `retiredDbs`, `checkServer`, `deleteDbFiles` e `DB_FILES` (`context.ts:69-73`, `247-311`).
- `closeStudentContext(ctx)`, nesta ordem: `await ctx.scheduler.stop()`, `await ctx.google.scheduler.stop()`, `await ctx.db.closeQueued()`.

### 6.3 Layout do diretório de dados

```
<dataDir>/registry.db
<dataDir>/vault/google-client.enc
<dataDir>/users/<userId>/faculdoug.db (+ -wal, -shm)
<dataDir>/users/<userId>/vault/unipampa-sessions.enc
<dataDir>/users/<userId>/vault/google-token.enc
```

O registro é o único lugar onde a matrícula aparece fora da base do próprio aluno.

### 6.4 `Students` (`apps/server/src/students.ts`)

```ts
export class NotAuthenticated extends Error { override readonly name = 'NotAuthenticated'; }

export class Students {
  constructor(server: ServerContext, opts: ServerContextOptions);
  /** Contexto aberto do aluno, abrindo se preciso, sob o lock do aluno. Sem linha em `users`: `NotAuthenticated`. */
  get(userId: string): Promise<AppContext>;
  /** App Hono do aluno (seção 7.2), criado uma vez junto do contexto. */
  app(userId: string): Promise<Hono>;
  /** Cópia da lista de contextos abertos. */
  open(): AppContext[];
  /** Inicia os agendadores do aluno se `startSchedulers` e os termos estão aceitos na versão atual. */
  startIfAllowed(ctx: AppContext, firstRunDelayMs?: number): Promise<void>;
  /** Roda `fn` com o lock do aluno tomado e o contexto aberto (ou `null` se não há linha em `users`). */
  withLock<T>(userId: string, fn: (ctx: AppContext | null) => Promise<T>): Promise<T>;
  /** Tira do mapa e fecha. Supõe o lock tomado. */
  closeLocked(userId: string): Promise<void>;
  closeAll(): Promise<void>;
  /** Abre na inicialização todos os usuários com termos atuais, por `created_at`, com atraso 5000 + i × 20000 ms. */
  openAllAtStartup(): Promise<void>;
}
```

- Mapa interno: `Map<userId, { ctx: AppContext; app: Hono }>`. Os locks ficam em `Map<userId, ReturnType<typeof createLock>>`, criados sob demanda.
- Função privada `openLocked(userId: string, firstRunDelayMs?: number)`, que supõe o lock tomado: devolve a entrada existente ou lê `findUserById`. Sem linha, lança `NotAuthenticated`. Com linha, chama `openStudentContext(server, {id, matricula}, ...)`, cria o app com `createStudentApp(ctx)`, guarda no mapa e chama `startIfAllowed(ctx, firstRunDelayMs)`.
- `get(userId)` toma o lock e chama `openLocked(userId)`. `withLock` toma o lock e usa `openLocked(userId)` capturando `NotAuthenticated` como `null`.
- `openAllAtStartup()`: lê os usuários com `terms_version = TERMS_VERSION` ordenados por `created_at` (consulta `listUsersWithTerms(registry, version)` em `registry/users.ts`, `ORDER BY created_at`) e, para o i-ésimo (a partir de 0), toma o lock do aluno e chama `openLocked(id, 5000 + i * 20000)`.
- `startIfAllowed`: com `opts.startSchedulers === true`, relê `findUserById`. Se `termsVersion === TERMS_VERSION` e `ctx.scheduler.nextRunAt === null`, chama `ctx.scheduler.start(firstRunDelayMs ?? FIRST_RUN_DELAY_MS)` e `ctx.google.scheduler.start()`.
- `Scheduler.start(firstRunDelayMs = FIRST_RUN_DELAY_MS)` passa a receber o atraso da primeira execução (`scheduler.ts:52-69`). Os chamadores atuais continuam sem argumento.
- `closeLocked`: remove do mapa **antes** de chamar `closeStudentContext`.
- `closeAll`: para cada `userId` aberto, toma o lock e chama `closeLocked`.
- Teste `students.test.ts` (com `startSchedulers: true` e `syncRunner` que não faz nada): dois usuários com termos atuais e `created_at` 1 e 2; antes de `openAllAtStartup()`, o teste grava sessões no cofre de cada um com `new SessionStore(createVault({ dir: join(dataDir, 'users', id, 'vault'), key: deriveKey(masterKey, \`user:${id}\`) })(SESSIONS_ENTRY)).save({ username: <matrícula>, moodle: null, guri: null, savedAt: 0 })`, porque `Scheduler.start` só usa o atraso da primeira execução quando `hasCredential()` é verdadeiro (`scheduler.ts:55`); depois de `openAllAtStartup()`, `nextRunAt` do segundo fica 20000 ms depois do primeiro (tolerância de 1000 ms); um terceiro usuário sem termos não é aberto.

### 6.5 Desligamento

- `startServer` (`main.ts:68-126`): as checagens de `webDist` e de instância já rodando (`main.ts:74-83`) ficam como estão e vêm primeiro. Os passos abaixo substituem `main.ts:85-87` (logger, `createContext` e `createApp`) e `main.ts:100-103` (os quatro `start()`), nas mesmas posições; o `listen` de `main.ts:88-99` fica. O corpo de `close()` (`main.ts:110-122`) é inteiro substituído pela lista abaixo. `ctx` deixa de existir no corpo de `startServer`. Nomes: o contexto global é `const serverCtx = await createServerContext(...)`; `server` continua sendo o `Server` HTTP de `main.ts:88`. Quando o `listen` falha (`main.ts:91-92`), `ctx.db.close()` vira `await closeServerContext(serverCtx)`; o resto do `catch` fica igual.
  1. Sem `config.masterKeyFile`, lança `new Error('FACULDOUG_MASTER_KEY_FILE ausente')`.
  2. Lê a chave com `loadMasterKey`.
  3. Chama `migrateLegacy` (seção 13.5).
  4. Cria o `ServerContext` com `startSchedulers: true`, o app raiz (`createApp(serverCtx)`) e o listener.
  5. Chama `await serverCtx.students.openAllAtStartup()`, `serverCtx.ruMenu.start()`, `serverCtx.serverWatch.start()` e `startDailyJob(serverCtx)` (seção 8.7).
- `StartOptions` perde `entryFactory` e `googleEntryFactory` e ganha `masterKey?: Buffer`, só para testes. Com ele, os passos 1 e 2 são pulados.
- `RunningServer.ctx` vira `server: ServerContext`, com valor `serverCtx`. `close()`, nesta ordem:
  1. para o trabalho diário;
  2. `server.closeAllConnections()`;
  3. espera o `server.close`;
  4. `await closeServerContext(serverCtx)`.
- No bloco de entrada (`main.ts:128-131`), com servidor iniciado, entra o tratamento de sinais: `process.once('SIGTERM', stop)` e `process.once('SIGINT', stop)`, com `const stop = () => void result.close().then(() => process.exit(0), () => process.exit(1));`.

### 6.6 Concorrência de sincronização

- `apps/server/src/semaphore.ts` (novo):

```ts
export interface Semaphore { acquire(signal?: AbortSignal): Promise<(() => void) | null> }
export function createSemaphore(max: number): Semaphore; // FIFO; sinal abortado antes da vaga: sai da fila e resolve null
```

- `unipampaSlots = createSemaphore(2)` e `googleSlots = createSemaphore(2)`.
- `GoogleAccountOptions` ganha `slot: Semaphore`. Em `GoogleAccount.sync`, depois da checagem de `secret/token/problem`, faz `const release = await this.opts.slot.acquire(signal); if (release === null) return;` e libera num `finally` que envolve o resto.
- Teste `semaphore.test.ts`:
  - com `max = 2`, a terceira espera até uma liberação;
  - a ordem é FIFO;
  - abortar na fila resolve `null` e não consome vaga.

## 7. App raiz e despacho

### 7.1 `createApp(server: ServerContext): Hono` (`apps/server/src/app.ts`)

Ordem de registro:

1. `accessLog(server.logger)` e `securityMiddleware(server.config)`, como hoje.
2. Rotas globais:
   - `healthRoutes`;
   - `sessionRoutes(server)` (seção 8): `GET` e `POST /api/session`, `POST /api/session/logout`, `DELETE /api/session`;
   - `termsRoutes(server)`: `POST /api/terms/accept`;
   - `googleCallbackRoute(server)`: `GET /api/google/callback`;
   - `adminRoutes(server)`: `/api/admin/*`.
3. `app.all('/api/*', studentDispatch(server))` (seção 7.3).
4. Front estático e fallback de SPA (`app.ts:49-51`), sem mudança.
5. `onError`, igual ao atual, com `server.logger`.

`createApp` deixa de montar diretamente as rotas de aluno e `serverRoutes`.

### 7.2 `createStudentApp(ctx: AppContext): Hono` (`apps/server/src/student-app.ts`, novo)

Monta, nesta ordem, as rotas de aluno de hoje:

- `syncRoutes`, `dashboardRoutes`, `coursesRoutes`, `calendarRoutes`, `notificationsRoutes`, `hoursRoutes`, `academicRoutes`, `linksRoutes`, `notesRoutes`, `assignmentsRoutes`;
- `googleRoutes` (seção 10.2), `mailRoutes`, `chatRoutes`, `libraryRoutes`.

Depois vêm `app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404))` e o mesmo `onError` do app raiz (log com `name` e `message`, `500 {error:'internal'}`), com `ctx.logger`.

O app de aluno não lê cookie e não acessa o registro: essa é a fronteira de isolamento.

`apps/server/src/routes/server.ts` sai. A rota passa ao admin (seção 9.4).

### 7.3 `studentDispatch(server)`

Arquivo: `apps/server/src/dispatch.ts` (novo), junto com `authenticateStudent` (seção 8.1).

Para toda requisição `/api/*` que não casou com rota global:

1. `const auth = await authenticateStudent(server, c)` (seção 8.1). Se `auth === null`, responde `401 {error:'not_authenticated'}`.
2. Se `auth.user.termsVersion !== TERMS_VERSION`, responde `403 {error:'terms_required'}`.
3. `const app = await server.students.app(auth.user.id)`. Se lançar `NotAuthenticated`, responde `401 {error:'not_authenticated'}`.
4. `const res = await app.fetch(c.req.raw, c.env)`. Se `auth.setCookie` não for `null`, acrescenta esse `Set-Cookie` a `res.headers` com `res.headers.append('set-cookie', auth.setCookie)`. Devolve `res`.

## 8. Conta do aluno

### 8.1 Cookie de sessão do app

- Nome `faculdoug_session`. Valor: o token da seção 5.3.
- `cookieHeader(c, name, token, maxAgeSeconds)` em `apps/server/src/cookies.ts` (novo) produz `<name>=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=<n>`. Acrescenta `; Secure` quando `config.publicOrigin !== null` e o `Host` da requisição é igual a `new URL(config.publicOrigin).host`. Para expirar, usa `Max-Age=0` e valor vazio.
- `readCookie(c, name): string | null` usa `getCookie` de `hono/cookie`.
- Validade do aluno: `STUDENT_SESSION_TTL = 2_592_000` (30 dias), renovada no uso.
- `authenticateStudent(server, c): Promise<{ user: UserRow; tokenHash: string; setCookie: string | null } | null>`:
  1. lê o cookie; sem cookie, `null`;
  2. `findAppSession(registry, token, agora)`; sem linha ou com `userId === null`, `null`;
  3. `findUserById`; sem usuário, `null`;
  4. se `agora - lastUsedAt > 3600`, chama `renewAppSession(..., STUDENT_SESSION_TTL)` e `touchUser(registry, id, agora)`, e devolve `setCookie = cookieHeader(c, 'faculdoug_session', token, STUDENT_SESSION_TTL)`; senão `setCookie = null`.
- `SameSite=Lax` é necessário para o retorno do Google, que é uma navegação de topo vinda de `accounts.google.com`. A proteção contra CSRF continua sendo `X-Faculdoug: 1` e `Origin` nas mutações (`security.ts:28-40`).

### 8.2 `GET /api/session` (global)

- Sem aluno autenticado: `{ authenticated: false, termsVersion: TERMS_VERSION, authProblem: { moodle: null, guri: null } }`.
- Com aluno autenticado e termos atuais: abre o contexto (`students.get`) e responde `{ authenticated: true, username: user.matricula, firstName?, termsAccepted: true, termsVersion: TERMS_VERSION, authProblem: ctx.authProblem }`, com `firstName` de `meta.first_name` quando não nulo.
- Com aluno autenticado e termos desatualizados: `{ authenticated: true, username: user.matricula, termsAccepted: false, termsVersion: TERMS_VERSION, authProblem: { moodle: null, guri: null } }`, sem abrir o contexto.
- Repassa `setCookie` quando houver.
- `SessionResponse` (`packages/core/src/api-types.ts:163-168`) passa a ser `{ authenticated: boolean; username?: string; firstName?: string; termsAccepted?: boolean; termsVersion: string; authProblem: AuthProblemState }`.

### 8.3 Termos de uso

- `packages/core/src/terms.ts` (novo) exporta `TERMS_VERSION = '1'` e `TERMS_TEXT`: um array de `{ title: string | null; body: string }` com os parágrafos da seção 19, na ordem. O primeiro tem `title: null` e o resto usa o rótulo em negrito como `title`. O arquivo é exportado por `packages/core/src/index.ts`.
- `POST /api/terms/accept`, corpo `{ version: string }`:
  1. exige aluno autenticado (senão `401 not_authenticated`);
  2. `version !== TERMS_VERSION` responde `400 {error:'invalid_body'}`;
  3. senão chama `acceptTerms(registry, id, TERMS_VERSION, agora)`, depois `ctx = await students.get(id)` e `await students.startIfAllowed(ctx)`;
  4. loga `{event:'terms_accepted'}` e responde `204`.

### 8.4 Limite de tentativas

- Limites: `matricula` 5, `ip` 20, `admin` 5, numa janela de 900 s.
- IP do cliente, em `clientIp(c)` de `apps/server/src/client-ip.ts` (novo):
  - `remote = c.env?.incoming?.socket?.remoteAddress ?? '127.0.0.1'`;
  - se `remote` for `127.0.0.1`, `::1` ou `::ffff:127.0.0.1` e houver `X-Forwarded-For`, usa o último valor da lista (separador `,`, com `trim`);
  - senão usa `remote`.

  O `tailscale serve` desta VPS substitui o `X-Forwarded-For` pelo IP de tailnet do cliente (medido em 2026-12-11). A change do campus revisa a regra para o proxy de lá.
- Antes de contatar a Unipampa: `ids = reserveAttempts(registry, [{kind:'matricula', key: username, limit: 5}, {kind:'ip', key: ip, limit: 20}], agora)`. Se for `null`, loga `{event:'login_rate_limited'}` e responde `429 {error:'too_many_attempts'}`.
- Depois do desfecho:
  - `401 invalid_credentials`: as reservas ficam;
  - login aceito: `clearAttempts(registry, 'matricula', username)` e `releaseAttempts(registry, [id da reserva de IP])`;
  - qualquer outro desfecho (`502`, `401 captcha_required`, exceção): `releaseAttempts(registry, ids)`, num `finally`.

### 8.5 `POST /api/session` (global)

Corpo: `{ username: /^\d{6,12}$/, password: string 1..200, acceptTerms?: string }`. Ordem:

1. Corpo inválido: `400 {error:'invalid_body'}`.
2. `existing = findUserByMatricula(registry, username)`. Se `existing === null` ou `existing.termsVersion !== TERMS_VERSION`, e `acceptTerms !== TERMS_VERSION`, responde `409 {error:'terms_required', termsVersion: TERMS_VERSION}`. Não contata ninguém, não reserva tentativa e não grava nada.
3. Reserva (seção 8.4).
4. Login nos dois sistemas e decisão por fonte, exatamente como o handler atual (`routes/session.ts:54-80`), com os clientes criados por `server.createMoodleClient()` e `server.createGuriClient()`. Recusado: ajusta as reservas e responde como hoje.
5. Aceito, nesta ordem:
   1. Conta, nesta ordem fixa:
      - se `existing === null`: `insertUser(registry, { id: randomBytes(16).toString('hex'), matricula: username, now })`. Se o insert falhar por `UNIQUE` (outro login da mesma matrícula nova chegou junto), relê `findUserByMatricula` e segue com essa linha;
      - para qualquer conta: se `acceptTerms === TERMS_VERSION` e a versão gravada for diferente de `TERMS_VERSION`, chama `acceptTerms(registry, id, TERMS_VERSION, agora)`;
      - sempre: `touchUser(registry, id, agora)`.
   2. `ctx = await students.get(id)`. Se lançar `NotAuthenticated` (conta excluída no meio), faz logout dos clientes `ok`, ajusta as reservas como "outro desfecho" e responde `401 {error:'not_authenticated'}`.
   3. A troca dos clientes segue o bloco das linhas 85-102 atuais, com uma diferença: além de `ctx.syncGate.lockAndWait()` (que já existe), trava também `ctx.google.scheduler.lockAndWait()` antes do `try`, e o `finally` chama `ctx.syncGate.unlock()` e `ctx.google.scheduler.unlock()`. O bloco `if (previous !== null && previous !== username) await wipeData(ctx)` (linhas 82-83) sai.
   4. Se a requisição trouxe um `faculdoug_session` válido, chama `deleteAppSession` dele. Depois cria `token = createAppSession(registry, { userId: id }, agora, STUDENT_SESSION_TTL)`.
   5. Ajusta as reservas (seção 8.4).
   6. Chama `await students.startIfAllowed(ctx)` e `ctx.scheduler.trigger('session')`.
   7. Loga `{event:'login_accepted', moodle, guri}`.
6. Responde `200` com o `SessionCreated` atual (`firstName`, `sources`) e o cabeçalho `Set-Cookie: faculdoug_session=<token>...`.

A senha só existe na variável `password` do handler e nas chamadas de `login()`. Nenhuma outra função a recebe.

### 8.6 `POST /api/session/logout` e `DELETE /api/session` (globais)

As duas exigem aluno autenticado, sem exigir termos atuais. Sem aluno autenticado, respondem `401 {error:'not_authenticated'}`.

- `POST /api/session/logout`:
  1. `await students.withLock(id, async (ctx) => { if (ctx) await signOutStudent(ctx); })`. `signOutStudent(ctx)` é o corpo atual das linhas 113-121 (logout remoto, `sessions.clear()`, `authProblem` dos dois como `session_expired`, sob `syncGate`), movido para `context.ts`. Como `withLock` abre o contexto, o logout funciona com termos desatualizados.
  2. `deleteAppSession(registry, token)`.
  3. Loga `{event:'session_ended'}` e responde `204` com o cookie expirado.

  A conta Google continua conectada, os dados ficam, e as outras sessões do app do mesmo aluno (outros navegadores) continuam válidas.
- `DELETE /api/session`: `await deleteStudent(server, id, 'self')` (seção 8.8) e responde `204` com o cookie expirado.

### 8.7 Trabalho diário (`apps/server/src/registry/daily.ts`)

`startDailyJob(server, now = () => Date.now()): { stop(): void }` agenda `runDailyJob(server, now())` com `setTimeout` de 60 s e depois a cada 24 h. `runDailyJob(server, nowMs)`, em segundos `t = floor(nowMs/1000)`:

1. para cada id de `listInactiveUserIds(registry, t - 180 * 86400)`, chama `deleteStudent(server, id, 'inactive')`, cada um num `try/catch` que loga `{event:'daily_job_error', step:'inactive'}`;
2. `deleteExpiredAppSessions(registry, t)`;
3. `deleteOldAttempts(registry, t - 86400)`;
4. `deleteOldServerAlerts(registry, t - 30 * 86400)`;
5. para cada subdiretório de `<dataDir>/users/` sem linha em `users`, chama `secureDeleteTree`. Guarda: se a tabela `users` estiver vazia e houver subdiretórios, o passo é pulado e loga `{event:'daily_job_error', step:'orphans', reason:'registry_empty'}`.

### 8.8 Exclusão de aluno (`students.ts`)

`deleteStudent(server, userId, reason: 'self' | 'admin' | 'inactive'): Promise<void>` chama `server.students.withLock(userId, async (ctx) => { ... })`. Com o contexto não nulo:

1. `await ctx.google.exclusive(async () => { await Promise.all([ctx.syncGate.lockAndWait(), ctx.google.scheduler.lockAndWait()]); ... })`. Dentro dele:
   1. `await ctx.google.forgetCredentials()`, num `try/catch` que só loga `{event:'student_delete_step_failed', step:'google'}`;
   2. se `ctx.sessions.load() !== null`, chama `await Promise.all([ctx.moodle.logout(), ctx.guri.logout()])`;
   3. os agendadores ficam travados (o contexto vai fechar).
2. `await server.students.closeLocked(userId)`.

Depois, com ou sem contexto:

3. `deleteUser(registry, userId)`, que apaga as sessões do app em cascata;
4. `secureDeleteTree(join(config.dataDir, 'users', userId))`;
5. loga `{event:'student_deleted', reason}`, sem matrícula e sem `userId`.

Uma queda entre os passos 3 e 4 é limpa pelo passo 5 do trabalho diário.

`GoogleAccount.forgetCredentials()` passa a apagar só o token (seção 10.2).

## 9. Administrador

### 9.1 Conta e CLI

- A conta é criada só pela CLI `apps/server/scripts/admin.ts`, com o script `"admin": "node --import tsx scripts/admin.ts"` em `apps/server/package.json`.
- Comandos (o primeiro argumento que não começa com `--`):
  - `create <username>`: `username` precisa casar com `/^[a-z][a-z0-9_-]{2,31}$/`. A CLI pede a senha duas vezes, sem eco, com mínimo de 12 caracteres. Gera o segredo TOTP, imprime a URI e pede um código atual. Grava só se o código for válido; senão sai com código 1 e `Código inválido.`.
  - `reset-totp <username>`: gera e confirma um segredo novo do mesmo jeito.
  - `reset-password <username>`: pede a senha nova duas vezes, sem eco, com mínimo de 12 caracteres.
  - `delete <username>`.
  - `list`: imprime `username criado último-login`, uma linha por admin, com datas ISO.
- A URI é `otpauth://totp/faculdoug:<username>?secret=<base32>&issuer=faculdoug&algorithm=SHA1&digits=6&period=30`.
- A chave mestra vem de `readMasterKeyForCli(process.argv, process.env)` e o registro de `openRegistry(process.env.FACULDOUG_DATA_DIR)`. Sem `FACULDOUG_DATA_DIR`, a CLI sai com código 1 e `FACULDOUG_DATA_DIR ausente`.
- Terminal: com `--key-stdin`, a entrada é `new tty.ReadStream(openSync('/dev/tty', 'r'))` e a saída dos prompts é `new tty.WriteStream(openSync('/dev/tty', 'w'))`; sem a opção, `process.stdin` e `process.stderr`. Se a entrada não for TTY (`!input.isTTY`), a CLI sai com código 1 e `Rode num terminal.`.
- Leitura sem eco, em `apps/server/scripts/admin.ts`, função `askHidden(input, output, prompt): Promise<string>`: escreve o prompt, chama `input.setRawMode(true)`, `input.resume()` e acumula os caracteres de cada `data` (em `utf8`). `\r` ou `\n` termina; `\u007f` ou `\b` apaga o último caractere; `\u0003` (Ctrl+C) restaura o modo e sai com código 130. Nada é ecoado. No fim, `setRawMode(false)`, `input.pause()`, escreve `\n` e devolve a string. O código TOTP usa a mesma função.
- Verificação manual na VPS (passo 9 da seção 13.6): a senha e o código digitados não aparecem na tela.
- A lógica fica em `apps/server/src/admin/accounts.ts`; a CLI só lê o terminal e chama:

```ts
export function generateTotpSecret(): string; // 20 bytes aleatórios em base32 RFC 4648 sem padding
export async function hashPassword(password: string): Promise<string>;
export async function verifyPassword(password: string, hash: string): Promise<boolean>;
export async function createAdmin(registry: DbAdapter, masterKey: Buffer, a: { username: string; password: string; totpSecret: string }, now: number): Promise<void>;
export async function resetAdminTotp(registry: DbAdapter, masterKey: Buffer, username: string, totpSecret: string): Promise<void>;
export async function resetAdminPassword(registry: DbAdapter, username: string, password: string): Promise<void>;
```

- Hash: `scrypt` de `node:crypto` com `N=32768, r=8, p=1`, `keylen=32`, salt de 16 bytes e `maxmem: 64 * 1024 * 1024`. Formato `scrypt$32768$8$1$<salt base64>$<hash base64>`. A comparação usa `timingSafeEqual`.
- `createAdmin`: `id = randomBytes(16).toString('hex')`, `totp_sealed = sealString(deriveKey(masterKey, \`admin:${id}\`), 'totp', totpSecret)`.
- Comando exato na VPS:

  `sudo cat /etc/faculdoug/master.key | sudo -u faculdoug-app sh -c 'cd /opt/faculdoug/apps/server && FACULDOUG_DATA_DIR=/var/lib/faculdoug exec node --import tsx scripts/admin.ts --key-stdin create <username>'`

### 9.2 TOTP (`apps/server/src/admin/totp.ts`)

RFC 6238 com HMAC-SHA1, passo de 30 s e 6 dígitos, sem dependência externa:

```ts
export function base32Decode(s: string): Buffer;
export function base32Encode(b: Buffer): string;
export function totpCode(secretBase32: string, nowMs: number): string;
/** Passo aceito (t-1, t ou t+1) que gera `code`, ou `null`. */
export function matchTotp(secretBase32: string, code: string, nowMs: number): number | null;
```

Testes `totp.test.ts`: os vetores SHA1 do apêndice B da RFC 6238 (segredo ASCII `12345678901234567890`, tempos 59, 1111111109, 1111111111, 1234567890, 2000000000 e 20000000000, com os 6 últimos dígitos), e a ida e volta de `base32Encode`/`base32Decode`.

### 9.3 Login do admin

`authenticateAdmin` fica em `apps/server/src/admin/accounts.ts`.

- `POST /api/admin/session`, corpo `{ username: string 3..32, password: string 1..200, code: /^\d{6}$/ }`:
  1. reserva `[{kind:'admin', key: username, limit: 5}, {kind:'ip', key: clientIp(c), limit: 20}]`; com `null`, responde `429 too_many_attempts`;
  2. `findAdminByUsername`; confere a senha com `verifyPassword`; abre o segredo com `openString(deriveKey(masterKey, \`admin:${id}\`), 'totp', totpSealed)`; calcula `step = matchTotp(...)`;
  3. qualquer falha (admin ausente, senha errada, código fora da janela, ou `recordAdminLogin(registry, id, step, agora)` devolvendo `false` porque o passo já foi usado) responde `401 {error:'invalid_admin_credentials'}`, mantém as reservas e loga `{event:'admin_login', ok:false}`;
  4. sucesso: `clearAttempts('admin', username)`, `releaseAttempts([id da reserva de IP])`, `createAppSession(registry, { adminId }, agora, 28800)`, cookie `faculdoug_admin` com `Max-Age=28800`, log `{event:'admin_login', ok:true}`, resposta `204`.
- A sessão do admin vale 8 h fixas, sem renovação.
- `POST /api/admin/session/logout`: apaga a linha e expira o cookie. Responde `204`.
- `GET /api/admin/session` → `{ authenticated: boolean, username?: string }`.
- As demais rotas `/api/admin/*` exigem `authenticateAdmin(server, c)` (cookie `faculdoug_admin`, linha com `adminId` não nulo). Sem isso, respondem `401 {error:'not_authenticated'}`.
- O cookie de admin nunca é lido pelo despacho de aluno, e o cookie de aluno nunca é lido pelas rotas de admin.

### 9.4 O que o admin vê e faz

`apps/server/src/routes/admin.ts`:

- `GET /api/admin/students` → `[{ id, matricula, createdAt, lastSeenAt }]`, de `listUsers`, com os tempos em ISO 8601. Nenhum outro campo. A rota não abre base de aluno.
- `DELETE /api/admin/students/:id` (`id` precisa casar com `/^[0-9a-f]{32}$/`, senão `400 invalid_body`; usuário inexistente responde `404 not_found`) → `deleteStudent(server, id, 'admin')` e `204`.
- `GET /api/admin/server/status` → `readServerStatus(server.config, server.serverStatusDeps)`, sem a linha de backup (seção 13.1).
- `GET /api/admin/server/alerts` → `listServerAlerts(registry, 50)`, com `createdAt` em ISO.
- `GET /api/admin/google/client` → `{ client: 'present' | 'missing' }`.
- `PUT /api/admin/google/client {json}`: aceita o corpo atual de `ClientBody` (`routes/google.ts:7`), aplica `parseClientJson(json, config.publicOrigin)` e chama `server.googleClient.save(secret)`. JSON inválido responde `400 invalid_client_json`. Sucesso responde `204`.
- `DELETE /api/admin/google/client` → `server.googleClient.clear()` e `204`. As contas Google dos alunos continuam guardadas e só deixam de sincronizar (`canSync` exige cliente).
- `accessLog` troca o segmento depois de `/api/admin/students/` por `:id` antes de gravar o `path`.

## 10. Google com cliente Web

### 10.1 Cliente global

Fica no `ServerContext.googleClient` (seção 6.1). É uma instância só, compartilhada por todas as `GoogleAccount`. O cache de `GoogleClient` em `google/account.ts:91,127-132` é renomeado de `client` para `clientCache` (campo `private clientCache: { key: string; client: GoogleClient } | null` e os usos de `:129-132`, mais as três atribuições `this.client = null` das linhas 305, 332 e 355, que viram `this.clientCache = null`), porque o nome `client` passa ao `JsonSlot` da seção 10.2, e passa a usar a chave `clientId\nclientSecret\nrefreshToken`, para que a troca do `client_secret` pelo admin chegue aos alunos.

### 10.2 `GoogleAccount` (`apps/server/src/google/account.ts`)

- `GoogleAccountOptions` passa a ser `{ config: Pick<Config, 'googleBaseUrl' | 'googleSyncIntervalMs'>; host: GoogleHost; client: JsonSlot<GoogleClientSecret>; token: JsonSlot<GoogleTokenRecord>; slot: Semaphore; http?: GoogleHttp; syncRunner?: (signal: AbortSignal) => Promise<void> }`.
- O campo `store` sai. A classe ganha `readonly client: JsonSlot<GoogleClientSecret>` e `readonly token: JsonSlot<GoogleTokenRecord>`, atribuídos no construtor a partir de `opts.client` e `opts.token`. Os usos de `this.store.client` passam a `this.client`, e os de `this.store.token` a `this.token`.
- Saem:
  - `CALLBACK_TEXT`;
  - `callbackParamsFrom`;
  - `connecting`, `connectError` e `isConnecting`;
  - `connect()`, `deliverCallback`, `cancelConnect`, `closeListener` e `handleCallback`;
  - `saveClient` e `removeClient`;
  - os imports de `./loopback`.

  `exclusive` deixa de fechar listener e fica `this.lock(async () => { this.generation++; return fn(); })`.
- Entram:

```ts
export type ConnectResult = 'conectado' | 'cancelado' | 'bloqueado' | 'erro';
private pending: { state: string; verifier: string; redirectUri: string; generation: number; expiresAt: number } | null = null;
/** Novo fluxo (substitui o anterior). `null` sem cliente OAuth. */
startConnect(redirectUri: string): Promise<string | null>;
/** Retorno do Google; nunca lança. */
finishConnect(params: { code: string | null; state: string | null; error: string | null }): Promise<ConnectResult>;
```

- `startConnect`, dentro de `exclusive`:
  1. sem `this.client.load()`, devolve `null`;
  2. gera `createPkce()` e `randomState()`;
  3. guarda `pending` com `generation = this.generation` e `expiresAt = Date.now() + 600_000`;
  4. devolve `buildAuthUrl(this.endpoints, { clientId, redirectUri, scopes: requestedScopes(), challenge, state })`.
- `finishConnect`:
  1. `flow = this.pending`;
  2. sem `flow`, `state` diferente ou vencido: loga `google_connect_failed {reason:'state_mismatch'}` e devolve `'erro'`, sem zerar `this.pending` quando o `state` é diferente (um GET de outro site não cancela o fluxo em andamento); com `state` igual (vencido ou não), zera `this.pending`;
  3. `error === 'access_denied'` devolve `'cancelado'`; `error` em `BLOCKED_ERRORS` devolve `'bloqueado'`; outro `error` devolve `'erro'`; sem `code`, `'erro'`;
  4. sem `this.client.load()`, `'erro'`;
  5. `exchangeCode(...)` com `flow.redirectUri`; falha devolve `'erro'`;
  6. adoção sob `this.lock`, com a checagem de geração, igual à adoção atual dentro de `handleCallback` (`account.ts:271-279`). Não adotado ou exceção: revoga o token recebido e devolve `'erro'`;
  7. loga `google_connected`, chama `this.scheduler.trigger('session')` e devolve `'conectado'`.
  Cada falha loga `{event:'google_connect_failed', reason}` com um motivo curto (o campo é `reason`, porque `code` está em `LOG_REDACT`) (`state_mismatch`, `access_denied`, `blocked`, `callback_error`, `missing_code`, `token_exchange_failed` ou `adopt_failed`).
- `forgetCredentials()` apaga só o token (o laço das linhas 357-365 vira `this.token.clear()`, com o erro subindo; a linha 356, `this.connectError = null`, sai).
- `status()` perde `connecting`, `connectError`, `connectMode` e `keyring`. `GoogleStatus` (`api-types.ts:234-248`) perde os mesmos quatro campos.
- `apps/server/src/google/loopback.ts` e `loopback.test.ts` saem.

### 10.3 Rotas

`routes/google.ts`, rotas de aluno:

- Ficam `GET /api/google/status`, `DELETE /api/google/connection` e `POST /api/google/sync`.
- Saem `PUT` e `DELETE /api/google/client`, `POST /api/google/connect/callback` e `POST /api/google/connect/cancel`.
- `POST /api/google/connect`: `authUrl = await ctx.google.startConnect(redirectUriFor(c, ctx.config))`. Com `null`, responde `409 {error:'client_missing'}` (o código atual). Senão responde `{ authUrl }`.

`redirectUriFor(c, config)` fica em `apps/server/src/google/redirect.ts` (novo):

- se `config.publicOrigin !== null` e o `Host` da requisição é o host dele, devolve `${config.publicOrigin}/api/google/callback`;
- senão devolve `http://${Host}/api/google/callback`.

`GET /api/google/callback`, rota global:

1. `securityMiddleware` dispensa `X-Faculdoug` só para `GET /api/google/callback` (condição exata: `c.req.method === 'GET' && c.req.path === '/api/google/callback'`). A checagem de `Host` continua.
2. `auth = authenticateStudent(server, c)`. Sem aluno, ou com termos desatualizados, redireciona `302` para `/app/configuracoes?google=erro`.
3. `ctx = await students.get(auth.user.id)`, depois `result = await ctx.google.finishConnect({ code, state, error })` da query.
4. Redireciona `302` para `/app/configuracoes?google=<result>`.

### 10.4 Mock do Google

`packages/mock-unipampa/src/server.ts`, rota `/google/oauth/auth`:

- O teste de `loopback` vira `const okRedirect = /^https?:\/\/[^/]+\/api\/google\/callback$/.test(redirect)`.
- Os redirecionamentos passam de `${redirect}/?...` para `${redirect}?...`.

O resto não muda. Em `packages/mock-unipampa/src/google-mock.test.ts`, a constante `REDIRECT` (linha 9), compartilhada por todos os testes do arquivo que a usam (linhas 35, 57, 85, 88, 188, 190, 496 e 499), passa a valer `'http://127.0.0.1:4317/api/google/callback'`; no teste da linha 69, `:72` vira `expect(location.origin).toBe('http://127.0.0.1:4317')` e `:73` vira `expect(location.pathname).toBe('/api/google/callback')`; o caso de recusa passa a usar um `redirect_uri` sem `/api/google/callback`.

### 10.5 Contas Google existentes

A conta ligada ao cliente Desktop atual não é migrada. O roteiro da seção 13.6 manda desconectar o Google na versão S antes do deploy, o que revoga o token. Depois o operador conecta de novo pelo cliente Web.

## 11. Dados públicos

### 11.1 RU

`apps/server/src/ru-menu.ts`:

- `refreshRuMenu(server: ServerContext, signal)` mantém tudo até o parse (linhas 13-37). Depois:
  1. `server.ruWeek = week`;
  2. para cada `ctx` de `server.students.open()`: se `ctx` ainda está no mapa, chama `replaceRuWeek(ctx.db, week, agora)` num `try/catch` próprio, que loga `ru_menu_error {code:'db'}` e segue para o próximo;
  3. loga `ru_menu_ok {meals}` uma vez.
- `createRuMenuScheduler(server: ServerContext)` faz o mesmo de hoje, sobre `server.config` e `server.logger`.
- `closeLocked` tira o contexto do mapa antes de fechar a base, então a exclusão não precisa travar o `ruMenu`.
- `ru-menu.test.ts` acompanha: os testes passam a usar o helper da seção 16.1. Entra o teste `dois alunos abertos: uma busca no mock e a mesma semana nas duas bases`. Para ele, o mock ganha o contador `ruMenuRequests` em `state.counters` (`scenarios.ts:129-133`), incrementado na rota `GET /guri/run/publico/` (`server.ts:316`), e o teste confere que ele vale 1 depois de uma execução do `ruMenu`. O `describe` "limpeza (wipeData) e gatilho do agendador do RU" de `ru-menu.test.ts:235-283` sai inteiro (`wipeData` e `ctx.ruMenu` deixam de existir).

### 11.2 Biblioteca

`LibraryService` é um só, no `ServerContext`. As três rotas de `routes/library.ts` continuam rotas de aluno e usam `ctx.library`, que é a instância global. A exclusão de aluno não chama `library.forget()`.

## 12. Front

### 12.1 API (`apps/web/src/lib/api.ts`)

- `login(username, password, acceptTerms?: string)` envia `acceptTerms` só quando definido.
- Nova `acceptTerms(version: string)`: `POST /api/terms/accept`.
- Saem `getServerStatus`, `putGoogleClient`, `deleteGoogleClient`, `cancelGoogleConnect` e `pasteGoogleCallback`.
- Tratamento global: função exportada `onAuthFailure(status: number, code: string | null)`, chamada por `request()` antes de lançar o `ApiError`, pelo `xhr.onload` de `submitAssignment` e por `downloadMailAttachment`.
  - `401` com `not_authenticated` ou `403` com `terms_required`: `queryClient.invalidateQueries({ queryKey: queryKeys.session })` (`queries.ts:29`).
  - Para isso, o `queryClient` sai de `main.tsx:11-12` para `apps/web/src/lib/query-client.ts` (novo) e `main.tsx` passa a importá-lo.
- Novo `apps/web/src/lib/admin-api.ts`, com funções sobre o mesmo `request()`: `getAdminSession`, `adminLogin(username, password, code)`, `adminLogout`, `listStudents`, `deleteStudentAsAdmin(id)`, `getAdminServerStatus`, `listServerAlerts`, `getAdminGoogleClient`, `putAdminGoogleClient(json)` e `deleteAdminGoogleClient`.

### 12.2 Login e termos

- `LoginPanel`: com `409 terms_required`, abre o diálogo `[data-terms-dialog]` (`HtmlDialog`, com as classes `modal-backdrop` e `modal-panel glass-surface` de `docs/design-system.md`). O diálogo tem:
  - título `Termos de uso do faculdoug`;
  - o texto de `TERMS_TEXT` numa área rolável `[data-terms-text]`;
  - a caixa `Li e aceito os termos de uso` (`[data-terms-accept]`);
  - os botões `Cancelar` (`[data-terms-cancel]`) e `Aceitar e entrar` (`[data-terms-submit]`, desabilitado sem a caixa marcada).

  `Aceitar e entrar` reenvia o mesmo login com `acceptTerms: TERMS_VERSION` e segue o fluxo atual do painel. A senha fica só no estado do formulário.
- `login-error.ts` ganha `429 too_many_attempts` com o texto `Muitas tentativas. Espere 15 minutos e tente de novo.`
- Rodapé do painel de login: link `Termos de uso` (`[data-terms-link]`) para `/termos`.
- Rota `/termos` (`apps/web/src/routes/terms/TermsPage.tsx`, nova, fora do `RequireSession`) mostra o mesmo texto em `[data-terms-page]`.
  - Sessão com `termsAccepted === false`: mostra também a caixa, o botão `Aceitar e continuar` (`[data-terms-page-accept]`) e o botão `Recusar e apagar meus dados` (`[data-terms-decline]`).
    - Aceitar chama `acceptTerms`, invalida a sessão e navega para `/app`.
    - Recusar abre a mesma confirmação de `Sair e apagar dados` das Configurações e, confirmada, chama `logout()` (`DELETE /api/session`), limpa o cache e navega para `/login`.
  - Sem sessão ou com termos aceitos: só o texto e o link `Voltar` para `/`.
- `RequireSession`: sem sessão, vai para `/login` (como hoje). Com `termsAccepted === false`, vai para `/termos`.

### 12.3 Configurações

- `SettingsPage`: o texto do diálogo de apagar (seção 7.6 da change S) vira `Isso apaga sua conta no faculdoug e tudo o que ele guardou: os dados copiados do GURI e do Moodle, suas anotações, links e a conexão com o Google. Nada muda no GURI, no Moodle ou no Google.`
- `ServerSection` sai das Configurações (`SettingsPage.tsx:528`) e o arquivo vai para `apps/web/src/routes/admin/ServerSection.tsx`.
- `GoogleSection`:
  - Saem o campo de colar, o cancelar, o estado `connecting`, o polling de 2 s (`queries.ts:122-139` passa a 60 s fixo) e o aviso de `keyring`.
  - Estados `no-client` (texto `O administrador ainda não configurou o Google neste servidor.`), `ready` (botão `Conectar Google`, `[data-google-connect]`) e `connected` (como hoje).
  - O botão chama `connectGoogle()` e faz `window.location.assign(authUrl)`.
  - Ao montar, lê `?google=` uma vez, mostra o resultado em `[data-google-result]` e remove o parâmetro com `navigate(pathname, { replace: true })`. Textos:
    - `conectado`: `Conta Google conectada.`
    - `cancelado`: `Conexão cancelada.`
    - `bloqueado`: `A Unipampa bloqueou este app para a sua conta.`
    - `erro`: `Não consegui conectar. Tente de novo.`

### 12.4 Área do admin

- Rota `/admin` (`apps/web/src/routes/admin/AdminPage.tsx`, nova, fora de `/app` e sem o shell do aluno). Usa o fundo e o vidro do app.
- Sem sessão de admin: formulário `[data-admin-login]` com `Usuário` (`[data-admin-username]`), `Senha` (`[data-admin-password]`), `Código` (`[data-admin-code]`, `inputMode="numeric"`) e o botão `Entrar` (`[data-admin-submit]`). Erro `401` mostra `Usuário, senha ou código incorretos.`; `429` mostra `Muitas tentativas. Espere 15 minutos e tente de novo.`
- Com sessão: botão `Sair` (`[data-admin-logout]`) e três seções:
  - `Alunos`: tabela `[data-admin-students]`, uma linha `[data-admin-student]` por aluno, com matrícula, cadastro, último acesso (datas `dd/MM/yyyy`) e o botão `Excluir` (`[data-admin-delete]`). O botão abre uma confirmação que pede para digitar a matrícula (`[data-admin-delete-confirm-input]`), com o botão `Excluir conta` (`[data-admin-delete-confirm]`) habilitado só quando o texto é igual à matrícula.
  - `Servidor`: o `ServerSection` movido, lendo `getAdminServerStatus`, e a lista `[data-admin-alerts]` com título, texto e data de cada aviso.
  - `Google`: estado `[data-admin-google-state]` (`present` ou `missing`), área de texto `[data-admin-google-json]`, botão `Enviar` (`[data-admin-google-save]`) e botão `Remover` (`[data-admin-google-remove]`). Erro `400` mostra `JSON do cliente Web inválido.`

### 12.5 Banners

`ShellBanners` não muda.

## 13. Operação

### 13.1 Estado do servidor e avisos

- `checkServerAlerts(registry, status, now)` (`server-status.ts:149-158`) passa a gravar com `insertServerAlert`, uma linha por `NewNotification` de `serverAlertNotifications` (`dedupe_key`, `title`, `body`, `created_at`). O vigia chama essa função com `server.registry`.
- O backup sai de `readServerStatus` (linha 139), de `readBackup` e das constantes das linhas 32-35, do tipo `ServerStatus` em `api-types.ts`, de `ServerSection` (linha `backup`) e da regra de aviso `backup:<dia>` em `serverAlertNotifications`.
- `isServerStatusActive` (linhas 58-60) passa a ser `deployStateFile !== null || systemdUnit !== null`.

### 13.2 Backup

Saem:

- `apps/server/src/backup.ts` e `backup.test.ts`;
- `deploy/vps/faculdoug-backup.service` e `deploy/vps/faculdoug-backup.timer`, e as asserções sobre elas em `scripts/deploy.test.ts` (a variável `backup` e `timer` das linhas 21-22, as linhas de `backup` nos testes das linhas 25-33 e o bloco das linhas 66-79);
- `FACULDOUG_BACKUP_DIR` da unidade, do `global-setup.ts` do E2E e do guia.

O app não faz cópia de dados de aluno.

### 13.3 Instalação local para usuário final

Saem:

- `apps/server/src/service/`;
- `apps/server/scripts/service.ts`;
- os scripts `service:install`, `service:uninstall` e `service:status` de `apps/server/package.json` e do `package.json` da raiz (linhas 21-23, tirando também a vírgula do fim da linha 20 para o JSON continuar válido);
- as seções do guia sobre instalação local e chaveiro.

`pnpm dev` continua para desenvolvimento. `apps/server/src/dev.ts` passa a criar uma chave temporária quando `FACULDOUG_MASTER_KEY_FILE` não estiver definida: grava 64 hex aleatórios em `<os.tmpdir()>/faculdoug-dev-master.key` (modo `0600`, só se o arquivo ainda não existir) e define a variável antes de `loadConfig`.

### 13.4 Unidade systemd

`deploy/vps/faculdoug.service`:

- A linha `Environment=` vira `Environment=NODE_ENV=production FACULDOUG_PORT=4317 FACULDOUG_DATA_DIR=/var/lib/faculdoug FACULDOUG_MASTER_KEY_FILE=%d/master-key FACULDOUG_DEPLOY_STATE=/var/lib/faculdoug-deploy/state.json FACULDOUG_SYSTEMD_UNIT=faculdoug`.
- `LoadCredential=faculdoug-key:/etc/faculdoug/credentials.key` vira `LoadCredential=master-key:/etc/faculdoug/master.key`.
- Entra `TimeoutStopSec=30` logo depois de `LoadCredential=`.

`scripts/deploy.test.ts` acompanha: a asserção da linha `Environment=` e a de `LoadCredential=` passam aos valores acima, a asserção `toContain('FACULDOUG_BACKUP_DIR=...')` do teste das linhas 56-64 sai, e entra `TimeoutStopSec` igual a `30`. `deploy/vps/update.sh` não muda.

### 13.5 Migração da instalação atual (`apps/server/src/legacy.ts`)

`migrateLegacy(config: Config, masterKey: Buffer, logger: Logger): Promise<void>` roda em `startServer` antes de criar o `ServerContext`. Usa um registro aberto só para isso e fechado no fim:

1. Retomada: se existir `<dataDir>/legacy-migration.json` (`{"id": "...", "matricula": "..."}`), uma migração anterior foi interrompida. Executa os subpassos 2.3 a 2.7 com esses valores (todos são idempotentes) e segue para o passo 3.
2. Se existir `<dataDir>/faculdoug.db` e `listUsers(registry)` estiver vazio:
   1. abre a base com `openReadonlyDb`, lê `meta.username` e fecha;
   2. sem `meta.username` (instalação sem login): aplica `secureDelete` em `faculdoug.db`, `faculdoug.db-wal` e `faculdoug.db-shm`, loga `{event:'legacy_migrated', empty:true}` e segue para o passo 3. Com `meta.username`: gera o `id` e grava `legacy-migration.json` com escrita atômica (`.tmp` e `rename`);
   3. move para `<dataDir>/users/<id>/` cada um de `faculdoug.db`, `faculdoug.db-wal` e `faculdoug.db-shm` que ainda exista na origem, criando o diretório se preciso, com `renameSync`;
   4. `INSERT OR IGNORE` do usuário com essa matrícula, `terms_version = NULL` e `created_at = last_seen_at = agora`;
   5. abre a base movida com `openDatabase(<dataDir>/users/<id>)` (roda as migrações do aluno), apaga as linhas `kind='server_alert'` de `notifications` e as chaves `meta` `google_email`, `google_sub` e `google_auth_problem`;
   6. grava `auth_problem_moodle` e `auth_problem_guri` como `session_expired` e fecha a base com `closeQueued`;
   7. apaga `legacy-migration.json` e loga `{event:'legacy_migrated'}`.
3. Se existir `<dataDir>/credentials/`, aplica `secureDeleteTree` nele. É ali que a fase S guardava `unipampa-sessions.enc`, `google-client.enc` e `google-token.enc`, cifrados com a chave antiga.

O operador entra de novo, aceita os termos e encontra os dados de antes.

### 13.6 Roteiro de deploy (VPS)

Executado pelo auditor com o operador presente, nesta ordem:

1. Na versão S em produção, o operador clica `Desconectar` no Google, o que revoga o token antigo.
2. `sudo systemctl stop faculdoug-deploy.timer`.
3. Merge do PR na `dev` e da release na `main`, por ordem do operador.
4. `sudo systemctl stop faculdoug`. Cópia pontual de segurança, fora do app:
   - `sudo apt-get install -y sqlite3`, se ausente;
   - `sudo install -d -m 0700 /root/faculdoug-pre-m`;
   - `sudo sqlite3 /var/lib/faculdoug/faculdoug.db ".backup /root/faculdoug-pre-m/faculdoug.db"`;
   - `sudo cp -a /etc/systemd/system/faculdoug.service /root/faculdoug-pre-m/`;
   - `sudo -u faculdoug git -C /opt/faculdoug rev-parse HEAD | sudo tee /root/faculdoug-pre-m/sha`.

   Confere que `/root/faculdoug-pre-m/sha` tem 40 caracteres hexadecimais antes de seguir.
5. `sudo -u faculdoug git -C /opt/faculdoug pull --ff-only`, `sudo -u faculdoug pnpm -C /opt/faculdoug install --frozen-lockfile` e `sudo -u faculdoug pnpm -C /opt/faculdoug build`.
6. `sudo sh -c 'umask 077; openssl rand -hex 32 > /etc/faculdoug/master.key'`.
7. Unidades:
   - `sudo cp /opt/faculdoug/deploy/vps/faculdoug.service /etc/systemd/system/`;
   - `sudo systemctl disable --now faculdoug-backup.timer`;
   - `sudo rm /etc/systemd/system/faculdoug-backup.service /etc/systemd/system/faculdoug-backup.timer`;
   - `sudo systemctl daemon-reload`;
   - `sudo systemctl start faculdoug`.
8. Confere `journalctl -u faculdoug` com `legacy_migrated` e `GET /api/health` com 200.
9. Cria o admin com a CLI (seção 9.1) e envia o JSON do cliente Web pela área `/admin`.
10. O operador entra, aceita os termos, confere os dados e conecta o Google.
11. Com o passo 10 conferido:
    - `sudo shred -u /etc/faculdoug/credentials.key`;
    - `sudo rm -rf /var/lib/faculdoug-backup`;
    - `sudo shred -u /root/faculdoug-pre-m/faculdoug.db`;
    - `sudo rm -rf /root/faculdoug-pre-m`.
12. `sudo systemctl start faculdoug-deploy.timer`.

Rollback, se o passo 8, 9 ou 10 falhar (antes do passo 11):

1. `sudo systemctl stop faculdoug`.
2. `sudo -u faculdoug git -C /opt/faculdoug reset --hard $(sudo cat /root/faculdoug-pre-m/sha)`, `sudo -u faculdoug pnpm -C /opt/faculdoug install --frozen-lockfile` e `sudo -u faculdoug pnpm -C /opt/faculdoug build`.
3. `sudo cp -a /root/faculdoug-pre-m/faculdoug.service /etc/systemd/system/`.
4. `sudo install -o faculdoug-app -g faculdoug-app -m 0600 /root/faculdoug-pre-m/faculdoug.db /var/lib/faculdoug/faculdoug.db`.
5. `sudo rm -rf /var/lib/faculdoug/registry.db* /var/lib/faculdoug/users /var/lib/faculdoug/vault /var/lib/faculdoug/legacy-migration.json`.
6. `sudo systemctl daemon-reload` e `sudo systemctl start faculdoug`.

As unidades de backup não voltam. Se o passo 3 da migração já tiver apagado `credentials/`, a versão S sobe sem sessões e sem Google: o operador entra de novo e reenvia o JSON do cliente Desktop se quiser o Google. O timer de deploy fica parado até um revert da release na `main`.

### 13.7 Homologação

- Acesso dos 4 alunos convidados: compartilhamento do nó `faculdoug-vps` pelo Tailscale, com um convite por link para cada aluno. Se o aluno compartilhado não alcançar o HTTPS do `tailscale serve`, o plano B é convidar o aluno para a tailnet com uma regra de ACL que libera só `faculdoug-vps:443`.
- O Google só conecta contas `@unipampa.edu.br`, porque o cliente é Interno. Aluno sem conta institucional usa o resto do app sem Google.
- Critérios, ao longo de 7 dias corridos com os 5 alunos:
  1. os 5 entram, aceitam os termos e veem só os próprios dados (o auditor compara a matrícula e uma cadeira exibida com cada aluno);
  2. GURI e Moodle sincronizam para os 5, sem `session_expired` que não tenha causa explicada (iPhone fora do ar, logout, troca de senha);
  3. pelo menos 2 alunos conectam o Google e veem e-mail, Chat e Agenda;
  4. pelo menos 1 aluno lê o formulário de entrega de uma tarefa, sem enviar;
  5. para pelo menos 1 aluno, "Sair" e entrar de novo mantém os dados;
  6. o admin lista os 5 e exclui a conta de um aluno que aceitou ser excluído e entrar de novo;
  7. nenhum erro `internal` no log sem causa corrigida.
- O resultado é registrado no PR como comentário de homologação.

## 14. Mock da Unipampa

- `scenarios.ts` ganha `TEST_STUDENT_2 = { username: '0000000001', password: 'senha-teste-2', fullName: 'ALUNO TESTE DOIS', moodleUserId: 3 }`.
- Os dois logins (`server.ts:154-155` e `:328-329`) aceitam `TEST_STUDENT` ou `TEST_STUDENT_2`, cada um com a própria senha.
- Os dados servidos continuam os mesmos para os dois alunos. O isolamento é provado pelos dados próprios de cada conta (anotações, links, regras de e-mail, `meta`) e por uma conta que ainda não sincronizou (seção 16.2).
- O OAuth do Google segue a seção 10.4.

## 15. smoke:live e smoke:google

- `apps/server/scripts/smoke-live.ts`:
  - `USAGE_MESSAGE` vira `'Uso: pnpm smoke:live -- --user <matrícula> [--key-stdin] [--submission-form <cmid>]'`.
  - `SmokeArgs` vira `{ mode: 'phase'; user: string; keyStdin: boolean } | { mode: 'submission-form'; user: string; keyStdin: boolean; cmid: number } | { mode: 'usage' }`.
  - `parseSmokeArgs(argv)` lê as opções em qualquer ordem: `--user <v>` (obrigatória, `v` casa com `/^\d{6,12}$/`), `--key-stdin` (sem valor) e `--submission-form <n>` (opcional, `n` casa com `/^[1-9]\d{0,9}$/`). Opção repetida, desconhecida, sem valor ou ausência de `--user` devolve `{ mode: 'usage' }`; o bloco principal continua imprimindo `USAGE_MESSAGE` e saindo com 3.
  - Casos de teste novos em `smoke-output.test.ts`: `[]` dá `usage`; `['--user','0000000000']` dá `phase`; `['--key-stdin','--user','0000000000','--submission-form','5011']` dá `submission-form` com `keyStdin: true`; `['--user','abc']` dá `usage`; `['--user','0000000000','--user','0000000001']` dá `usage`. Os testes atuais de `parseSmokeArgs` passam a incluir `--user`.
  - O bloco principal (`smoke-live.ts:352-376`) troca as linhas de `config`, `store` e `sessions` por:
  1. `config = loadConfig()` e `masterKey = await readMasterKeyForCli(args.keyStdin ? ['--key-stdin'] : [], process.env)`;
  2. `registry = await openRegistry(config.dataDir)` e `user = findUserByMatricula(registry, args.user)`. Sem usuário, imprime `NO_SESSION_MESSAGE` e sai com 2;
  3. `store = new SessionStore(createVault({ dir: join(config.dataDir, 'users', user.id, 'vault'), key: deriveKey(masterKey, \`user:${user.id}\`) })(SESSIONS_ENTRY))` e `sessions = store.load()`;
  4. fecha o registro.

  O resto do smoke não muda. O cabeçalho cita `--user` e `--key-stdin`. Comando na VPS:

  `sudo cat /etc/faculdoug/master.key | sudo -u faculdoug-app sh -c 'cd /opt/faculdoug/apps/server && FACULDOUG_DATA_DIR=/var/lib/faculdoug exec node --import tsx scripts/smoke-live.ts --key-stdin --user <matrícula>'`
- `scripts/smoke-google.ts`:
  - `SmokeGoogleOptions.store` vira `{ client: JsonSlot<GoogleClientSecret>; token: JsonSlot<GoogleTokenRecord> }` (mesmos métodos `load()` usados hoje).
  - Novo `parseSmokeGoogleArgs(argv): { user: string; keyStdin: boolean } | null`, com as mesmas regras de `--user` e `--key-stdin` do smoke:live e sem `--submission-form`. `null` imprime `Uso: pnpm smoke:google -- --user <matrícula> [--key-stdin]` e sai com 3.
  - O bloco principal (`smoke-google.ts:191-201`) lê a chave como o smoke:live, acha o usuário no registro (sem usuário imprime `NO_GOOGLE_MESSAGE` e sai com 2) e passa `store: { client: clientSlot(createVault({ dir: join(config.dataDir, 'vault'), key: deriveKey(masterKey, 'global') })('google-client')), token: tokenSlot(createVault({ dir: join(config.dataDir, 'users', user.id, 'vault'), key: deriveKey(masterKey, \`user:${user.id}\`) })('google-token')) }` e `appDbPath: join(config.dataDir, 'users', user.id, 'faculdoug.db')`.
  - `scripts/smoke-google.test.ts`: os `store` passam a ser `JsonSlot` sobre um `KeyringEntry` em memória definido no próprio teste (`{ getPassword, setPassword, deletePassword }` sobre uma variável); `new GoogleCredentialStore('memory')` (linha 155) vira dois slots vazios. Entram os casos de `parseSmokeGoogleArgs`.

## 16. Testes de servidor

### 16.1 Helper (`apps/server/src/test-support/context.ts`, novo)

```ts
export interface TestServerOptions extends Omit<ServerContextOptions, 'masterKey' | 'startSchedulers' | 'logger'> {
  logger?: Logger;
  masterKey?: Buffer; // padrão: randomBytes(32)
}
export interface TestApp {
  server: ServerContext;
  /** Contexto do aluno principal, aberto e com termos aceitos. */
  ctx: AppContext;
  /** `app.request` do app raiz com um pote de um cookie: envia o cookie atual e guarda o `Set-Cookie` de cada resposta. */
  app: { request(input: string, init?: RequestInit): Promise<Response> };
  cookie(): string | null;
  setCookie(value: string | null): void;
  /** Cria outro aluno com termos aceitos e devolve o contexto e um cookie válido, sem contatar a Unipampa. */
  addStudent(matricula: string): Promise<{ ctx: AppContext; cookie: string }>;
  masterKey: Buffer;
  close(): Promise<void>;
}
export async function createTestApp(opts: TestServerOptions & { matricula?: string }): Promise<TestApp>;
```

- `createTestApp` faz:
  1. cria o `ServerContext` com `startSchedulers: false` e o logger mudo `createLogger({ write: () => undefined })` quando não vem um;
  2. reaproveita o usuário com a matrícula (padrão `0000000000`) se ele já existir no registro (reinício sobre o mesmo `dataDir`); senão chama `insertUser`;
  3. chama `acceptTerms(TERMS_VERSION)`, abre o contexto e cria uma sessão do app, guardando o cookie no pote.
- O pote acrescenta `cookie: faculdoug_session=<valor>` aos cabeçalhos quando há valor. Depois de cada resposta, ele lê `set-cookie`: valor com `Max-Age=0` zera o pote, e outro valor o substitui. O `ctx` devolvido é sempre `server.students.get(<id do aluno principal>)` lido na criação. Um login pela rota reaproveita o mesmo contexto, porque a conta já existe.
- `close()` chama `closeServerContext`.

### 16.2 Migração dos testes existentes

Regra mecânica para os 17 arquivos que chamam `createContext(` (lista do `grep -rln "createContext(" apps/server/src apps/server/scripts`):

- `ctx = await createContext({ config, logger, createMoodleClient, createGuriClient, ... })` vira `t = await createTestApp({ config, createMoodleClient, createGuriClient, ... }); ctx = t.ctx;`, mantendo as demais opções que existem em `TestServerOptions`.
  - As opções `entryFactory` e `googleEntryFactory` e as funções falsas de chaveiro (`fakeGoogleEntries`, `sharedEntry`) saem: os testes passam a usar o cofre real em `dataDir`.
  - A propriedade `credentials` sai dos objetos `config`.
- `app = createApp(ctx)` vira `app = t.app`.
- `ctx.db.close()` no `afterEach` vira `await t.close()`.
- Reinício (o mesmo `entry` em dois `build`) vira `await t.close(); t = await createTestApp({ config, masterKey: t.masterKey, ... })` com o mesmo `dataDir`.
- `ctx.ruMenu` vira `t.server.ruMenu`. `ctx.serverStatusDeps` e `ctx.serverWatch` viram `t.server.serverStatusDeps` e `t.server.serverWatch`.
- `ctx.google.store.token.<método>` vira `ctx.google.token.<método>`, e `ctx.google.store.client.<método>` vira `t.server.googleClient.<método>` (usos em `google/scheduler.test.ts:58`, `routes/google-routes.test.ts:310,315,350,431`).
- As chamadas `ctx.google.cancelConnect()` dos `afterEach` (`chat-routes.test.ts:72`, `mail-routes.test.ts:69`, `mail-send.test.ts:58`, `google-routes.test.ts:123`) saem; o `t.close()` as substitui.

Destino por arquivo:

| Arquivo | Destino |
|---|---|
| `app.test.ts` | Ficam os blocos de segurança (`publicOrigin`, Host, Origin, `X-Faculdoug`) sobre `t.app`. O bloco de sessão (linhas 248-433) é reescrito com os cenários da seção 16.3. O bloco "chaveiro" (linhas 435-580) sai inteiro. Os testes de `startServer` (linhas 639, 649, 652 e 669, incluindo a segunda chamada de `:652`, que continua devolvendo 0 porque a checagem de instância rodando vem antes da chave) passam `masterKey: randomBytes(32)` e usam `result.server` no lugar de `result.ctx`. Entra `startServer sem FACULDOUG_MASTER_KEY_FILE lança FACULDOUG_MASTER_KEY_FILE ausente`. |
| `sync.test.ts` | Regra mecânica. Os testes de "Sair durante uma sincronização" que usavam `DELETE /api/session` passam a esperar que a conta seja apagada e que o contexto antigo esteja fechado (`t.server.students.open().length === 0`), sem `manual()` depois. |
| `file-vault.test.ts` | Seção 4.3. |
| `no-password.test.ts` | Regra mecânica, mais um segundo aluno com `addStudent` que faz login pela rota com `TEST_STUDENT_2` antes da busca nos bytes. A busca procura as duas senhas. |
| `ru-menu.test.ts` | Seção 11.1. |
| `server-status.test.ts` | Em `:370-377`, o vigia passa a ser ativado por `deployStateFile` no lugar de `backupDir: '/backup'`; o resto fica. |
| `routes/server-routes.test.ts` | Sai na task 1.15 (a rota deixou de existir). Os casos de estado do servidor voltam na task 2.1 em `routes/admin-routes.test.ts`, com `GET /api/admin/server/status` e cookie de admin. |
| `routes/google-routes.test.ts` | Saem os testes de `PUT/DELETE /api/google/client`, colar e cancelar. Entram os da seção 16.3 do Google. |
| demais (`google/scheduler.test.ts`, `moodle-proxy.test.ts`, `routes/academic-routes.test.ts`, `assignments.test.ts`, `chat-routes.test.ts`, `library-routes.test.ts`, `mail-routes.test.ts`, `mail-rules.test.ts`, `mail-send.test.ts`, `queries.test.ts`) | Só a regra mecânica. Onde um teste salvava o cliente Google com `ctx.google.saveClient(...)`, passa a usar `t.server.googleClient.save(...)`. |

`google/loopback.test.ts` e `backup.test.ts` saem. `server-status.test.ts` perde os casos de backup.

### 16.3 Testes novos

- `apps/server/src/session-routes.test.ts`:
  - login de matrícula nova sem `acceptTerms` responde 409 `terms_required` com `moodleLoginPosts` e `guriLoginPosts` inalterados e sem linha em `users`;
  - com `acceptTerms: '1'`, responde 200 com `Set-Cookie` `faculdoug_session` `HttpOnly`, `SameSite=Lax` e `Max-Age=2592000`, sem `Secure` no host local;
  - `Secure` aparece com `Host` igual ao de `publicOrigin`;
  - os quatro desfechos por fonte da fase S continuam (ok/ok, `guri-down`, `moodle-down`, `invalid-credentials` responde 401);
  - a 6ª tentativa com senha errada responde 429 sem contatar o mock;
  - 10 logins simultâneos com senha errada para a mesma matrícula contatam o mock no máximo 5 vezes;
  - a chave de IP é o último valor de `X-Forwarded-For` quando a conexão é local (21 falhas com matrículas diferentes e o mesmo `X-Forwarded-For` dão 429 na 21ª; com outro valor, passa);
  - login aceito limpa as reservas da matrícula;
  - `POST /api/session/logout` responde 204, chama os dois logouts do mock, expira o cookie, e o cookie antigo responde 401 em `GET /api/courses`, enquanto um novo login da mesma matrícula vê os mesmos dados;
  - `DELETE /api/session` apaga `users/<id>/` e a linha em `users`;
  - re-login com cookie válido apaga a sessão antiga do app;
  - login sem cookie de uma conta com `last_seen_at` antigo (`UPDATE users SET last_seen_at = 0`) grava `last_seen_at` de agora;
  - login de conta com termos desatualizados e `acceptTerms: '1'` grava `terms_version = '1'`, e o `GET /api/courses` seguinte não responde 403.
- `apps/server/src/dispatch.test.ts`:
  - 401 sem cookie;
  - 403 `terms_required` com termos desatualizados (`UPDATE users SET terms_version = '0'`), enquanto `POST /api/session/logout` e `DELETE /api/session` continuam funcionando;
  - a renovação reenvia o cookie quando `last_used_at` tem mais de 1 h (relógio adiantado com `vi.setSystemTime`);
  - conta apagada entre o cookie e a abertura responde 401 sem recriar `users/<id>/`;
  - rota de aluno que lança devolve `500 {error:'internal'}` em JSON.
- `apps/server/src/isolation.test.ts`:
  1. o aluno A (`0000000000`) entra pela rota e sincroniza; o aluno B (`0000000001`) é criado com `addStudent`, sem sincronizar. `GET /api/courses` de A tem cursos e o de B é `[]`;
  2. depois B entra pela rota com `TEST_STUDENT_2` e sincroniza. Para cada rota de leitura (`/api/dashboard`, `/api/courses`, `/api/calendar?from=...&to=...` com o intervalo usado em `queries.test.ts`, `/api/notifications`, `/api/hours`, `/api/academic`, `/api/links`, `/api/notes`, `/api/mail/rules`), uma anotação, um link e uma regra de e-mail criados por A não aparecem em nenhuma resposta de B;
  3. `PATCH` e `DELETE /api/notes/<id de A>` com o cookie de B respondem 404;
  4. `GET /api/session` responde `username` `0000000000` para A e `0000000001` para B;
  5. o cookie de admin responde 401 em `GET /api/courses`, e o cookie de A responde 401 em `GET /api/admin/students`;
  6. `GET /api/admin/students` traz exatamente as chaves `id`, `matricula`, `createdAt` e `lastSeenAt`;
  7. o admin exclui B, e as respostas de A não mudam, enquanto `users/<idB>/` deixa de existir.
- `apps/server/src/admin/accounts.test.ts` e `routes/admin-routes.test.ts`:
  - `createAdmin` grava `scrypt$32768$8$1$...` e um `totp_sealed` que não contém o segredo;
  - login com código válido responde 204 e cookie `faculdoug_admin` com `Max-Age=28800`;
  - o mesmo código usado de novo responde 401;
  - senha errada responde 401;
  - a 6ª falha responde 429;
  - a sessão vence em 8 h;
  - estado do servidor sem `backup`;
  - `PUT /api/admin/google/client` com `installed` responde 400;
  - `PUT` com `web` e o `redirect_uris` certo responde 204;
  - `DELETE /api/admin/students/<id>` apaga o aluno.
  - `DELETE /api/admin/google/client` com um aluno conectado mantém `google-token.enc` do aluno e deixa `ctx.google.canSync === false`.
- Google, em `routes/google-routes.test.ts`, contra o mock:
  - `connect` sem cliente responde 409 `client_missing`;
  - o fluxo completo (`connect`, `GET` no `authUrl` sem seguir o redirecionamento, `GET /api/google/callback?code&state` com o cookie do aluno) redireciona para `/app/configuracoes?google=conectado` e deixa `status.connected === true`;
  - o mesmo callback com o cookie de outro aluno redireciona com `?google=erro` e não grava token em nenhum dos dois;
  - `error=access_denied` redireciona com `?google=cancelado`;
  - callback sem cookie redireciona com `?google=erro`;
  - callback sem `X-Faculdoug` não responde 403.
- `apps/server/src/registry/daily.test.ts`, com relógio injetado:
  - conta com `last_seen_at` de 181 dias é apagada com `student_deleted` e `reason:'inactive'`;
  - conta de 179 dias que faz login sobrevive ao trabalho do dia seguinte;
  - com um aluno com linha em `users` e o seu diretório, um diretório órfão em `users/` é apagado e o do aluno fica;
  - com a tabela `users` vazia e um subdiretório em `users/`, nada é apagado e o log tem `{event:'daily_job_error', step:'orphans', reason:'registry_empty'}`;
  - sessões vencidas, tentativas antigas e avisos antigos são apagados.
- `apps/server/src/legacy.test.ts`:
  - `faculdoug.db` com `meta.username` e `credentials/` vira `users/<id>/` com usuário sem termos, as duas pausas `session_expired`, `credentials/` apagado e log `legacy_migrated`;
  - retomada com `legacy-migration.json` e só o `.db` movido (o `-wal` ainda na origem);
  - base sem `meta.username` apagada com `empty:true`;
  - registro com usuários não migra nada.
- `apps/server/src/shutdown.test.ts`: inicia `src/main.ts` num processo filho (com `FACULDOUG_MASTER_KEY_FILE` temporário, `FACULDOUG_DATA_DIR` temporário, porta obtida com `net.createServer().listen(0)` e fechada antes de iniciar o filho, e `FACULDOUG_WEB_DIST` apontando para `apps/web/e2e/fixtures/blank`), espera `GET /api/health` 200, envia `SIGTERM` e espera saída com código 0 em até 30 s. No Windows, o teste é pulado com `it.skipIf(process.platform === 'win32')`, porque o Windows não entrega `SIGTERM` a processos Node.

## 17. E2E

### 17.1 Infraestrutura

- `apps/web/e2e/support/global-setup.ts`:
  - grava uma chave aleatória em `<serverDir>/master.key` e passa `FACULDOUG_MASTER_KEY_FILE`;
  - remove `FACULDOUG_CREDENTIALS` e `FACULDOUG_BACKUP_DIR` do ambiente do servidor;
  - antes de iniciar o servidor, cria o admin de teste importando `openRegistry` de `../../../server/src/registry/db` e `createAdmin` de `../../../server/src/admin/accounts` (o mesmo padrão de importação do código do servidor que `scripts/smoke-google.ts:25-27` já usa), com os dados de `apps/web/e2e/support/admin.ts`, e fecha o registro.
  - depois que o servidor responde `GET /api/health`, faz **um** login de admin (`POST /api/admin/session` com `E2E_ADMIN` e `totpCode(E2E_ADMIN.totpSecret, Date.now())`, importado de `../../../server/src/admin/totp`), grava o valor do cookie `faculdoug_admin` no arquivo `join(tmpdir(), 'faculdoug-e2e-admin-cookie')` e o `dataDir` no arquivo `join(tmpdir(), 'faculdoug-e2e-data-dir')`, e apaga os dois no teardown.
- `apps/web/e2e/support/registry.ts` (novo) exporta `setTermsVersion(matricula: string, version: string): Promise<void>`: lê o `dataDir` do arquivo acima (ausente lança `dataDir do E2E ausente`), abre `join(dataDir, 'registry.db')` com `openNodeDb` de `../../../server/src/db-node`, roda `UPDATE users SET terms_version = ? WHERE matricula = ?` e fecha a base. O servidor relê o usuário a cada requisição (seção 7.3), então a mudança vale na hora. A sessão do admin vale 8 h, mais que o E2E completo.
- `apps/web/e2e/support/admin.ts` (novo) exporta `E2E_ADMIN = { username: 'e2e-admin', password: 'e2e-admin-senha', totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }` (fictício), `adminCookie(): string` (lê o arquivo acima; arquivo ausente lança `cookie de admin ausente`) e `adminFetch(path, init = {})`, igual a `apiFetch`, mas com `cookie: faculdoug_admin=<adminCookie()>`. O `admin.spec.ts` que testa a tela de login usa um código gerado na hora com `totpCode` e espera o próximo passo de 30 s antes de enviar (`await new Promise(r => setTimeout(r, 30_000 - (Date.now() % 30_000) + 200))`), porque o passo atual pode já ter sido usado pelo global-setup.
- `fixture.ts`:
  - Variável de módulo `studentCookie: string | null`.
  - Nova constante exportada `TEST_STUDENT_2 = { username: '0000000001', password: 'senha-teste-2' } as const`, ao lado de `TEST_USER`.
  - `loginViaApi(user = TEST_USER)` envia `acceptTerms: '1'`, guarda o valor de `faculdoug_session` do `Set-Cookie` em `studentCookie` e chama `ab(['cookies', 'set', 'faculdoug_session', valor, '--url', APP_URL, '--httpOnly'])`.
  - Nova `apiFetch(path, init = {})`: `fetch(\`${APP_URL}${path}\`, ...)` com `HEADERS`, `cookie: faculdoug_session=<studentCookie>` quando houver, e os cabeçalhos de `init`.
  - Todas as funções da fixture que chamam a API do app passam a usar `apiFetch`.
  - `logoutViaApi()` continua sendo `DELETE /api/session` (agora por `apiFetch`), que apaga a conta; com resposta 204, zera `studentCookie` e roda `ab(['cookies', 'clear'])`.
  - Nova `signOutViaApi()`: `POST /api/session/logout` por `apiFetch`, que mantém a conta e os termos; com resposta 204, zera `studentCookie` e roda `ab(['cookies', 'clear'])`.
  - Regra para os specs: onde o spec usa `logoutViaApi()` para depois entrar pela tela com `TEST_USER` esperando ir direto a `/app` (sem diálogo de termos), troca por `signOutViaApi()`. Isso vale para `login.spec.ts` (`openModalLoggedOut`, linhas 8-14, e as chamadas de `:107`, `:137`, `:150`, `:167` e `:183`), `landing.spec.ts:11,90`, `shell.spec.ts:49`, `journey.spec.ts:49,221`, `home.spec.ts:28` e `academic.spec.ts:230`. Onde o spec quer começar de conta apagada, continua `logoutViaApi()`.
  - Nova `captureBrowserCookie(): Promise<void>`: `ab(['cookies', 'get'])` devolve `{ cookies: [{ name, value, ... }] }` (formato verificado no agent-browser 0.14.0); guarda em `studentCookie` o `value` do item `faculdoug_session`, ou lança `cookie do navegador ausente`. Todo spec que entra pela tela e depois usa a fixture (`waitSyncIdle`, `syncNow`, `getSyncStatus`, `apiFetch`) chama `captureBrowserCookie()` logo depois de o login da tela terminar.
  - `ab(['cookies', 'clear'])` limpa os cookies da sessão de navegador (verificado no agent-browser 0.14.0: devolve `{ cleared: true }`).
  - `beforeEach`: `resetMock`; `DELETE /api/session` com o cookie atual, aceitando 204 ou 401; `adminFetch('/api/admin/students')` e, para cada item, `adminFetch('/api/admin/students/<id>', { method: 'DELETE' })`, que precisa responder 204 (todo teste começa sem nenhuma conta, inclusive a de `TEST_STUDENT_2` e a deixada por outro arquivo); `adminFetch('/api/admin/google/client', { method: 'DELETE' })`, que precisa responder 204 (todo teste começa sem cliente Google); `ab(['cookies', 'clear'])`; `loginViaApi()`; `waitSyncIdle()`.
- Os 24 `fetch(\`${APP_URL}...\`)` dos specs (`calendar`, `date-picker`, `google-account`, `journey`, `notes`, `server-status`, `settings`, `smoke` e `submission`) viram `apiFetch('...')`, com o mesmo `init`. As 7 chamadas com host literal também: `attendance.spec.ts:10`, `home.spec.ts:9` e `:91` (a constante `API` de `home.spec.ts:6` sai) e `mail.spec.ts:207`, `:238` e `:261`.
- `MOCK_CLIENT_JSON` vira `{ web: { client_id: 'mock-client.apps.googleusercontent.com', client_secret: 'mock-secret', redirect_uris: ['https://faculdoug.exemplo.ts.net/api/google/callback', 'http://127.0.0.1:4317/api/google/callback'] } }`.
- `connectGoogle()`:
  1. `adminFetch('/api/admin/google/client', { method: 'PUT', body: JSON.stringify({ json: MOCK_CLIENT_JSON }), headers: { 'content-type': 'application/json' } })`, que precisa responder 204;
  2. `apiFetch('/api/google/connect', { method: 'POST' })`;
  3. `ab(['open', authUrl])`;
  4. espera a URL do navegador conter `/app/configuracoes?google=` ou o `[data-google-result]`, depois `pollUntil` com `connected && lastRun !== null`, depois `googleSyncNow()`.

  O campo `connecting` sai de `GoogleStatusBody`.

### 17.2 Specs

- Novos:
  - `terms.spec.ts` (sempre com `TEST_USER`): o caso do diálogo chama `logoutViaApi()` antes de entrar pela tela, para a matrícula ser nova; o caso de termos desatualizados usa a conta do `beforeEach` e chama `setTermsVersion(TEST_USER.username, '0')` antes de `open('/app')`. Login de matrícula nova pela tela abre o diálogo; `Aceitar e entrar` fica desabilitado até marcar a caixa; depois de aceitar, entra em `/app`; `/termos` sem sessão mostra o texto; termos desatualizados levam a `/termos` e `Recusar e apagar meus dados` apaga a conta e leva a `/login`.
  - `admin.spec.ts`: login com código; tabela com o aluno de teste; estado do servidor (o conteúdo do antigo `server-status.spec.ts`, sem backup); envio do JSON do cliente; exclusão com a matrícula digitada; `Sair`.
  - `multi-user.spec.ts`: o aluno A cria a anotação `Nota do aluno A`. Depois `ab(['cookies', 'clear'])` (o navegador do spec fica sem cookie), entra como `TEST_STUDENT_2` pela tela, aceitando os termos, e confere que `Nota do aluno A` não aparece e que as Configurações mostram `0000000001` em `[data-username]`.
- Mudam:
  - `login.spec.ts`: `openModalLoggedOut` usa `signOutViaApi()`, e os logins pela tela com `TEST_USER` continuam como hoje. Caso 429 novo: com a matrícula `0000000002` (nunca usada como `TEST_USER` nem `TEST_STUDENT_2`, sem conta no mock), envia por `apiFetch('/api/session', { method: 'POST', ... })` 5 logins com `acceptTerms: '1'` e senha `errada` (cada um responde 401); depois abre o modal pela tela, preenche `0000000002` e `errada`, marca os termos no diálogo quando ele aparecer e envia; `[data-login-error]` mostra `Muitas tentativas. Espere 15 minutos e tente de novo.`. As tentativas de `0000000002` não afetam `TEST_USER` (a chave de IP é `127.0.0.1` e fica com 5 linhas, abaixo de 20).
  - `settings.spec.ts`: sem `ServerSection`; o texto do diálogo de apagar segue a seção 12.3.
  - `google-account.spec.ts`: os testes que hoje fazem `PUT /api/google/client` direto ou chamam `connectGoogle()` passam a usar `adminFetch` ou o `connectGoogle()` novo; os que esperam `no-client` no começo dependem do reset do `beforeEach` e não enviam cliente. Entram o fluxo de um clique pela tela (clicar `[data-google-connect]`, voltar com `[data-google-result]` igual a `Conta Google conectada.`) e o texto de `no-client` da seção 12.3. Saem os testes de colar, cancelar, `connecting` e `keyring`.
  - Specs que fazem `logoutViaApi()` e depois `loginViaApi()` (`academic.spec.ts:230-231`, `home.spec.ts:28-30`, `journey.spec.ts:179-180` e `settings.spec.ts:23`) não mudam além da fixture, porque `loginViaApi` grava o cookie novo nos dois lados.
  - `journey.spec.ts`, `shell.spec.ts` e `landing.spec.ts`: o que depender de entrar sem cookie passa a usar `loginViaApi`.
- `server-status.spec.ts` sai (o conteúdo vai para `admin.spec.ts`).

## 18. Documentação, logs e segurança

### 18.1 Documentação

- `docs/arquitetura.md`:
  - variáveis: saem `FACULDOUG_CREDENTIALS`, `FACULDOUG_CREDENTIALS_KEY_FILE` e `FACULDOUG_BACKUP_DIR`; entra `FACULDOUG_MASTER_KEY_FILE`;
  - `credentials.ts` (linha 272) e `test-support/keyring-guard.ts` (linhas 63 e 346) passam a descrever o cofre por aluno;
  - nova seção "Multiusuário" com o diagrama da seção 7, o layout da seção 6.3, o registro, o admin e o Google Web.
- `docs/guia-de-configuracao.md`:
  - `O que fica guardado` (linha 119) descreve o cofre por aluno e a chave mestra;
  - saem `Atualizar e backups` (só a parte de backup), `Levar os dados do computador para a VPS` e as partes de chaveiro e instalação local;
  - entram as seções `Administrador` (comando da seção 9.1), `Chave mestra` (passo 6 da seção 13.6) e `Homologação` (seção 13.7).
  - Frases que o guia passa a ter, literais, e as asserções de `scripts/guia.test.ts` que mudam para elas:
    - `guia.test.ts:41`: `'Cada aluno entra com a própria matrícula, e o app guarda só as sessões, nunca a senha.'`, no lugar do parágrafo "O app não tem login próprio" da seção da VPS;
    - `guia.test.ts:42`: `'A rede Tailscale continua sendo a fronteira de rede, e cada aluno só vê os próprios dados.'`;
    - `guia.test.ts:46`: `'Na VPS, quem está na rede Tailscale chega à tela de login, mas só vê dados depois de entrar com a própria matrícula.'`, em `O que fica guardado`;
    - `guia.test.ts:47`: `` 'Os cofres de cada aluno são cifrados com uma chave derivada da chave mestra (`FACULDOUG_MASTER_KEY_FILE`).' ``;
    - `guia.test.ts:108`: `` 'A área do admin (`/admin`) mostra o estado do servidor' ``;
    - `guia.test.ts:109-111`: `'O sino da área do admin avisa quando uma atualização falha, o disco passa de 90% ou o app reinicia sozinho.'`;
    - `guia.test.ts:112`: `` '`FACULDOUG_DEPLOY_STATE` e `FACULDOUG_SYSTEMD_UNIT`' ``.
  - Novo `describe('Guia: multiusuário')` em `guia.test.ts`: o guia tem as linhas `## Administrador`, `## Chave mestra` e `## Homologação`; a seção `Administrador` contém `pnpm --filter @faculdoug/server admin create <usuário>`; a seção `Chave mestra` contém `openssl rand -hex 32 > /etc/faculdoug/master.key` e a frase `'Sem a chave mestra, os dados dos alunos não podem ser lidos. Guarde uma cópia fora da VPS.'`; a seção `Homologação` contém `'O Google só conecta contas @unipampa.edu.br.'`.
- `README.md`: instalação só como servidor; `pnpm dev` para desenvolvimento.
- `openspec/project.md`: a regra de senha passa a "não guardar senha; sessões e tokens só no cofre por aluno".
- `.claude/PROJECT-PROFILE.md`: a linha de produção passa a citar `pnpm smoke:live -- --user <matrícula>` com a chave pela entrada padrão.

### 18.2 Logs

- Eventos novos ou renomeados:
  - `login_accepted {moodle, guri}` (substitui `session_created`);
  - `login_rejected {reason}`;
  - `login_rate_limited`;
  - `session_ended`;
  - `student_deleted {reason}`;
  - `legacy_migrated {empty?}`;
  - `admin_login {ok}`;
  - `terms_accepted`;
  - `daily_job_error {step}`;
  - `student_delete_step_failed {step}`.
- Nenhum log contém matrícula, `userId`, senha, cookie, token, e-mail ou nome.
- `LOG_REDACT` (`security.ts:42-56`) ganha `res.headers["set-cookie"]` e `*.token`. `code` continua na lista, por isso nenhum evento novo usa um campo chamado `code`.

### 18.3 Segurança e isolamento

- Senha: só no corpo da requisição de login, numa variável local. O teste "sem senha em disco" com dois alunos garante isso.
- Sessões da Unipampa e tokens Google: cifrados por aluno com chave derivada da chave mestra. A chave mestra fica fora de `dataDir`, em `/etc/faculdoug/master.key`, entregue pelo systemd. Quem tem root na VM e a chave pode decifrar sessões, que expiram em 4 h sem uso e não revelam a senha. Os termos dizem isso.
- Isolamento: o app de aluno só enxerga o próprio contexto; o registro não é alcançável por rota de aluno; o teste de isolamento roda no CI.
- CSRF: `X-Faculdoug: 1` e `Origin` em toda mutação. O callback do Google é `GET`, só adota um token para o aluno do cookie e exige o `state` do fluxo daquele aluno.
- Admin: senha com scrypt, TOTP com anti-reuso, limite de tentativas, sessão de 8 h e nenhum acesso a dados de aluno.

## 19. Termos de uso (texto normativo, versão 1)

**Termos de uso do faculdoug**

O faculdoug é um projeto de aluno, não é um sistema oficial da Unipampa. Ele junta num lugar só os seus dados do GURI, do Moodle e, se você quiser, do seu Google institucional.

**Sua senha.** O faculdoug não guarda a sua senha. Ela é usada só no momento em que você entra, para abrir uma sessão no Moodle e no GURI, e é descartada logo depois. O que fica guardado são essas sessões, cifradas. Elas expiram sozinhas depois de algumas horas sem uso, e então o faculdoug pede que você entre de novo.

**O que fica guardado.** Uma cópia dos seus dados acadêmicos (cadeiras, tarefas, prazos, frequência, histórico, horas complementares), as suas anotações e links, e, se você conectar o Google, uma cópia dos seus e-mails, conversas do Chat e eventos da Agenda. Esses dados ficam num arquivo só seu, separado dos outros alunos, num servidor mantido por um aluno. Outros alunos nunca veem os seus dados.

**O administrador.** A área de administração mostra só a lista de matrículas cadastradas, com a data de cadastro e do último acesso, e permite excluir uma conta. Ela não mostra nenhum dado seu. Quem mantém o servidor tem acesso técnico à máquina e, por isso, poderia ler os arquivos guardados nela; as sessões do Moodle, do GURI e do Google ficam cifradas.

**Exclusão.** Você pode apagar tudo a qualquer momento em Configurações, no botão "Sair e apagar dados". Se você ficar 180 dias sem entrar, a sua conta e todos os seus dados são apagados automaticamente. Dados apagados não podem ser recuperados.

**Envio de trabalhos e mensagens.** O faculdoug só envia trabalhos no Moodle, e-mails ou mensagens no Chat quando você pede, na hora.

**Mudanças.** Se estes termos mudarem, o faculdoug pede que você leia e aceite de novo antes de continuar.

## 20. Riscos

| Risco | Mitigação |
|---|---|
| GURI ou Moodle passam a derrubar sessões mais cedo com vários alunos | Pausa `session_expired` com aviso; o log mostra a frequência na homologação |
| Muitos alunos saindo pelo mesmo IP disparam captcha do GURI | Semáforo de 2 sincronizações simultâneas e primeira execução espalhada; captcha vira aviso de re-login |
| iPhone do operador (proxy do Moodle) fora do ar por mais de 4 h | Sessões do Moodle expiram e pedem re-login; no campus o Moodle é acessado direto |
| Compartilhamento do Tailscale não alcança o HTTPS | Plano B de convite com ACL (seção 13.7) |
| Memória (`MemoryMax=700M`) com todos os contextos abertos | 5 alunos na homologação; o log de memória do estado do servidor mostra o uso; a change do campus trata contextos ociosos |
| O `409 terms_required` revela se uma matrícula já tem conta, sem limite | Aceito na homologação (só a tailnet alcança o servidor); a change do campus passa a contar o 409 no limite por IP |
| Cinco senhas erradas travam a matrícula de outra pessoa por 15 minutos | Consequência aceita do limite definido pelo operador |
| Aluno sem conta `@unipampa.edu.br` não conecta o Google (cliente Interno) | Aceito; o resto do app funciona |
| Cinco senhas erradas no login do admin (chave `admin` por username) travam o admin por 15 minutos | Aceito; o admin espera 15 minutos |
| A migração em `legacy.ts` falha no meio | Retomada por `legacy-migration.json`; rollback da seção 13.6 com a cópia pré-M |
