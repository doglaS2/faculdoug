# Design: add-session-only-auth

Este documento é normativo. O executor implementa exatamente o que está aqui, na ordem do `tasks.md`. Nome, número, texto, assinatura e ordem escritos aqui não são sugestão. Quando o código real não permitir algo escrito aqui, o executor para e registra `PARKED_SPEC_DRIFT` com o arquivo e a linha, sem improvisar.

Linhas citadas como `arquivo:N` referem-se ao commit `508cd0d` (estado da `main` e da `dev` quando esta change foi escrita).

## 1. Contexto e meta

Hoje o servidor guarda a senha e a usa para refazer o login quando a sessão expira. A meta é: a senha existe só durante `POST /api/session`, numa variável local; o servidor guarda só os cookies de sessão do Moodle e do GURI, cifrados; sessão expirada vira pausa com aviso e pedido de login. A instalação continua sendo de um aluno só.

Fatos medidos na VPS (2026-12-10 e 2026-12-11) que sustentam o desenho:

- Moodle: sessão parada expira em 14400 s. `GET /moodle/my/` só com o cookie devolve `"sesskey":"…"` e `"userId":N`, e o `sesskey` é o mesmo do login. `GET /moodle/login/logout.php?sesskey=…` encerra só aquela sessão.
- GURI: sessão parada respondeu normalmente após 300 min. O jar serializado e restaurado num cliente novo funciona. O logout é `GET /ptl/sistema/logout`; numa medição a sessão continuou respondendo depois dele.
- As duas sessões ficaram vivas por pelo menos 18 h com uso a cada 30 min. Os dois sistemas aceitam sessões simultâneas da mesma conta.
- Consequência: o sync de 30 min (`apps/server/src/scheduler.ts:6`) é o keep-alive. Não há mecanismo de keep-alive separado.

## 2. Core: HTTP

### 2.1 Interface

Em `packages/core/src/http/types.ts:22-25`, a interface passa a ser:

```ts
export interface HttpClient {
  send(req: HttpRequest): Promise<HttpResponse>;
  clearCookies(): Promise<void>;
  /** Cookies do jar no formato compacto da seção 2.2, como string JSON. */
  exportCookies(): Promise<string>;
  /** Substitui o jar pelo de `serialized`. JSON inválido lança `SessionExpired`. */
  importCookies(serialized: string): Promise<void>;
}
```

### 2.2 Implementações

- `createFetchHttpClient` (`packages/core/src/http/fetch-client.ts:36-110`):

```ts
async exportCookies() {
  const { cookies } = await jar.serialize();
  return JSON.stringify(
    cookies.map(({ key, value, domain, path, expires, secure, httpOnly, hostOnly }) => ({
      key, value, domain, path,
      expires: expires ?? 'Infinity',
      secure: secure ?? false,
      httpOnly: httpOnly ?? false,
      hostOnly: hostOnly ?? false,
    })),
  );
},
async importCookies(serialized) {
  try {
    const cookies = JSON.parse(serialized) as unknown;
    if (!Array.isArray(cookies)) throw new Error('not an array');
    jar = await CookieJar.deserialize({ rejectPublicSuffixes: true, cookies });
  } catch {
    throw new SessionExpired();
  }
},
```

  O formato compacto guarda só os campos que o envio usa, para caber no limite de cerca de 1280 caracteres de uma entrada do Gerenciador de Credenciais do Windows. Medido na VPS em 2026-12-11 com um login real: o jar completo do Moodle tem 770 caracteres e o do GURI 409 (o `UnipampaSessions` completo daria 1387); o formato compacto reduz cada jar para cerca de 54% (verificado com `CookieJar.deserialize` do tough-cookie 5.1.2, que aceita esse formato e reproduz o mesmo `getCookieString`).

  `SessionExpired` é importado de `../errors`.
- `withThrottle` (`packages/core/src/http/throttle.ts:34`): acrescentar `exportCookies: () => client.exportCookies()` e `importCookies: (s) => client.importCookies(s)` ao objeto devolvido, ao lado de `clearCookies`.
- Todo objeto que implementa `HttpClient` em arquivos `*.test.ts` ganha `exportCookies: async () => '{}'` e `importCookies: async () => {}`. Os arquivos são os que o `pnpm typecheck` apontar depois da mudança da interface; a lista atual de arquivos de teste que citam `clearCookies` é: `apps/server/scripts/smoke-output.test.ts`, `apps/server/scripts/smoke-submission-form.test.ts`, `apps/server/src/app.test.ts`, `apps/server/src/library.test.ts`, `apps/server/src/routes/library-routes.test.ts`, `packages/core/src/google/client.test.ts`, `google/oauth.test.ts`, `google/people.test.ts`, `guri/client.test.ts`, `guri/reports.test.ts`, `http/fetch-client.test.ts`, `http/throttle.test.ts`, `moodle/client.test.ts`, `moodle/submission.test.ts`, `pergamum/client.test.ts`, `sync/guri-sync.test.ts`, `sync/moodle-sync.test.ts`.

## 3. Core: Moodle

Em `packages/core/src/moodle/client.ts`:

1. Remover o campo `credential` (linha 24) e a atribuição em `login()` (linha 62).
2. Extrair das linhas 52-53 a função exportada:

```ts
/** Sessão a partir do HTML de uma página logada (dashboard ou /my/). `null` se faltar sesskey ou userId. */
export function parseMoodleSession(html: string): MoodleSession | null {
  const sesskey = /"sesskey":"([^"]+)"/.exec(html)?.[1];
  const userId = /"userId":(\d+)/.exec(html)?.[1] ?? /data-userid="(\d+)"/.exec(html)?.[1];
  return sesskey && userId ? { sesskey, userId: Number(userId) } : null;
}
```

   `login()` passa a usar `parseMoodleSession(html)`; o tratamento das linhas 54-60 (erro de credencial ou `login_unexpected`) continua igual.
3. Novo método:

```ts
/** Recupera a sessão só com os cookies: GET /my/. */
async restore(): Promise<MoodleSession> {
  this.session = null;
  const res = await this.http.send({ method: 'GET', url: this.url('/my/') });
  if (new URL(res.url).pathname.endsWith('/login/index.php')) throw new SessionExpired();
  if (res.status >= 400) throw new HttpTransportError('network', `moodle_restore_${res.status}`);
  const session = parseMoodleSession(res.text());
  if (!session) throw new SessionExpired();
  this.session = session;
  return session;
}
```

4. `ajax()` (linhas 66-88): troca as linhas 74-81 por:

```ts
if (res.status >= 500) throw new HttpTransportError('network', `moodle_ajax_${res.status}`);
let parsed: unknown;
try {
  parsed = JSON.parse(res.text());
} catch {
  throw new HttpTransportError('network', 'moodle_ajax_not_json');
}
const first = Array.isArray(parsed) ? (parsed[0] as AjaxResult<T> | undefined) : undefined;
if (!first) throw new HttpTransportError('network', 'moodle_ajax_empty');
```

   As linhas 67 (sem sessão → `SessionExpired`) e 82-87 (códigos de `SESSION_ERRORS` → `SessionExpired`, demais → `MoodleAjaxError`) continuam.
5. `page()` (linhas 91-96): depois do `send`, a ordem é: URL final em `/login/index.php` → `SessionExpired`; `res.status >= 500` → `HttpTransportError('network', \`moodle_page_${res.status}\`)`; senão devolve `res`.
6. `withSession()` (linhas 99-107) passa a ser:

```ts
/** Em `SessionExpired`, restaura a sessão pelos cookies uma vez e repete `fn` uma vez. Nunca faz login. */
async withSession<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!(err instanceof SessionExpired)) throw err;
    await this.restore();
    return fn();
  }
}
```

7. Novo método:

```ts
/** Encerra a sessão no Moodle (melhor esforço) e limpa os cookies. */
async logout(): Promise<void> {
  try {
    if (!this.session) await this.restore();
    if (this.session) {
      await this.http.send({ method: 'GET', url: this.url(`/login/logout.php?sesskey=${encodeURIComponent(this.session.sesskey)}`) });
    }
  } catch {
    // sessão já inexistente ou rede fora: nada a encerrar
  }
  this.session = null;
  await this.http.clearCookies();
}
```

8. `forget()` (linhas 129-132) passa a zerar só `this.session`.

`HttpTransportError` é importado de `../http/types`.

## 4. Core: GURI

Em `packages/core/src/guri/client.ts`:

1. Remover o campo `credential` (linha 28) e a atribuição na linha 52. Novo campo público `hasSession = false`; `login()` faz `this.hasSession = true` no lugar da linha 52.
2. `withRelogin` (linhas 66-75) vira:

```ts
/** Sessão expirada marca `hasSession = false` e lança `SessionExpired`. Nunca faz login. */
private async withSessionCheck(request: () => HttpRequest): Promise<GuriPage> {
  const res = await this.http.send(request());
  if (res.status >= 500) throw new HttpTransportError('network', `guri_${res.status}`);
  const page = { url: res.url, html: res.text('iso-8859-1') };
  if (isGuriSessionExpired(page)) {
    this.hasSession = false;
    throw new SessionExpired();
  }
  return page;
}
```

   O método privado `fetch` (linhas 61-64) é removido. `page`, `postForm` e `pageAt` (linhas 78-96) chamam `withSessionCheck` no lugar de `withRelogin`.
3. Remover o getter `loggedIn` (linhas 98-101).
4. Novos métodos:

