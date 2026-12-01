// Conta Google no servidor (design §5 e §7 da change add-google-workspace-integration): cliente OAuth,
// conexão pelo listener efêmero, sincronização, desconexão e status.
import {
  createGoogleHttp,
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
  blocked: 'A Unipampa bloqueou este app para a sua conta. Veja a seção Conta Google do README.',
  failed: 'Não deu para conectar. Feche esta aba e tente de novo em Configurações.',
} as const;

const BLOCKED_ERRORS = new Set(['admin_policy_enforced', 'org_internal']);

/** O que a conta Google precisa do resto do servidor: o banco atual (muda depois de `wipeData`) e o logger. */
export interface GoogleHost {
  readonly db: DbAdapter;
  readonly logger: Logger;
}

export interface GoogleAccountOptions {
  config: Pick<Config, 'credentials' | 'googleBaseUrl' | 'googleSyncIntervalMs'>;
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

  /** Uma execução de `runGoogleSync` com o estado atual (design §7). Nunca lança erro do Google. */
  async sync(signal: AbortSignal): Promise<void> {
    const secret = this.store.client.load();
    const token = this.store.token.load();
    if (!secret || !token || this.problem) return;
    const features = grantedFeatures(token.scopes).filter((f) => IMPLEMENTED_FEATURES.includes(f));
    const r = await runGoogleSync({ db: this.host.db, google: this.googleClient(secret, token), now: Math.floor(Date.now() / 1000), features, signal });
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

  /** Abre um listener novo (fechando o anterior) e devolve a URL de autorização. `null` sem cliente. */
  async connect(): Promise<string | null> {
    const secret = this.store.client.load();
    if (!secret) return null;
    await this.cancelConnect();
    this.connectError = null;
    const pkce = await createPkce();
    const state = randomState();
    let listener: Loopback | null = null;
    listener = await startLoopback({
      ...this.opts.loopback,
      onCallback: (params) => this.handleCallback(params, { secret, state, verifier: pkce.verifier, redirectUri: listener!.redirectUri }),
      onTimeout: () => {
        if (this.connecting === listener) this.connecting = null;
      },
    });
    this.connecting = listener;
    void listener.closed.then(() => {
      if (this.connecting === listener) this.connecting = null;
    });
    return buildAuthUrl(this.endpoints, { clientId: secret.clientId, redirectUri: listener.redirectUri, scopes: requestedScopes(), challenge: pkce.challenge, state });
  }

  /** Fecha o listener em andamento, se houver. Não toca em token, cliente nem dados. */
  async cancelConnect(): Promise<void> {
    const current = this.connecting;
    this.connecting = null;
    await current?.close();
  }

  private async handleCallback(
    params: CallbackParams,
    flow: { secret: GoogleClientSecret; state: string; verifier: string; redirectUri: string },
  ): Promise<string> {
    const fail = (code: string, text: string = CALLBACK_TEXT.failed) => {
      this.connectError = code;
      this.host.logger.warn({ event: 'google_connect_failed', code }, 'conexão Google falhou');
      return callbackPage(text);
    };
    if (params.state !== flow.state) return fail('state_mismatch');
    if (params.error !== null) {
      if (params.error === 'access_denied') return fail('access_denied', CALLBACK_TEXT.denied);
      if (BLOCKED_ERRORS.has(params.error)) return fail(params.error, CALLBACK_TEXT.blocked);
      return fail(params.error);
    }
    if (!params.code) return fail('missing_code');
    let exchanged: Awaited<ReturnType<typeof exchangeCode>>;
    try {
      exchanged = await exchangeCode(this.http.oauth, this.endpoints, { ...flow.secret, code: params.code, verifier: flow.verifier, redirectUri: flow.redirectUri });
    } catch (err) {
      return fail(err instanceof GoogleOAuthError ? err.code : 'token_exchange_failed');
    }
    await this.adopt(exchanged);
    this.host.logger.info({ event: 'google_connected' }, 'conta Google conectada');
    return callbackPage(CALLBACK_TEXT.ok);
  }

  /** Passo 5 do callback: revoga o token antigo, troca de conta apaga os dados, grava e sincroniza. */
  private async adopt(t: { refreshToken: string; scopes: string[]; email: string; sub: string }): Promise<void> {
    await this.scheduler.lockAndWait();
    try {
      const previous = this.store.token.load();
      if (previous) await this.revoke(previous.refreshToken);
      const previousSub = await getMeta(this.host.db, 'google_sub');
      if (previousSub !== null && previousSub !== t.sub) await this.host.db.transaction((tx) => deleteGoogleData(tx));
      this.store.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: t.email, sub: t.sub });
      await setMeta(this.host.db, 'google_email', t.email);
      await setMeta(this.host.db, 'google_sub', t.sub);
      await this.host.db.run('DELETE FROM meta WHERE key = ?', [GOOGLE_AUTH_PROBLEM_KEY]);
      this.problem = null;
      this.client = null;
    } finally {
      this.scheduler.unlock();
    }
    this.scheduler.trigger('session');
  }

  private async revoke(refreshToken: string): Promise<void> {
    if (!(await revokeToken(this.http.oauth, this.endpoints, refreshToken))) {
      this.host.logger.warn({ event: 'google_revoke_failed' }, 'revogação do token Google falhou');
    }
  }

  // ---- desconectar (design §5.5) ----

  /** `DELETE /api/google/connection`: trava, revoga, apaga o token e os dados Google, destrava. */
  async disconnect(): Promise<void> {
    await this.cancelConnect();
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
  async removeClient(): Promise<void> {
    await this.disconnect();
    this.store.client.clear();
  }

  /**
   * Parte Google de `wipeData` (o banco é apagado inteiro pelo chamador, com o agendador já travado):
   * revoga como melhor esforço e apaga `google-token` e `google-client`. Relança a falha real do chaveiro
   * depois de apagar o que der.
   */
  async wipeCredentials(): Promise<void> {
    await this.cancelConnect();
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
      problem: this.problem,
      implementedFeatures: [...IMPLEMENTED_FEATURES],
      grantedFeatures: grantedFeatures(scopes),
      missingFeatures: missingFeatures(scopes),
      keyring: this.store.keyring,
      lastRun: run ? toSyncRun(run) : null,
    };
  }
}
