// Conta Google no servidor (design §5 e §7 da change add-google-workspace-integration): cliente OAuth,
// conexão pelo listener efêmero, sincronização, desconexão e status.
import {
  createGoogleHttp,
  createLock,
  createPkce,
  deleteGoogleData,
  exchangeCode,
  getMeta,
  GOOGLE_AUTH_PROBLEM_KEY,
  GoogleClient,
  GoogleOAuthError,
  googleEndpoints,
  grantedFeatures,
  IMPLEMENTED_FEATURES,
  lastFinishedSyncRun,
  missingFeatures,
  randomState,
  requestedScopes,
  revokeToken,
  runGoogleSync,
  setMeta,
  toSyncRun,
  buildAuthUrl,
  type DbAdapter,
  type GoogleEndpoints,
  type GoogleFeature,
  type GoogleHttp,
  type GoogleStatus,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import { userAgent, type Config } from '../config';
import { Scheduler } from '../scheduler';
import { GoogleCredentialStore, type GoogleClientSecret, type GoogleEntryFactory, type GoogleTokenRecord } from './credentials';
import { callbackPage, startLoopback, type CallbackParams, type Loopback, type LoopbackOptions } from './loopback';

/** Textos da aba do callback (design §5.2 passo 6). */
export const CALLBACK_TEXT = {
  ok: 'Conta Google conectada. Pode fechar esta aba e voltar ao FaculDoug.',
  denied: 'Você cancelou a conexão. Pode fechar esta aba.',
  blocked: 'A Unipampa bloqueou este app para a sua conta. Veja a seção Conta Google do guia de configuração.',
  failed: 'Não deu para conectar. Feche esta aba e tente de novo em Configurações.',
} as const;

const BLOCKED_ERRORS = new Set(['admin_policy_enforced', 'org_internal']);

/**
 * Lê o endereço colado: `http:`, host `127.0.0.1` ou `localhost`, caminho `/`, a porta do listener em andamento e
 * `state` ou `error` na query. Fora disso, `null`.
 */
function callbackParamsFrom(raw: string, port: number): CallbackParams | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost')) return null;
  if (url.pathname !== '/' || url.port !== String(port)) return null;
  const params: CallbackParams = { code: url.searchParams.get('code'), state: url.searchParams.get('state'), error: url.searchParams.get('error') };
  return params.state === null && params.error === null ? null : params;
}

/** O que a conta Google precisa do resto do servidor: o banco atual (muda depois de `wipeData`) e o logger. */
export interface GoogleHost {
  readonly db: DbAdapter;
  readonly logger: Logger;
}

export interface GoogleAccountOptions {
  config: Pick<Config, 'credentials' | 'googleBaseUrl' | 'googleSyncIntervalMs' | 'publicOrigin'>;
  host: GoogleHost;
  entryFactory?: GoogleEntryFactory;
  /** Só para testes: troca os HttpClients (ex.: sem throttle). */
  http?: GoogleHttp;
  /** Só para testes: opções do listener (relógio injetado). */
  loopback?: Pick<LoopbackOptions, 'timeoutMs' | 'schedule'>;
  /** Só para testes: troca o executor da sincronização. */
  syncRunner?: (signal: AbortSignal) => Promise<void>;
}

export class GoogleAccount {
  readonly store: GoogleCredentialStore;
  readonly endpoints: GoogleEndpoints;
  readonly http: GoogleHttp;
  readonly scheduler: Scheduler;
  /** Pausa por `invalid_grant` (espelho de `meta.google_auth_problem`). */
  problem: 'reconnect_required' | null = null;
  connectError: string | null = null;
  private connecting: Loopback | null = null;
  private client: { key: string; client: GoogleClient } | null = null;
  /** Serializa conectar, adotar o token, desconectar e apagar (design §5.2 e §5.5). */
  private readonly lock = createLock();
  /** Muda a cada cancelamento, desconexão ou limpeza: callback de uma geração antiga não grava. */
  private generation = 0;
  private readonly host: GoogleHost;