```ts
/** Restaura os cookies salvos. A validade é conferida na primeira página. */
async restore(serialized: string): Promise<void> {
  await this.http.importCookies(serialized);
  this.hasSession = true;
}

/** Encerra a sessão no GURI (melhor esforço) e limpa os cookies. */
async logout(): Promise<void> {
  try {
    await this.http.send({ method: 'GET', url: this.url('/ptl/sistema/logout') });
  } catch {
    // rede fora: nada a fazer
  }
  this.hasSession = false;
  await this.http.clearCookies();
}
```

5. `forget()` (linhas 103-105) passa a ser `this.hasSession = false`.

`HttpTransportError` é importado como valor de `../http/types` e `SessionExpired` de `../errors` (o import de `AuthError` na linha 1 continua). `packages/core/src/guri/reports.ts:28` e `:38` não mudam (usam `postForm` e `pageAt`).

## 5. Core: erros, sincronização e avisos

### 5.1 Erros

`packages/core/src/errors.ts`:

```ts
export type AuthCode = 'invalid_credentials' | 'captcha_required' | 'session_expired';
export function isAuthCode(code: string): code is AuthCode {
  return code === 'invalid_credentials' || code === 'captcha_required' || code === 'session_expired';
}
```

### 5.2 Engine

`packages/core/src/sync/engine.ts`:

- Remover `credentials` de `RunSyncOptions` (linha 35) e de `runSync` (linhas 91, 100, 109).
- Em `runSource` (linha 79), o `authCode` passa a ser:

```ts
const authCode: AuthCode | null =
  err instanceof SessionExpired ? 'session_expired'
  : err instanceof AuthError && err.code !== 'login_unexpected' ? err.code
  : null;
```

  O bloco das linhas 80-84 (grava pausa, meta e notificação) continua igual.
- O comentário da linha 38 passa a ser `/** Só estas fontes. Padrão: todas. */`.

### 5.3 Moodle e GURI

- `packages/core/src/sync/moodle-sync.ts`: remover `credentials` da interface (linha 58) e da desestruturação (linha 75). A linha 88 vira `if (!moodle.currentSession) await moodle.restore();`. `resyncMoodleContents` (linhas 204-211) não muda.
- `packages/core/src/sync/guri-sync.ts`: remover `credentials` da interface (linha 40) e da desestruturação (linha 55). As linhas 77-79 viram:

```ts
// 1. Sessão: sem sessão salva não há o que sincronizar (o login só acontece em POST /api/session).
check();
if (!guri.hasSession) throw new SessionExpired();
```

  `SessionExpired` é importado de `../errors`.

### 5.4 Notificação

`syncErrorNotification` (`packages/core/src/domain/notification-rules.ts:100-113`) passa a ser:

```ts
export function syncErrorNotification(source: 'moodle' | 'guri', code: AuthCode, now: number): NewNotification {
  const name = source === 'moodle' ? 'Moodle' : 'GURI';
  const text: Record<AuthCode, { title: string; body: string }> = {
    session_expired: { title: `Sessão do ${name} expirou`, body: 'Entre de novo no faculdoug para voltar a sincronizar.' },
    captcha_required: {
      title: 'GURI pediu captcha',
      body: 'Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo no faculdoug.',
    },
    invalid_credentials: { title: `O ${name} recusou a senha`, body: 'Entre de novo no faculdoug com a senha atual.' },
  };
  return {
    kind: 'sync_error',
    title: text[code].title,
    body: text[code].body,
    url: null,
    course_id: null,
    dedupe_key: `err:${source}:${formatTz(now * 1000, 'yyyy-MM-dd')}`,
    created_at: now,
  };
}
```

### 5.5 Entrega

`atStep` (`packages/core/src/moodle/submission.ts:100-104`) ganha, como primeira linha do corpo, `if (err instanceof SessionExpired) throw err;`. A assinatura e as chamadas (`throw atStep(err, step)`) não mudam: para `SessionExpired`, o `throw` de dentro de `atStep` acontece antes do `throw` de quem chama. `SessionExpired` é importado de `../errors`.

### 5.6 Tipos da API

`packages/core/src/api-types.ts:161-174` passa a ser:

```ts
export type SourceLogin = 'ok' | 'invalid_credentials' | 'captcha_required' | 'unavailable';

export interface SessionResponse {
  authenticated: boolean;
  username?: string;
  firstName?: string;
  authProblem: AuthProblemState;
}

export interface SessionCreated {
  authenticated: true;
  firstName: string | null;
  sources: { moodle: SourceLogin; guri: SourceLogin };
}

export type SessionError = 'invalid_credentials' | 'captcha_required' | 'unipampa_unreachable' | 'invalid_body';
```

O campo `keyring` sai de `SessionResponse`. O `keyring` do status Google (`api-types.ts:244`) não muda.

## 6. Servidor

### 6.1 Armazenamento das sessões

`apps/server/src/credentials.ts` é reescrito mantendo o nome do arquivo e os tipos `KeyringEntry` e `EntryFactory` (linhas 9-15), que outros módulos importam:

```ts
export interface UnipampaSessions {
  username: string;
  /** `HttpClient.exportCookies()` do Moodle, ou `null` sem sessão. */
  moodle: string | null;
  guri: string | null;
  /** Segundos Unix. */
  savedAt: number;
}

export const SESSIONS_ENTRY = 'unipampa-sessions';
export const LEGACY_PASSWORD_ENTRY = 'unipampa';
export const defaultEntryFactory: EntryFactory = () => new Entry('faculdoug', SESSIONS_ENTRY);
```

- A classe `CredentialStore` vira `SessionStore`, com a mesma estrutura das linhas 25-99: construtor `(mode, factory)`, getters `mode` e `keyring`, `load(): UnipampaSessions | null`, `save(s: UnipampaSessions): void`, `clear(): void`, `fallBack()`. Mesma política de queda para memória e de `clear()` (relança a falha real de apagamento quando a leitura inicial funcionou; ignora quando o chaveiro nunca esteve disponível). `save` grava `JSON.stringify(s)`.
- `parseCredential` vira `parseSessions(raw): UnipampaSessions | null`: aceita só objeto com `username` string, `moodle` string ou `null`, `guri` string ou `null`, `savedAt` número; senão `null`.
- O tipo `Credential` é removido.
- Função nova no mesmo arquivo:

```ts
/**
 * Apaga a senha guardada por versões anteriores. Modo `keyring`: `deletePassword()` da entrada `faculdoug/unipampa`.
 * Modo `file`: `secureDelete(<dataDir>/credentials/unipampa.enc)`. Modo `memory`: nada. Devolve `true` se apagou algo.
 */
export function removeLegacyPassword(config: Pick<Config, 'credentials' | 'dataDir'>, opts: { touchKeyring: boolean }): boolean
```

  No modo `keyring` com `opts.touchKeyring === true`, a chamada a `new Entry('faculdoug', LEGACY_PASSWORD_ENTRY).deletePassword()` fica num `try/catch` que devolve `false` em erro; com `touchKeyring === false`, devolve `false` sem tocar no chaveiro. No modo `file`, devolve `true` se o arquivo existia (independe de `touchKeyring`).
- `secureDelete(path: string): boolean` em `apps/server/src/file-vault.ts`: se o arquivo não existe, devolve `false`; senão abre com `openSync(path, 'r+')`, escreve `randomBytes(tamanho)` na posição 0, `fsyncSync`, `closeSync`, `unlinkSync` e devolve `true`.

### 6.2 Contexto

`apps/server/src/context.ts`:

- O campo `credentials: CredentialStore` (linha 44) vira `sessions: SessionStore`.
- `AppContext` ganha `createGuriClient(): GuriClient`, ao lado de `createMoodleClient` (linha 62). Em `createContext`: `const createGuriClient = opts.createGuriClient ?? (() => new GuriClient({ baseUrl: config.guriBaseUrl, userAgent: userAgent() }));`, o campo `guri` da linha 180 passa a ser `createGuriClient()`, e `createGuriClient` entra no objeto `ctx`. A opção `createGuriClient` de `ContextOptions` (linha 100) continua igual.
- Função exportada nova, usada pelo contexto e pelo `smoke-live`:

```ts
/** Fábrica da entrada `unipampa-sessions` conforme o modo configurado. */
export function sessionEntryFactory(config: Config): EntryFactory | undefined {
  if (config.credentials !== 'file') return undefined;
  const vault = fileEntryFactory({ dir: join(config.dataDir, 'credentials'), keyFile: config.credentialsKeyFile ?? '' });
  return () => vault(SESSIONS_ENTRY);
}
```

- Em `createContext` (linhas 167-202):
  1. antes de criar o `SessionStore`, chama `removeLegacyPassword(config, { touchKeyring: entryFactory === undefined })` (testes que injetam `entryFactory` nunca tocam o chaveiro real; o `test-support/keyring-guard.ts` continua bloqueando o chaveiro em testes); se devolver `true`, `logger.info({ event: 'legacy_password_removed' }, 'senha antiga apagada')`;
  2. `const sessions = new SessionStore(config.credentials, entryFactory ?? sessionEntryFactory(config));` no lugar das linhas 172-173 (a variável `vault` continua existindo para o Google na linha 192, calculada como hoje);
  3. depois de montar `ctx.moodle` e `ctx.guri`, chama `await restoreSessions(ctx)`;
  4. `hasCredential` (linha 186) vira `() => ctx.sessions.load() !== null`.
- Funções novas:

```ts
/** Restaura os cookies salvos nos clientes atuais. Cookie inválido é tratado como ausente. */
export async function restoreSessions(ctx: AppContext): Promise<void> {
  const saved = ctx.sessions.load();
  if (!saved) return;
  if (saved.moodle !== null) await ctx.moodle.http.importCookies(saved.moodle).catch(() => undefined);
  if (saved.guri !== null) await ctx.guri.restore(saved.guri).catch(() => undefined);
}

/**
 * Regrava as sessões depois de uma execução. Execução abortada não grava. Por fonte:
 * pausou agora com `session_expired` → `null`; rodou (com ou sem erro) → cookies atuais do cliente; pulada → valor salvo antes.
 */
export async function persistSessions(ctx: AppContext, result: RunSyncResult): Promise<void> {
  const saved = ctx.sessions.load();
  if (!saved || result.aborted) return;
  const next = async (r: SourceResult, client: { http: HttpClient }, prev: string | null) =>
    r.authCode === 'session_expired' ? null : r.ran ? await client.http.exportCookies() : prev;
  ctx.sessions.save({
    username: saved.username,
    moodle: await next(result.moodle, ctx.moodle, saved.moodle),
    guri: await next(result.guri, ctx.guri, saved.guri),
    savedAt: Math.floor(Date.now() / 1000),
  });
}
```

  `RunSyncResult`, `SourceResult` e `HttpClient` vêm de `@faculdoug/core` (exportar `SourceResult` e `RunSyncResult` de `packages/core/src/index.ts` se ainda não estiverem).
- `performSync` (linhas 115-142): remove as linhas 116-117 e a opção `credentials` (linha 123). No início: `if (!ctx.sessions.load()) return;`. Depois de `if (result.aborted) return;` (linha 128), chama `await persistSessions(ctx, result);` antes do resto.
- `wipeLocked` (linhas 228-270): antes de `await ctx.db.closeQueued()` (linha 234), chama `if (ctx.sessions.load() !== null) await Promise.all([ctx.moodle.logout(), ctx.guri.logout()]);` (sem sessão salva não há o que encerrar, e nenhuma requisição sai; `ru-menu.test.ts:270-282` continua sem mudança e passando). `ctx.credentials.clear()` (linha 238) vira `ctx.sessions.clear()`. As linhas 248-251 continuam.

### 6.3 Rotas de sessão

`apps/server/src/routes/session.ts` é reescrito:

- `GET /api/session`:

```ts
const saved = ctx.sessions.load();
const username = await getMeta(ctx.db, 'username');
const firstName = await getMeta(ctx.db, 'first_name');
const authenticated = saved !== null && username !== null;
return c.json<SessionResponse>({
  authenticated,
  ...(authenticated ? { username } : {}),
  ...(authenticated && firstName ? { firstName } : {}),
  authProblem: ctx.authProblem,
});
```

- `POST /api/session`, corpo `SessionBody` atual (linhas 6-9). Ordem:
  1. corpo inválido → `400 {error:'invalid_body'}`;
  2. `const moodle = ctx.createMoodleClient(); const guri = ctx.createGuriClient();` (seção 6.2);
  3. `const [m, g] = await Promise.allSettled([moodle.login(username, password), guri.login(username, password)]);`
  4. classifica cada um com a função abaixo (`const mResult = classify(m); const gResult = classify(g);`):

```ts
function classify(r: PromiseSettledResult<unknown>): SourceLogin {
  if (r.status === 'fulfilled') return 'ok';
  const err = r.reason;
  if (err instanceof AuthError && err.code === 'invalid_credentials') return 'invalid_credentials';
  if (err instanceof AuthError && err.code === 'captcha_required') return 'captcha_required';
  if (err instanceof AuthError && err.code === 'login_unexpected') return 'unavailable';
  if (err instanceof HttpTransportError) return 'unavailable';
  throw err;
}
```

  5. decide, nesta ordem:
     - Moodle `invalid_credentials` → `401 {error:'invalid_credentials'}`;
     - nenhuma fonte `ok` e GURI `invalid_credentials` → `401 {error:'invalid_credentials'}`;
     - nenhuma fonte `ok` e GURI `captcha_required` → `401 {error:'captcha_required'}`;
     - nenhuma fonte `ok` → `502 {error:'unipampa_unreachable'}`;
     - senão, aceito.
     Nos três primeiros casos, o cliente da fonte que deu `ok` (se houver) recebe `logout()` antes de responder.
  6. aceito: `meta.username` diferente do `username` e não nulo → `await wipeData(ctx)` (comportamento atual, linhas 43-44). Depois, entre `await ctx.syncGate.lockAndWait()` e `ctx.syncGate.unlock()` (o agendador Google não é travado, como hoje):
     - os clientes atuais recebem `forget()`; `ctx.moodle = moodle; ctx.guri = guri;`
     - `ctx.sessions.save({ username, moodle: mResult === 'ok' ? await moodle.http.exportCookies() : null, guri: gResult === 'ok' ? await guri.http.exportCookies() : null, savedAt: Math.floor(Date.now() / 1000) })`;
     - `await setMeta(ctx.db, 'username', username)`;
     - `ctx.authProblem = { moodle: problemFor(mResult), guri: problemFor(gResult) }`, onde `problemFor('ok') = null`, `problemFor('unavailable') = 'session_expired'` e os outros valores são o próprio código; `await saveAuthProblem(ctx)`;
     - `ctx.syncGate.unlock()` no `finally`.
  7. `ctx.logger.info({ event: 'session_created', moodle: mResult, guri: gResult }, 'login aceito')`, `ctx.scheduler.trigger('session')`.
  8. responde `200` com `SessionCreated` (`firstName` de `meta.first_name`, `sources: { moodle: mResult, guri: gResult }`).
  9. A senha só existe na variável `password` do handler e nas chamadas de `login()`.
- `POST /api/session/logout` (novo):

```ts
.post('/api/session/logout', async (c) => {
  await ctx.syncGate.lockAndWait();
  try {
    if (ctx.sessions.load() !== null) await Promise.all([ctx.moodle.logout(), ctx.guri.logout()]);
    ctx.sessions.clear();
    ctx.authProblem = { moodle: 'session_expired', guri: 'session_expired' };
    await saveAuthProblem(ctx);
  } finally {
    ctx.syncGate.unlock();
  }
  ctx.logger.info({ event: 'session_ended' }, 'sessões encerradas');
  return c.body(null, 204);
})
```

- `DELETE /api/session`: igual ao atual (linhas 69-73); o logout remoto acontece dentro de `wipeLocked` (seção 6.2).


### 6.4 Sincronização e agendador

- `apps/server/src/routes/sync.ts`: remover `ResumeBody` (linha 6), a rota `/api/sync/resume` (linhas 35-42) e o import de `saveAuthProblem` e `z` que deixarem de ser usados.
- `apps/server/src/scheduler.ts`: `RunReason` (linha 8) vira `'auto' | 'manual' | 'session'`; remover o campo `pending` (linhas 35-36), o uso dele em `stop()` (linha 77), em `trigger()` (linhas 109-111) e em `lockAndWait()` (linha 129), e o método `triggerOrQueue` (linhas 116-124). O comentário da linha 2 fica.

### 6.5 Entrega

`apps/server/src/routes/assignments.ts`:

- `ensureMoodle` (linhas 40-47) vira:

```ts
/** Sessão do Moodle no cliente do contexto: restaura pelos cookies quando ainda não há sessão em memória. */
async function ensureMoodle(ctx: AppContext): Promise<void> {
  if (!ctx.moodle.currentSession) await ctx.moodle.restore();
}
```

- Nas quatro rotas (linhas 67, 85, 107, 122), `if (!(await ensureMoodle(ctx))) return c.json({ error: 'not_authenticated' }, 401);` vira `await ensureMoodle(ctx);`.
- `failure` (linhas 53-57) ganha, como primeira linha, o tratamento de sessão:

```ts
if (err instanceof SessionExpired) {
  ctx.authProblem = { ...ctx.authProblem, moodle: 'session_expired' };
  await saveAuthProblem(ctx);
  return c.json(step ? { error: 'session_expired', source: 'moodle', step } : { error: 'session_expired', source: 'moodle' }, 401);
}
```

  Para isso `failure` passa a receber `ctx` e a ser `async`, e cada chamada vira `return await failure(ctx, c, err, step)`. `SessionExpired` vem de `@faculdoug/core` e `saveAuthProblem` de `../context`.

### 6.6 `smoke:live`

`apps/server/scripts/smoke-live.ts`:

- O cabeçalho (linhas 1-4) passa a dizer: `// \`pnpm smoke:live\`: só auditoria, manual. Lê as sessões salvas (unipampa-sessions) e roda o core contra o Moodle e o GURI reais, SOMENTE LEITURA, sem senha. Imprime apenas contagens, booleanos e chaves de rótulo (allowlist em smoke-output.ts).`
- `NO_CREDENTIAL_MESSAGE` vira `NO_SESSION_MESSAGE = 'Sem sessão salva. Entre no app primeiro.'`.
- `SmokeOptions.credential` e `SubmissionFormSmokeOptions.credential` viram `sessions: UnipampaSessions | null`.
- Em `runSmoke` (linhas 168-…): sem `sessions` imprime `NO_SESSION_MESSAGE` e devolve 2. O GURI: com `sessions.guri` não nulo, `await guri.restore(sessions.guri)` e `guriOk = true`, senão `false`; o resto de `readGuri` como hoje (uma sessão expirada lança e conta como falha, como uma leitura falha hoje). O Moodle: com `sessions.moodle`, `await moodle.http.importCookies(sessions.moodle)` e `moodleOk = await moodle.restore().then(() => true, () => false)`; sem, `false`. As chaves `moodle.login` e `guri.login` viram `moodle.session` e `guri.session` em `smoke-output.ts` (linhas 17, 18 e 55) e nas emissões (linhas 193, 211, 283).
- `runSubmissionFormSmoke` (linhas 271-…): o login das linhas 278-283 vira importar os cookies e `restore()`, com a mesma emissão `moodle.session`.
- O cliente Moodle do smoke usa o proxy quando `config.moodleProxyUrl` não é nulo: o bloco principal passa `http: { moodle: withThrottle(createFetchHttpClient({ userAgent: userAgent(), fetch: proxiedFetch(config.moodleProxyUrl) }), { minIntervalMs: 400 }) }` em `runSmoke` e `http: <o mesmo cliente>` em `runSubmissionFormSmoke` (a mesma construção de `apps/server/src/context.ts:148-156`); sem proxy, `http` fica `undefined`, como hoje.
- Em `runSmoke`, `readGuri(guri, now)` passa a rodar dentro de `try/catch`: qualquer erro faz `guriCounts = null` e a linha `guri.session fail`, como uma sessão ausente.
- O bloco principal (linhas 338-340) vira:

```ts
const config = loadConfig();
const store = new SessionStore(config.credentials, sessionEntryFactory(config));
const sessions = store.load();
```

- O smoke nunca grava sessões.

## 7. Front

### 7.1 API

`apps/web/src/lib/api.ts`:

- `login` (linha 62) não muda de assinatura; o tipo de retorno `SessionCreated` ganha `sources` (seção 5.6).
- Nova: `export const logoutKeep = () => request<void>('POST', '/api/session/logout');`
- Remover `resumeSync` (linha 71).

### 7.2 Mensagens de login

`apps/web/src/lib/login-error.ts` passa a ser:

```ts
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401 && err.code === 'invalid_credentials') return 'Matrícula ou senha incorretas.';
    if (err.status === 401 && err.code === 'captcha_required') {
      return 'O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e tente de novo.';
    }
    if (err.status === 502 && err.code === 'unipampa_unreachable') return 'O Moodle e o GURI não responderam. Tente de novo em alguns minutos.';
  }
  return 'Algo deu errado. Tente de novo.';
}
```

Texto do login parcial, função nova no mesmo arquivo:

```ts
/** Aviso de login aceito com uma fonte fora (null quando as duas estão ok). */
export function partialLoginMessage(sources: SessionCreated['sources']): string | null {
  if (sources.moodle === 'unavailable') {
    return 'Entrei no GURI, mas o Moodle não respondeu. As cadeiras e tarefas do Moodle ficam paradas até você entrar de novo.';
  }
  if (sources.guri === 'unavailable') {
    return 'Entrei no Moodle, mas o GURI não respondeu. Frequência, histórico e horas ficam parados até você entrar de novo.';
  }
  if (sources.guri === 'captcha_required') {
    return 'Entrei no Moodle, mas o GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.';
  }
  if (sources.guri === 'invalid_credentials') {
    return 'Entrei no Moodle, mas o GURI recusou a senha. Ele fica parado até você entrar de novo.';
  }
  return null;
}
```

### 7.3 Painel de login

`apps/web/src/routes/landing/LoginPanel.tsx`:

- Estado novo: `const [partial, setPartial] = useState<string | null>(null);`
- `submit` (linhas 39-54) passa a ser:

```ts
const submit = async (e: FormEvent) => {
  e.preventDefault();
  if (!username.trim() || !password.trim()) return;
  setBusy(true);
  setError(null);
  setPartial(null);
  try {
    const created = await login(username.trim(), password);
    const notice = partialLoginMessage(created.sources);
    if (notice !== null) {
      // Não invalida a sessão aqui: /login e / redirecionariam para /app e o aviso não apareceria.
      setPartial(notice);
      setPassword('');
      setBusy(false);
      return;
    }
    await enterApp();
  } catch (err) {
    setError(loginErrorMessage(err));
    setPassword('');
    setBusy(false);
  }
};

const enterApp = async () => {
  await queryClient.invalidateQueries({ queryKey: queryKeys.session });
  await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
  await navigate('/app', { replace: true });
};
```
- O texto da linha 140 vira `Sua senha não é guardada: ela só é usada agora, para entrar no Moodle e no GURI.`
- Logo depois do bloco de erro (linhas 143-151), o aviso parcial, com o mesmo formato do bloco de erro e a cor âmbar:

```tsx
{partial ? (
  <div data-login-partial className="mt-4 space-y-3">
    <div
      role="status"
      className="p-3.5 rounded-2xl bg-amber-500/20 border border-amber-400/35 text-amber-100 text-xs sm:text-sm flex items-center gap-2.5"
    >
      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span data-login-partial-text>{partial}</span>
    </div>
    <button
      type="button"
      data-login-continue
      onClick={() => void enterApp()}
      className="w-full py-3.5 rounded-2xl bg-white text-ink font-semibold text-sm hover:bg-lavender-100 active:scale-[0.99] transition-all shadow-lg shadow-white/10"
    >
      Continuar
    </button>
  </div>
) : null}
```

- Enquanto `partial` não for nulo, o formulário (`#login-form`) continua visível e utilizável; um novo envio limpa `partial` no início de `submit`.

### 7.4 Banners

`apps/web/src/components/app/ShellBanners.tsx`:

- Remover `resumeSync`, `retryGuri`, `useQueryClient`, `queryKeys` e o banner `keyring` (linhas 90-95), e o import `KeyRound`.
- Para cada fonte (`moodle`, `guri`), no lugar das linhas 46-63:

```tsx
{(['moodle', 'guri'] as const).map((source) => {
  const code = problem[source];
  if (code !== 'session_expired' && code !== 'invalid_credentials') return null;
  return (
    <Banner
      key={source}
      kind={`${code === 'session_expired' ? 'expired' : 'invalid'}-${source}`}
      action={
        <Button size="sm" onClick={() => void navigate('/login?reauth=1')}>
          Entrar de novo
        </Button>
      }
    >
      <ShieldAlert className="size-4 shrink-0 text-danger" aria-hidden />
      {code === 'session_expired'
        ? `Sua sessão do ${SOURCE_LABEL[source]} expirou. Entre de novo para voltar a sincronizar.`
        : `O ${SOURCE_LABEL[source]} recusou a senha. Entre de novo.`}
    </Banner>
  );
})}
```

- O banner `captcha-guri` (linhas 64-76): o botão chama `navigate('/login?reauth=1')` e mostra `Entrar de novo`; o texto vira `O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.`
- Quando as duas fontes estão pausadas, aparecem dois banners, um por fonte, na ordem Moodle, GURI, como hoje.

### 7.5 Entrega com sessão expirada

`apps/web/src/components/app/SubmissionDialog.tsx`:

- Novos estados: `const [reauth, setReauth] = useState<null | (() => Promise<void>)>(null);`, `const [reauthPassword, setReauthPassword] = useState('');`, `const [reauthError, setReauthError] = useState<string | null>(null);`, `const [reauthBusy, setReauthBusy] = useState(false);` e `const { data: session } = useSession();` (de `@/lib/queries`).
- Função auxiliar dentro do componente:

```ts
/** `session_expired` abre o re-login; devolve `true` quando tratou o erro. */
const askReauth = (err: unknown, retry: () => Promise<void>) => {
  if (err instanceof ApiError && err.code === 'session_expired') {
    setReauth(() => retry);
    setReauthPassword('');
    setReauthError(null);
    return true;
  }
  return false;
};
```

- `send` (linhas 166-184): no `catch`, `if (askReauth(err, () => send(current))) { setStep('revisar'); return; }` antes do `setError`. Assim, após o re-login, o envio recomeça do passo Revisar com o mesmo `file` e o mesmo `accepted`.
- `sendForGrading` (linhas 186-198): no `catch`, `if (askReauth(err, sendForGrading)) return;` antes do `setError`.
- `formQuery` (linhas 111-117) e `gradingQuery` (linhas 129-137): um ref guarda o último erro já tratado, e dois efeitos abrem o re-login uma única vez por erro:

```ts
const handledError = useRef<unknown>(null);
useEffect(() => {
  const err = formQuery.error;
  if (reauth === null && err !== handledError.current && err instanceof ApiError && err.code === 'session_expired') {
    handledError.current = err;
    askReauth(err, async () => {
      await formQuery.refetch();
    });
  }
}, [formQuery.error, reauth]);
useEffect(() => {
  const err = gradingQuery.error;
  if (reauth === null && err !== handledError.current && err instanceof ApiError && err.code === 'session_expired') {
    handledError.current = err;
    askReauth(err, async () => {
      await gradingQuery.refetch();
    });
  }
}, [gradingQuery.error, reauth]);
```

  Um `refetch` que falhar de novo produz um objeto de erro novo, e o re-login reabre só nesse caso.
- Quando `reauth` não é nulo, o corpo e o rodapé do diálogo são substituídos (antes de toda a cadeia `if` que monta `body` e `footer`):