  constructor(private readonly opts: GoogleAccountOptions) {
    this.host = opts.host;
    this.store = new GoogleCredentialStore(opts.config.credentials, opts.entryFactory);
    this.endpoints = googleEndpoints(opts.config.googleBaseUrl || undefined);
    this.http = opts.http ?? createGoogleHttp(userAgent());
    const runner = opts.syncRunner ?? ((signal: AbortSignal) => this.sync(signal));
    this.scheduler = new Scheduler({
      runner: ({ signal }) => runner(signal),
      hasCredential: () => this.canSync,
      manualMinIntervalMs: 0,
      intervalMs: opts.config.googleSyncIntervalMs,
      onError: (err) => this.host.logger.error({ err: { name: (err as Error).name, message: (err as Error).message } }, 'erro na sincronização Google'),
    });
  }

  /** Lê a pausa guardada no banco (no início e depois de reabrir o banco). */
  async loadProblem(): Promise<void> {
    this.problem = (await getMeta(this.host.db, GOOGLE_AUTH_PROBLEM_KEY)) === 'reconnect_required' ? 'reconnect_required' : null;
  }

  get connected(): boolean {
    return this.store.token.load() !== null;
  }

  /** Há cliente e token, e o Google não está pausado. */
  get canSync(): boolean {
    return this.store.client.load() !== null && this.connected && this.problem === null;
  }

  private googleClient(secret: GoogleClientSecret, token: GoogleTokenRecord): GoogleClient {
    const key = `${secret.clientId}\n${token.refreshToken}`;
    if (this.client?.key !== key) {
      this.client = { key, client: new GoogleClient({ ...secret, refreshToken: token.refreshToken, http: this.http, endpoints: this.endpoints }) };
    }
    return this.client.client;
  }

  /** Funcionalidade implementada e concedida na conexão atual (design §5.3). */
  hasFeature(feature: GoogleFeature): boolean {
    const token = this.store.token.load();
    return token !== null && IMPLEMENTED_FEATURES.includes(feature) && grantedFeatures(token.scopes).includes(feature);
  }

  /** Cliente das APIs para as rotas de leitura e envio; `null` sem cliente OAuth ou sem conta. */
  apiClient(): GoogleClient | null {
    const secret = this.store.client.load();
    const token = this.store.token.load();
    return secret && token ? this.googleClient(secret, token) : null;
  }

  /** E-mail da conta conectada (remetente do envio e `gmailUrl`). */
  get email(): string | null {
    return this.store.token.load()?.email ?? null;
  }

  /** Uma execução de `runGoogleSync` com o estado atual (design §7). Nunca lança erro do Google. */
  async sync(signal: AbortSignal): Promise<void> {
    const secret = this.store.client.load();
    const token = this.store.token.load();
    if (!secret || !token || this.problem) return;
    const features = grantedFeatures(token.scopes).filter((f) => IMPLEMENTED_FEATURES.includes(f));
    const r = await runGoogleSync({
      db: this.host.db,
      google: this.googleClient(secret, token),
      photos: this.http.photos,
      now: Math.floor(Date.now() / 1000),
      features,
      signal,
    });
    if (r.aborted) return;
    if (r.reconnectRequired) this.problem = 'reconnect_required';
    this.host.logger.info({ event: 'google_sync_finished', outcome: r.errorCode ?? 'ok', invites: r.invites }, 'sincronização Google terminada');
  }

  // ---- cliente OAuth (design §5.1) ----

  saveClient(secret: GoogleClientSecret): void {
    this.store.client.save(secret);
  }

  // ---- conectar (design §5.2) ----

  get isConnecting(): boolean {
    return this.connecting !== null;
  }