```tsx
body = (
  <div data-submission-reauth className="flex flex-col gap-3">
    <p className="text-sm text-text">Entre de novo para continuar. O arquivo que você escolheu continua aqui.</p>
    <dl className="grid gap-3">
      <Row label="Matrícula" value={session?.username ?? '—'} attr="data-submission-reauth-username" />
    </dl>
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${ids}-reauth`} className="text-xs text-text-muted">
        Senha
      </label>
      <Input
        id={`${ids}-reauth`}
        type="password"
        autoComplete="current-password"
        data-submission-reauth-password
        value={reauthPassword}
        onChange={(e) => setReauthPassword(e.target.value)}
      />
    </div>
    {reauthError ? <ErrorBox message={reauthError} /> : null}
  </div>
);
footer = (
  <>
    <Button variant="outline" disabled={reauthBusy} onClick={close}>
      Cancelar
    </Button>
    <Button data-submission-reauth-submit disabled={reauthBusy || !reauthPassword} onClick={() => void submitReauth()}>
      {reauthBusy ? 'Entrando…' : 'Entrar e continuar'}
    </Button>
  </>
);
```

  `Input` vem de `@/components/ui/input`.
- `submitReauth`:

```ts
const submitReauth = async () => {
  if (!reauth || !session?.username) return;
  setReauthBusy(true);
  setReauthError(null);
  try {
    const created = await login(session.username, reauthPassword);
    if (created.sources.moodle !== 'ok') {
      setReauthError('O Moodle não respondeu. Tente de novo em alguns minutos.');
      return;
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.session });
    await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
    const retry = reauth;
    setReauth(null);
    setReauthPassword('');
    await retry();
  } catch (err) {
    setReauthError(loginErrorMessage(err));
  } finally {
    setReauthBusy(false);
  }
};
```

  `login` de `@/lib/api`, `loginErrorMessage` de `@/lib/login-error`, `queryKeys` de `@/lib/queries`.
- O título do diálogo (linha 395) com `reauth` não nulo é `Sua sessão do Moodle expirou`; sem, o atual.
- O diálogo não fecha por clique fora ou Escape enquanto `reauthBusy` for verdadeiro (mesma regra do `busy` na linha 392: `!busy && !reauthBusy && close()`).
- `errorMessage` (`apps/web/src/lib/submission.ts:45-67`) ganha `case 'session_expired': return 'Sua sessão do Moodle expirou. Entre de novo para continuar.';`.

### 7.6 Configurações

`apps/web/src/routes/app/SettingsPage.tsx`, `AccountSection` (linhas 38-168):

- Import de `logoutKeep` ao lado de `logout` (linha 29). O ícone do novo botão é `LogOut`, já importado (linha 13).
- Função nova:

```ts
const signOutKeep = async () => {
  setBusy(true);
  setFailed(null);
  try {
    await logoutKeep();
    queryClient.clear();
    await navigate('/login', { replace: true });
  } catch {
    setFailed('keep');
    setBusy(false);
  }
};
```

- No bloco das linhas 105-121, antes do botão `[data-sign-out]`, o botão novo com as mesmas classes e estilo, trocando só a cor do texto:

```tsx
<button
  type="button"
  data-sign-out-keep
  disabled={busy}
  onClick={() => void signOutKeep()}
  className="focus-ring inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
  style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
>
  <LogOut className="h-4 w-4" />
  <span>Sair</span>
</button>
```

- O estado `failed` (linha 44) vira `useState<null | 'keep' | 'wipe'>(null)`. Em `signOut`, `setFailed(false)` vira `setFailed(null)` e `setFailed(true)` vira `setFailed('wipe')`; em `signOutKeep`, `setFailed(null)` e `setFailed('keep')`. A mensagem (linhas 116-120) aparece quando `failed !== null`, com o texto `Não consegui sair. Tente de novo.` para `'keep'` e `Não consegui apagar os dados. Tente de novo.` para `'wipe'`.
- O texto do diálogo (linhas 140-141) vira: `Isso apaga tudo o que o faculdoug guardou: os dados copiados do GURI e do Moodle, suas anotações, links e a conexão com o Google. Nada muda no GURI, no Moodle ou no Google. Você pode entrar de novo com sua matrícula quando quiser.`

## 8. Mock da Unipampa

`packages/mock-unipampa/src/server.ts`:

- `GET /moodle/my/`: mesmo corpo que `GET /moodle/` (linhas 168-172). Implementar com uma função `dashboard(c)` usada pelas duas rotas.
- `GET /moodle/login/logout.php`: se o `sesskey` da query bater com a sessão do cookie, apaga a sessão do mapa (`state.moodleSessions.delete(id)`); sempre redireciona `303` para `${wwwroot(c)}/`.
- `GET /guri/ptl/sistema/logout`: marca `authenticated = false` na sessão do cookie (via `guriSession(c)`) e redireciona `302` para `${guriBase(c)}ptl/sistema/showLoginAluno`.
- `GET /guri/ptl/sistema/showLoginAluno`: responde o fixture `guri/login.html` (como `GET /guri/`).
- Contadores novos em `state.counters`: `moodleLogouts` e `guriLogouts`, incrementados nas duas rotas de logout. `__state` já devolve `counters`.
- `packages/mock-unipampa/src/scenarios.ts`: dois cenários novos no fim de `SCENARIOS` (linhas 7-…): `'guri-down'` e `'moodle-down'`. Em `server.ts`, no início do `POST /guri/ptl/sistema/login` (depois do contador), `if (state.scenario === 'guri-down') return c.text('Service Unavailable', 503);`; no início do `POST /moodle/login/index.php` (depois do contador), `if (state.scenario === 'moodle-down') return c.text('Service Unavailable', 503);`. `applyScenario` não precisa de caso para eles (cai no `default` do `switch`).
- Dois cenários de teste do ajax do Moodle, também no fim de `SCENARIOS`: `'moodle-ajax-reject-once'` e `'moodle-ajax-502-once'`. `MockState` ganha `moodleRejectNextAjaxKeepSession: boolean` e `moodle502NextAjax: boolean`, ambos `false` em `createState` e zerados no início de `applyScenario` (junto de `moodleExpireNextAjax`, linha 278). `applyScenario` liga `moodleRejectNextAjaxKeepSession = true` para o primeiro e `moodle502NextAjax = true` para o segundo. No handler do ajax (`server.ts:221-229`), antes da checagem de `moodleExpireNextAjax`: se `moodle502NextAjax`, zera a flag e responde `c.html('<html><body>Bad Gateway</body></html>', 502)`; se `moodleRejectNextAjaxKeepSession`, zera a flag e responde `ajaxError('servicerequireslogin')` **sem** apagar a sessão do cookie.

## 9. Testes

### 9.1 Core

| Arquivo | Ação |
|---|---|
| `packages/core/src/http/fetch-client.test.ts` | Teste novo `exportCookies e importCookies levam o cookie para outro cliente`: cliente A recebe `Set-Cookie: a=1` do mock HTTP local do arquivo; `const s = await A.exportCookies()`; cliente B novo com `importCookies(s)` envia `cookie: a=1`. Teste novo `importCookies com JSON inválido lança SessionExpired`. |
| `packages/core/src/http/throttle.test.ts` | Teste novo: `withThrottle` repassa `exportCookies` e `importCookies` ao cliente interno. |
| `packages/core/src/moodle/client.test.ts` | Remover os testes que dependem de re-login por senha (linhas 62, 88, 128, 166 e o que mais o typecheck apontar). O teste da linha 119 vira `resposta AJAX que não é JSON vira HttpTransportError network`, com o mesmo `fakeHttp`, esperando `rejects.toMatchObject({ name: 'HttpTransportError', kind: 'network' })`. Testes novos, todos contra o mock do arquivo: `restore com cookie válido devolve sesskey e userId do login` (login; `forget()`; `restore()` devolve o mesmo `sesskey` do login); `restore sem sessão no mock lança SessionExpired` (login; cenário `expired-session`; `restore()` rejeita com `SessionExpired`); `withSession restaura uma vez e nunca faz POST de login` (login; cenário `moodle-ajax-reject-once`; `withSession(() => client.ajax(<método que o arquivo já usa>, {...}))` resolve; `moodleLoginPosts` igual ao valor logo depois do login); `ajax com resposta 502 HTML lança HttpTransportError` (login; cenário `moodle-ajax-502-once`; `ajax(...)` rejeita com `HttpTransportError` de `kind === 'network'`); `logout sem sessão em memória restaura e chama logout.php` (login; `forget()`; `logout()`; `moodleLogouts === 1`; um `restore()` seguinte rejeita com `SessionExpired`); `forget não limpa cookies` (login; `forget()`; `restore()` resolve). |
| `packages/core/src/guri/client.test.ts` | Remover os testes de re-login (linhas 72, 82, 86). Testes novos: `sessão expirada lança SessionExpired e hasSession fica false, sem POST de login`; `página 503 lança HttpTransportError`; `restore e página funcionam com o jar exportado de outro cliente`; `logout chama ptl/sistema/logout` (`guriLogouts` = 1). |
| `packages/core/src/guri/reports.test.ts` | As linhas 88, 102 e 120: os dois casos de re-login viram `sessão expirada no POST/GET lança SessionExpired, sem novo login`; o caso "sem credencial" é removido. |
| `packages/core/src/sync/moodle-sync.test.ts` | Remover `CRED` (linha 16). O helper `sync` (linhas 38-39) passa a ser: `const loggedIn = new WeakSet<MoodleClient>();` e `const sync = async (over: Partial<RunSyncOptions> = {}, opts: { login: boolean } = { login: true }) => { if (opts.login && !loggedIn.has(moodle)) { await moodle.login('0000000000', 'senha-teste'); loggedIn.add(moodle); } return runSync({ db, moodle, now: NOW, authProblem: { ...NO_PAUSE }, ...over }); };`. Destino dos testes de `runSync: erros e pausas`: 240 removido; 261 removido; 269 (`sem rede`) chama `sync({}, { login: false })` e continua esperando `network`; 275 vira `servicerequireslogin no meio com o cookie ainda válido: restaura e termina` (`await sync()`; cenário `moodle-ajax-reject-once`; `const posts = moodleLoginPosts`; `sync({ now: NOW + 1800 })` → `r.moodle.errorCode === null`, `r.moodle.authCode === null`, `moodleLoginPosts === posts`); 284 e 294 ficam. Testes novos no mesmo bloco: `sessão morta no servidor` (`await sync()`; cenário `expired-session`; `sync({ now: NOW + 1800 })` → `r.moodle.authCode === 'session_expired'`, `meta auth_problem_moodle === 'session_expired'`, uma notificação com título `Sessão do Moodle expirou`, `moodleLoginPosts` igual a 1); `502 HTML no meio do sync` (`await sync()`; cenário `moodle-ajax-502-once`; `sync({ now: NOW + 1800 })` → `r.moodle.errorCode === 'network'`, `r.moodle.authCode === null`, nenhuma notificação `sync_error`). Os demais testes do arquivo ficam como estão. |
| `packages/core/src/sync/guri-sync.test.ts` | Remover `CRED` (linha 18). O helper `sync` (linhas 41-42) passa a ser: `const loggedIn = new WeakSet<object>();` e `const sync = async (over: Partial<RunSyncOptions> = {}, opts: { login: Array<'moodle' \| 'guri'> } = { login: ['moodle', 'guri'] }) => { if (opts.login.includes('moodle') && !loggedIn.has(moodle)) { await moodle.login('0000000000', 'senha-teste'); loggedIn.add(moodle); } if (opts.login.includes('guri') && !loggedIn.has(guri)) { await guri.login('0000000000', 'senha-teste'); loggedIn.add(guri); } return runSync({ db, moodle, guri, now: NOW, authProblem: { ...NO_PAUSE }, ...over }); };`. Clientes trocados dentro de um teste (linhas 187 e 207) entram logados pelo helper na primeira chamada. Destino dos testes: 131 vira `segunda sincronização sem mudanças: nenhuma notificação nova e a sessão do GURI é reaproveitada` (`guriLogins() === 1` depois das duas chamadas); 229 fica como está; 408 (`falha do GURI (sem rede)`): depois de trocar o `guri` pelo cliente inalcançável, `guri.hasSession = true` e `sync({}, { login: ['moodle'] })`; as asserções continuam; 421 vira `falha do Moodle não impede o GURI` com `await scenario('moodle-ajax-502-once')` no lugar de `login-unexpected` e `r.moodle` com `errorCode: 'network'`; 429 (captcha) removido; 447 vira `sessão expirada no meio: pausa session_expired sem login` (`await sync()`; cenário `expired-session`; `sync({ sources: ['guri'] })` → `r.guri.authCode === 'session_expired'`, `guriLogins() === 1`, uma notificação com título `Sessão do GURI expirou`); 455 tira `credentials: CRED` da chamada direta; 460 fica. Teste novo: `GURI sem sessão pausa session_expired sem login` (`sync({ sources: ['guri'] }, { login: [] })` → `r.guri.authCode === 'session_expired'`, `guriLogins() === 0`). Os demais testes do arquivo ficam como estão. |
| `packages/core/src/moodle/submission.test.ts` | Teste novo: sessão morta no servidor durante `submitFile` sai como `SessionExpired`, não como `SubmissionError('step_failed')`. |
| `packages/core/src/domain/notification-rules.test.ts` (ou o arquivo que já testa `syncErrorNotification`) | Os três títulos e corpos da seção 5.4. |

### 9.2 Servidor

| Arquivo | Ação |
|---|---|
| `apps/server/src/app.test.ts` | Em todo o arquivo, `ctx.credentials` vira `ctx.sessions` (inclusive a linha 134, que continua esperando `null`). Destino de cada teste do bloco "sessão" (linhas 248-433): 249 fica, e passa a conferir `sources` ok/ok, `ctx.sessions.load()` com `moodle` e `guri` não nulos e `JSON.stringify(ctx.sessions.load())` sem `senha-teste`; 259 fica, com a asserção `toEqual({ authenticated: false, authProblem: { moodle: null, guri: null } })` (sem `keyring`); 264 fica (`ctx.sessions.load()` nulo); 272 vira `login_unexpected do Moodle com o GURI ok responde 200 com sources.moodle 'unavailable' e authProblem.moodle 'session_expired'`; 279 vira `as duas fontes inalcançáveis respondem 502 unipampa_unreachable` (`ctx.db.close(); await build({ moodleBaseUrl: 'http://127.0.0.1:1/moodle', guriBaseUrl: 'http://127.0.0.1:1/guri/' })`; 502 `{error:'unipampa_unreachable'}`; `ctx.sessions.load()` nulo; timeout do teste 60000); 287 fica e passa a conferir também `moodleLogouts === 1` e `guriLogouts === 1`; 307 fica; 315 fica com o espião em `ctx.sessions.clear` e a ordem esperada `['lock', 'clear-cookies', 'close', 'clear-credential(arquivos:nenhum)', 'clear-cookies', 'unlock(authProblem:null,db:novo)']` (o primeiro `clear-cookies` vem do `logout()` do Moodle, o segundo da limpeza que já existia); 356, 373, 383, 395 e 412 ficam, com `ctx.sessions`; 402 vira `POST bem-sucedido com as duas fontes ok zera as duas pausas` (`ctx.authProblem = { moodle: 'session_expired', guri: 'captcha_required' }` e `saveAuthProblem(ctx)`; login; `ctx.authProblem` igual a `{ moodle: null, guri: null }`; `meta auth_problem_moodle` e `auth_problem_guri` iguais a `''`); 419 e 428 ficam. Testes novos no bloco: `guri-down responde 200 com guri 'unavailable' e authProblem.guri 'session_expired'`; `moodle-down com o GURI ok responde 200 com moodle 'unavailable'`; `captcha responde 200 com guri 'captcha_required' e authProblem.guri 'captcha_required'`; `POST /api/session/logout responde 204, chama os dois logouts, apaga as sessões e mantém a base` (`moodleLogouts` e `guriLogouts` iguais a 1, `ctx.sessions.load()` nulo, `GET /api/session` com `authenticated:false`, `meta.username` presente); `GET /api/session não tem o campo keyring`. Bloco "chaveiro" (linhas 435-580): os mesmos casos, com `ctx.sessions` e um `UnipampaSessions` (`{ username: '0000000000', moodle: '[]', guri: null, savedAt: 0 }`) no lugar da credencial. Nenhuma asserção lê `keyring` da resposta de `/api/session`: a linha 457 passa a esperar `JSON.parse(saved)` com `username === '0000000000'`, `typeof moodle === 'string'`, `typeof guri === 'string'` e sem a chave `password`; a linha 458 é removida (a 455 já confere `ctx.sessions.keyring === 'available'`); a linha 473 passa a `toMatchObject({ authenticated: true })`, e a asserção de `ctx.sessions.mode === 'memory'` fica. |
| `apps/server/src/sync.test.ts` | Infraestrutura: `build` (linhas 216-227) passa a ser `build(over: Partial<Config> = {}, entryFactory?: EntryFactory)` e repassa `entryFactory` a `createContext`; quando `entryFactory` é passado, passa também `googleEntryFactory: fakeGoogleEntries()` (função copiada de `app.test.ts:70-77`). Função nova no arquivo: `sharedEntry()` devolve um `EntryFactory` cujas entradas leem e gravam a mesma variável (`getPassword` devolve o valor, `setPassword` grava, `deletePassword` zera e devolve se havia valor); os testes de reinício chamam `build({ credentials: 'keyring' }, entry)` duas vezes com o mesmo `entry = sharedEntry()`. Bloco `Scheduler` (linhas 14-…): remover os testes das linhas 126 (`retomada do GURI…`) e 148 (`a pendência é descartada…`); os demais ficam. Bloco `rotas de sincronização`: o teste da linha 313 vira `POST /api/sync/resume responde 404`; o da linha 257 continua. Bloco `pausa por fonte` (linhas 325-415): `pauseMoodle` passa a ser, nesta ordem: `ctx.db.close(); await build({ manualSyncMinIntervalMs: 0 });`, `expect((await login()).status).toBe(200)`, `await ctx.scheduler.idle()`, `await scenario('expired-session')`, `expect((await manualSync()).status).toBe(202)`, `await ctx.scheduler.idle()`. O teste da linha 337 vira `sessão expirada: aviso sync_error e nenhuma tentativa de login nos 3 ciclos seguintes`, com as asserções de hoje trocando `invalid_credentials` por `session_expired` (inclusive `authProblem.guri`, porque o cenário expira as duas fontes) e `sync_runs` do Moodle com 2 linhas. O da linha 359 fica, com o novo `pauseMoodle`. O da linha 367 vira `novo POST de sessão limpa a pausa session_expired e dispara uma execução` (`pauseMoodle`; `__reset`; login 200; `authProblem.moodle` nulo; execução termina com `lastRun.moodle.ok === true`). O da linha 379 vira `login durante uma execução: a execução é abortada e não regrava a pausa nem as sessões`: `ctx.db.close(); await build({ manualSyncMinIntervalMs: 0 });` login 200; `await ctx.scheduler.idle()`; `await scenario('slow')`; `POST /api/sync` 202; espera 300 ms; `ctx.scheduler.running === true`; `__reset`; `const t = Math.floor(Date.now() / 1000)`; login 200; `await ctx.scheduler.idle()`; `ctx.authProblem` igual a `{ moodle: null, guri: null }`, `meta auth_problem_moodle === ''`, nenhuma notificação `sync_error`, `ctx.sessions.load().savedAt >= t`. O da linha 398 vira `pausa persistida: session_expired em meta.auth_problem_guri sobrevive ao reinício sem login no GURI`: `const entry = sharedEntry(); ctx.db.close(); await build({ credentials: 'keyring' }, entry);` login 200; `await ctx.scheduler.idle()`; `setMeta(ctx.db, 'auth_problem_guri', 'session_expired')`; `ctx.db.close(); await build({ credentials: 'keyring' }, entry);` `ctx.authProblem.guri === 'session_expired'`; `ctx.sessions.load()` não nulo; o resto como hoje (timers falsos, `FIRST_RUN_DELAY_MS`, `guriLoginPosts` inalterado), mais `lastRun.moodle.ok === true` para provar que a execução rodou. Bloco `captcha do GURI (F2.3)` (linhas 417-462): removido inteiro. Bloco `Sair durante uma sincronização` (linha 465): as linhas 467-472 viram, nesta ordem: `ctx.db.close(); await build({ manualSyncMinIntervalMs: 0 });`, `expect((await login()).status).toBe(200)`, `await ctx.scheduler.idle()`, `await scenario('slow')`. As linhas 473-491 ficam iguais (o `DELETE` agora também faz os dois logouts remotos, lentos no cenário; o teste ganha timeout de 30000). A linha 492 vira: `await fetch(`${mock.url}/__reset`, { method: 'POST' })`, `expect((await login()).status).toBe(200)`, `await ctx.scheduler.idle()`; a linha 493 (`manual()` igual a `'started'`) fica. Testes novos: `reinício do contexto com sessões salvas sincroniza as duas fontes sem POST de login` (`entry = sharedEntry()`; `build({ credentials: 'keyring' }, entry)`; login; idle; anota `moodleLoginPosts` e `guriLoginPosts`; `ctx.db.close()`; `build({ credentials: 'keyring' }, entry)`; `ctx.scheduler.trigger('auto')`; idle; os dois contadores inalterados e `lastRun` ok nas duas fontes); `persistSessions grava null para a fonte que pausou com session_expired` (depois de `pauseMoodle`, `ctx.sessions.load().moodle === null`). |
| `apps/server/src/routes/assignments.test.ts` | Teste novo: com `expired-session` no mock, `GET /api/assignments/5011/submission-form` → 401 `{error:'session_expired', source:'moodle'}` e `ctx.authProblem.moodle === 'session_expired'`. |
| `apps/server/src/file-vault.test.ts` | Os testes das linhas 201-230 passam a guardar `UnipampaSessions` e a conferir que `unipampa-sessions.enc` não contém o texto dos cookies em claro. Teste novo: `unipampa.enc` antigo é sobrescrito e apagado no `createContext` e o log tem `legacy_password_removed`. |
| `apps/server/src/no-password.test.ts` (novo) | Contexto em modo `file` com cofre e chave temporários: login, `trigger('auto')`, espera, `POST /api/session/logout`, novo login. Depois, para cada arquivo sob o `dataDir` (recursivo, inclusive `-wal` e `-shm`), os bytes não contêm `senha-teste` em UTF-8, nem em Latin-1, nem `Buffer.from('senha-teste').toString('base64')`. |
| `apps/server/src/moodle-proxy.test.ts` | `build` (linhas 116-130) passa a ser `build(over: Partial<Config> = {}, opts: { moodleLogin: boolean } = { moodleLogin: true })`. A linha 127 é trocada por: `await ctx.guri.login('0000000000', 'senha-teste');`, `if (opts.moodleLogin) await ctx.moodle.login('0000000000', 'senha-teste');` e `ctx.sessions.save({ username: '0000000000', moodle: opts.moodleLogin ? await ctx.moodle.http.exportCookies() : null, guri: await ctx.guri.http.exportCookies(), savedAt: 0 });`. Os testes das linhas 161, 173 e 182 usam `build(...)` como hoje (o login do Moodle passa pelo proxy quando há proxy, e `agents.created` continua 1 no 182). Os das linhas 211 e 224 usam `build({ ... }, { moodleLogin: false })`: o `restore()` do Moodle falha por rede e o resultado continua `{ ok: 0, error_code: 'network' }`, e no 211 o log continua com exatamente um `moodle_proxy_error`. |
| `apps/server/src/ru-menu.test.ts` | A linha 135 troca `ctx.credentials` por `ctx.sessions`. O teste das linhas 270-282 não muda. |
| `apps/server/scripts/smoke-output.test.ts` | Helper novo no arquivo: `mockSessions()` faz login em um `MoodleClient` e um `GuriClient` contra o mock e devolve `{ username: '0000000000', moodle: await m.http.exportCookies(), guri: await g.http.exportCookies(), savedAt: 0 }`. Linha 8: a allowlist troca `moodle.login`/`guri.login` por `moodle.session`/`guri.session`. Linha 78 vira `sem sessões imprime "Sem sessão salva. Entre no app primeiro." e sai com 2`. Linhas 82 e 118: `credential` vira `sessions: await mockSessions()`, asserções iguais com as chaves novas. Linha 132 vira `sem sessão do GURI: guri.session=fail, sem chaves do GURI, sai com 1` (`sessions` com `guri: null`). Linha 141: igual, com `sessions`. Linha 163: igual, com `sessions` com `guri: null`. Linha 178 vira `sessão do Moodle morta imprime moodle.session=fail e sai com código diferente de 0` (`mockSessions()`, depois cenário `expired-session` no mock, depois `runSmoke`). |
| `apps/server/scripts/smoke-submission-form.test.ts` | Linha 217 vira `só GETs: nenhuma escrita e nenhum POST de login` (com `sessions` de um login feito antes no teste; `moodleLoginPosts` igual ao valor depois desse login, `writes === 0`). Linha 274 vira `sessão morta: moodle.session=fail, sai com 1, nenhuma página da tarefa lida` (cenário `expired-session` antes de `runSubmissionFormSmoke`). Linha 281 vira `sem sessões: mensagem "Sem sessão salva. Entre no app primeiro." e sai com 2, sem nenhuma requisição`. As demais ficam. |

### 9.3 E2E

`apps/web/e2e/support/fixture.ts` não muda de forma: `loginViaApi` continua postando `TEST_USER`, e o `beforeEach` continua `reset` → `DELETE /api/session` → login → `waitSyncIdle`. O mock agora conta o login do GURI, que já acontecia no sync.

| Spec | Mudança e asserções |
|---|---|
| `login.spec.ts` | Teste da linha 44: a nota passa a conter `Sua senha não é guardada: ela só é usada agora, para entrar no Moodle e no GURI.`. Teste novo `login com o GURI fora mostra o aviso e Continuar leva a /app`: `expect((await logoutViaApi()).status).toBe(204)`, `mockScenario('guri-down')`, `open('/login')`, preenche matrícula e senha, envia, espera `[data-login-partial]`, `text('[data-login-partial-text]')` contém `Entrei no Moodle, mas o GURI não respondeu.`, clica `[data-login-continue]`, espera `[data-sync-pill]`, `pathname()` é `/app`, espera `[data-shell-banner="expired-guri"]`. Teste novo `login com o Moodle fora mostra o aviso`: `expect((await logoutViaApi()).status).toBe(204)`, `mockScenario('moodle-down')`, mesmo fluxo, `text('[data-login-partial-text]')` contém `Entrei no GURI, mas o Moodle não respondeu.` e, depois de `Continuar`, existe `[data-shell-banner="expired-moodle"]`. Teste novo `senha errada mostra Matrícula ou senha incorretas.` já existe (linha 32) e continua. |
| `home.spec.ts` (linha 168) | O teste vira `cenário expired-session: aviso de sessão expirada, "Entrar de novo" leva a /login?reauth=1 e o novo login limpa o aviso`: `mockScenario('expired-session')`, `syncNow()`, `openHome()`, espera `[data-shell-banner="expired-moodle"]`, texto contém `Sua sessão do Moodle expirou. Entre de novo para voltar a sincronizar.`; o resto (clique, `/login?reauth=1`, matrícula preenchida, reset do mock, login, banner some) igual ao atual. |
| `attendance.spec.ts` (linha 74) | O teste vira `captcha no login: aviso no painel e banner com Entrar de novo`: `mockScenario('captcha')`, `open('/login?reauth=1')`, preenche a senha, envia, espera `[data-login-partial]` com `Entrei no Moodle, mas o GURI pediu captcha.`, clica `[data-login-continue]`, espera `[data-shell-banner="captcha-guri"]`, texto contém `O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.`, o botão do banner tem o texto `Entrar de novo`. |
| `settings.spec.ts` | Teste novo `"Sair" leva a /login e mantém os dados`: em `/app/configuracoes`, clica `[data-sign-out-keep]`, espera `#login-matricula`, `GET /api/session` (via `fetch` da fixture) tem `authenticated:false`, depois `loginViaApi()` e `open('/app/cadeiras')` mostra `[data-course-card="m101"]` sem esperar novo sync. O teste da linha 14 continua, e o texto do diálogo é conferido com `Isso apaga tudo o que o faculdoug guardou`. |
| `submission.spec.ts` | Teste novo `sessão expirada no envio: re-login no diálogo e o envio continua com o mesmo arquivo`: `mockScenario('submission')`, abre a entrega da tarefa 5011, escolhe `trabalho.pdf`, avança até `[data-submission-send]`; antes de clicar, `POST http://127.0.0.1:4400/__scenario {name:'expired-session'}` e logo depois `POST /__scenario {name:'submission'}` (o primeiro limpa as sessões, o segundo volta ao cenário da entrega sem recriar sessões); clica `[data-submission-send]`, espera `[data-submission-reauth]`, `text('[data-submission-reauth-username]')` é `0000000000`, preenche `[data-submission-reauth-password]` com `senha-teste`, clica `[data-submission-reauth-submit]`, espera `[data-submission-result]`, `text('[data-submission-result-files]')` contém `trabalho.pdf`. |
| `journey.spec.ts` (linhas 171-174) | Sem mudança de passos. |