  /**
   * Serializa as mudanças da conta (conectar, adotar o token, desconectar, apagar) e invalida os callbacks
   * em voo: um callback que termina a troca do código depois disso não grava nada.
   */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.lock(async () => {
      this.generation++;
      await this.closeListener();
      return fn();
    });
  }

  /** Abre um listener novo (fechando o anterior) e devolve a URL de autorização. `null` sem cliente. */
  connect(): Promise<string | null> {
    return this.exclusive(async () => {
      const secret = this.store.client.load();
      if (!secret) return null;
      this.connectError = null;
      const generation = this.generation;
      const pkce = await createPkce();
      const state = randomState();
      let listener: Loopback | null = null;
      listener = await startLoopback({
        ...this.opts.loopback,
        onCallback: (params) => this.handleCallback(params, { secret, state, verifier: pkce.verifier, redirectUri: listener!.redirectUri, generation }),
        onTimeout: () => undefined,
      });
      this.connecting = listener;
      void listener.closed.then(() => {
        if (this.connecting === listener) this.connecting = null;
      });
      return buildAuthUrl(this.endpoints, { clientId: secret.clientId, redirectUri: listener.redirectUri, scopes: requestedScopes(), challenge: pkce.challenge, state });
    });
  }

  /**
   * Endereço da página de retorno colado pelo aluno (design §6 da change add-vps-hosting). Sem listener em andamento,
   * `no_connect` sem olhar a URL; depois as regras de `invalid_url`, que deixam a trava livre para colar de novo; por
   * último a entrega, que só resolve quando a conexão terminou. A URL nunca vai para log.
   */
  async deliverCallback(url: string): Promise<'ok' | 'no_connect' | 'invalid_url'> {
    const listener = this.connecting;
    if (listener === null) return 'no_connect';
    const params = callbackParamsFrom(url, listener.port);
    if (params === null) return 'invalid_url';
    return (await listener.deliver(params)) === 'ok' ? 'ok' : 'no_connect';
  }

  /** Fecha o listener em andamento, se houver, e invalida o callback em voo. Não toca em token, cliente nem dados. */
  cancelConnect(): Promise<void> {
    return this.lock(async () => {
      this.generation++;
      await this.closeListener();
    });
  }

  private async closeListener(): Promise<void> {
    const current = this.connecting;
    this.connecting = null;
    await current?.close();
  }

  private async handleCallback(
    params: CallbackParams,
    flow: { secret: GoogleClientSecret; state: string; verifier: string; redirectUri: string; generation: number },
  ): Promise<string> {
    const fail = (code: string, text: string = CALLBACK_TEXT.failed) => {
      // Callback de uma geração já cancelada não mexe no estado atual.
      if (flow.generation === this.generation) this.connectError = code;
      this.host.logger.warn({ event: 'google_connect_failed', code }, 'conexão Google falhou');
      return callbackPage(text);
    };
    if (params.state !== flow.state) return fail('state_mismatch');
    if (params.error !== null) {
      if (params.error === 'access_denied') return fail('access_denied', CALLBACK_TEXT.denied);
      if (BLOCKED_ERRORS.has(params.error)) return fail(params.error, CALLBACK_TEXT.blocked);
      // O `error` vem da URL (inclusive colada, até 4000 caracteres): só um código curto vai para o status e o log.
      return fail(/^[a-z_]{1,64}$/.test(params.error) ? params.error : 'callback_error');
    }
    if (!params.code) return fail('missing_code');
    let exchanged: Awaited<ReturnType<typeof exchangeCode>>;
    try {
      exchanged = await exchangeCode(this.http.oauth, this.endpoints, { ...flow.secret, code: params.code, verifier: flow.verifier, redirectUri: flow.redirectUri });
    } catch (err) {
      return fail(err instanceof GoogleOAuthError ? err.code : 'token_exchange_failed');
    }
    // Cancelado, desconectado ou apagado enquanto a troca rodava: o token novo é revogado e nada é gravado.
    const adopted = await this.lock(async () => {
      if (flow.generation !== this.generation) return false;
      await this.adopt(exchanged);
      return true;
    }).catch(() => null);
    if (adopted === null) {
      await this.revoke(exchanged.refreshToken);
      return fail('adopt_failed');
    }
    if (!adopted) {
      await this.revoke(exchanged.refreshToken);
      return callbackPage(CALLBACK_TEXT.failed);
    }
    this.host.logger.info({ event: 'google_connected' }, 'conta Google conectada');
    this.scheduler.trigger('session');
    return callbackPage(CALLBACK_TEXT.ok);
  }

  /** Passo 5 do callback (dentro de `lock`): revoga o token antigo, troca de conta apaga os dados e grava. */
  private async adopt(t: { refreshToken: string; scopes: string[]; email: string; sub: string }): Promise<void> {
    await this.scheduler.lockAndWait();
    try {
      const previous = this.store.token.load();
      if (previous) await this.revoke(previous.refreshToken);
      const previousSub = await getMeta(this.host.db, 'google_sub');
      // meta antes do chaveiro: se o banco falhar, o token novo não fica gravado pela metade
      await this.host.db.transaction(async (tx) => {
        if (previousSub !== null && previousSub !== t.sub) await deleteGoogleData(tx);
        await setMeta(tx, 'google_email', t.email);
        await setMeta(tx, 'google_sub', t.sub);
        await tx.run('DELETE FROM meta WHERE key = ?', [GOOGLE_AUTH_PROBLEM_KEY]);
      });
      this.store.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: t.email, sub: t.sub });
      this.problem = null;
      this.client = null;
    } finally {
      this.scheduler.unlock();
    }
  }

  private async revoke(refreshToken: string): Promise<void> {
    if (!(await revokeToken(this.http.oauth, this.endpoints, refreshToken))) {
      this.host.logger.warn({ event: 'google_revoke_failed' }, 'revogação do token Google falhou');
    }
  }

  // ---- desconectar (design §5.5) ----

  /** `DELETE /api/google/connection`: trava, revoga, apaga o token e os dados Google, destrava. */
  disconnect(): Promise<void> {
    return this.exclusive(() => this.disconnectLocked());
  }

  private async disconnectLocked(): Promise<void> {
    await this.scheduler.lockAndWait();
    try {
      const token = this.store.token.load();
      if (token) await this.revoke(token.refreshToken);
      this.store.token.clear();
      await this.host.db.transaction((tx) => deleteGoogleData(tx));
      this.problem = null;
      this.client = null;
    } finally {
      this.scheduler.unlock();
    }
  }

  /** `DELETE /api/google/client`: a rotina de desconectar e depois a entrada `google-client`. */
  removeClient(): Promise<void> {
    return this.exclusive(async () => {
      await this.disconnectLocked();
      this.store.client.clear();
    });
  }

  /**
   * Parte Google de `wipeData`, chamada dentro de `exclusive` com o agendador Google já travado (o banco é
   * apagado inteiro pelo chamador): revoga como melhor esforço e apaga `google-token` e `google-client`.
   * Relança a falha real do chaveiro depois de apagar o que der.
   */
  async forgetCredentials(): Promise<void> {
    const token = this.store.token.load();
    if (token) await this.revoke(token.refreshToken);
    this.problem = null;
    this.client = null;
    this.connectError = null;
    let failure: Error | null = null;
    for (const slot of [this.store.token, this.store.client]) {
      try {
        slot.clear();
      } catch (err) {
        failure ??= err instanceof Error ? err : new Error('keyring');
      }
    }
    if (failure) throw failure;
  }

  // ---- status (design §10) ----

  async status(): Promise<GoogleStatus> {
    const token = this.store.token.load();
    const scopes = token?.scopes ?? [];
    const run = await lastFinishedSyncRun(this.host.db, 'google');
    return {
      client: this.store.client.load() ? 'present' : 'missing',
      connected: token !== null,
      email: token?.email ?? null,
      connecting: this.isConnecting,
      connectError: this.connectError,
      connectMode: this.opts.config.publicOrigin !== null ? 'paste' : 'loopback',
      problem: this.problem,
      implementedFeatures: [...IMPLEMENTED_FEATURES],
      grantedFeatures: grantedFeatures(scopes),
      missingFeatures: missingFeatures(scopes),
      keyring: this.store.keyring,
      lastRun: run ? toSyncRun(run) : null,
    };
  }
}