## 10. Documentação

### 10.1 Guia

`docs/guia-de-configuracao.md`:

- A seção `## Onde fica a sua senha` (linhas 120-140) é renomeada para `## O que fica guardado` e o texto passa a ser exatamente:

```markdown
## O que fica guardado

**A sua senha não é guardada.** Ela é usada só no momento em que você entra, para abrir uma sessão no
Moodle e no GURI, e é descartada logo depois. Nunca vai para arquivo, banco, log ou variável de
ambiente.

O que fica guardado são essas sessões (os cookies do Moodle e do GURI), na entrada `unipampa-sessions`
do chaveiro do sistema operacional (serviço `faculdoug`). Com `FACULDOUG_CREDENTIALS=file` (o modo da
VPS, veja "Rodar numa VPS (opcional)"), elas ficam num arquivo cifrado com AES-256-GCM, com a chave
guardada fora do diretório de dados. As sessões expiram sozinhas depois de algumas horas sem uso; a
sincronização a cada 30 minutos as mantém ativas. Quando uma expira, o faculdoug avisa no sino e no topo
da tela e pede que você entre de novo.

A conta Google usa mais duas entradas no mesmo serviço `faculdoug`: `google-client` (ID e segredo do
seu cliente OAuth) e `google-token` (o token de atualização da sua conta). O token de acesso fica só
na memória. O chaveiro é do usuário do sistema, não da cópia do repositório: duas cópias do faculdoug
na mesma máquina compartilham essas entradas.

Se o chaveiro não estiver disponível (por exemplo, Linux sem Secret Service), as sessões ficam só na
memória do processo, e o app pede login de novo sempre que o faculdoug iniciar. A conta Google, nesse
caso, é desconectada quando o faculdoug fecha.

**Risco residual:** a API local exige os headers `X-Faculdoug` e `Origin`, o que barra páginas
abertas no navegador, mas não outro programa rodando no mesmo computador. Use o faculdoug num
computador de uso pessoal; numa máquina compartilhada, outro usuário local poderia consultar a API.
Na VPS, qualquer dispositivo da sua rede Tailscale acessa o app, que não tem login próprio.
```

- As linhas 117-118 (`O botão "Sair e apagar dados"…`) passam a ser: `O botão "Sair", em Configurações, encerra as sessões do Moodle e do GURI e mantém os dados. "Sair e apagar dados" apaga o banco, as sessões e as entradas Google do chaveiro (\`google-client\` e \`google-token\`).`
- Linhas 213-215: `ficam num arquivo cifrado` passa a se referir a "as sessões da Unipampa e a conta Google". Texto exato da frase: `Com ela, as sessões da Unipampa e a conta Google ficam num arquivo cifrado, e não no chaveiro, que a VM não tem.`
- Linha 262: `contém a senha nem os tokens do Google, que ficam no cofre cifrado.` vira `contém as sessões nem os tokens do Google, que ficam no cofre cifrado.`
- Linhas 279-280: `a senha e a conta Google não vão junto com o banco.` vira `as sessões e a conta Google não vão junto com o banco.`
- Toda menção a `Onde fica a sua senha` em outras seções vira `O que fica guardado`.

### 10.2 `scripts/guia.test.ts`

- Linhas 26-36: o nome da seção vira `## O que fica guardado` (variável `password` renomeada para `stored`; descrições dos `it` trocam "Onde fica a sua senha" por "O que fica guardado").
- Linhas 45-49 viram:

```ts
it('o risco residual cita a rede Tailscale, e a senha não é guardada', () => {
  expect(flat(stored)).toContain('Na VPS, qualquer dispositivo da sua rede Tailscale acessa o app, que não tem login próprio.');
  expect(flat(stored)).toContain('Com `FACULDOUG_CREDENTIALS=file`');
  expect(flat(stored)).toContain('**A sua senha não é guardada.**');
  expect(flat(stored)).toContain('Nunca vai para arquivo, banco, log ou variável de ambiente.');
});
```

### 10.3 Outros

- `docs/design-system.md:199-201` passam a ser exatamente:

```markdown
- sessão expirada ou senha recusada no Moodle ou no GURI, com o botão "Entrar de novo" (leva a `/login?reauth=1`);
- captcha pedido pelo GURI, com o botão "Entrar de novo";
- avisos da integração Google.
```

- `README.md:43`: `onde ficam os seus dados e a sua senha` vira `onde ficam os seus dados e o que fica guardado`.
- `docs/arquitetura.md`:
  - a seção `## 6. Credenciais hoje` (linhas 269-280) é substituída por:

```markdown
## 6. Sessões da Unipampa

- A senha da Unipampa existe só durante `POST /api/session` (`routes/session.ts`), numa variável local. O login entra no Moodle e no GURI em paralelo e é aceito quando o Moodle não recusa a senha e pelo menos uma fonte responde.
- `credentials.ts`: `SessionStore` guarda `UnipampaSessions` (`username`, os cookies do Moodle e do GURI no formato compacto de `HttpClient.exportCookies()` e `savedAt`) na entrada `unipampa-sessions`. Modo `keyring`: chaveiro do sistema (serviço `faculdoug`). Modo `file`: `<dataDir>/credentials/unipampa-sessions.enc`, com o cofre de `file-vault.ts` (AES-256-GCM, prefixo `v1:`, chave em `FACULDOUG_CREDENTIALS_KEY_FILE`). Modo `memory`: só no processo.
- `context.ts`: `restoreSessions` devolve os cookies aos clientes na inicialização; `persistSessions` regrava as sessões depois de cada sincronização não abortada.
- Não há login em segundo plano. Sessão recusada pelo servidor pausa a fonte com `session_expired` até um novo login aceito para ela; falha de transporte vira `network` e não pausa.
- `POST /api/session/logout` encerra as sessões nos dois sistemas e mantém os dados; `DELETE /api/session` apaga tudo.
- A senha guardada por versões antigas (`unipampa`) é apagada na inicialização (`removeLegacyPassword`).
```

  - a linha 38 do diagrama: `CredentialStore (chaveiro/cofre/memória)` vira `SessionStore (chaveiro/cofre/memória)`.
  - a linha 174 passa a ser ``| `sync.ts` | `GET /sync/status`, `POST /sync` |``;
  - na linha 204, `CredentialStore` vira `SessionStore`;
  - na linha 218, `com as credenciais atuais` vira `com as sessões salvas`;
  - a linha 225 passa a ser `- Login novo aceito para a fonte limpa a pausa dela.`;
  - as linhas 222 e 224 passam a ser exatamente:

```markdown
- Códigos: `invalid_credentials`, `captcha_required` e `session_expired`, por fonte (`moodle`, `guri`).
- Fonte pausada é pulada até um login novo aceito para ela.
```
  - acrescentar ao fim do arquivo uma linha: `A arquitetura multiusuário substituirá as seções 5.4, 6 e 10 quando a change correspondente for concluída.`
- `.claude/PROJECT-PROFILE.md:26`: `com credencial lida do chaveiro do sistema` vira `com as sessões salvas pelo app (sem senha)`.
- `openspec/project.md:39` (a linha que fala da senha): passa a ser `- A senha da Unipampa nunca é guardada: existe só durante o login, em memória. O servidor guarda só as sessões, no chaveiro do sistema ou, na VPS, no cofre cifrado em arquivo.`

## 11. Operação (verificação real, S.O)

Feita pelo auditor com o operador, depois do deploy automático da release:

1. `journalctl -u faculdoug --since "<hora do deploy>"` mostra `legacy_password_removed` uma vez.
2. `sudo ls /var/lib/faculdoug/credentials/` não lista `unipampa.enc`.
3. O operador abre o app: `GET /api/session` responde `authenticated:false`; ele entra com matrícula e senha; o painel não mostra aviso parcial (as duas fontes `ok`).
4. Depois do sync disparado pelo login, `journalctl` tem `sync_finished` com `moodle: ok` e `guri: ok`.
5. `sudo systemctl restart faculdoug`; sem novo login, o próximo sync (até 5 s depois) termina com `moodle: ok` e `guri: ok`, e o log de acesso não mostra `POST /api/session`.
6. Durante 24 h, `journalctl -u faculdoug | grep -c session_expired` é registrado; uma ocorrência só é aceita com causa identificada (iPhone fora do ar por mais de 4 h, logout, troca de senha).

## 12. Riscos

| Risco | Mitigação |
|---|---|
| iPhone (proxy do Moodle) fora do ar por mais de 4 h | A sessão do Moodle expira e pede login; o GURI segue |
| GURI muda a política de sessão | Pausa `session_expired` com aviso; a frequência aparece no log |
| Logout do GURI não invalida a sessão no servidor | O cookie local é apagado; a sessão remota expira sozinha |
| Aviso de login parcial some se a aba ficar 30 s fora de foco (o refetch da sessão redireciona para `/app`) | Aceito: o banner do shell continua mostrando a fonte fora do ar |
