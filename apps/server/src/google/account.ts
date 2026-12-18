// Conta Google de um aluno (design §10 da change add-multi-user-sessions): cliente OAuth Web global, token no cofre do
// aluno, conexão de um clique pelo retorno `/api/google/callback`, sincronização, desconexão e status.
import {
  createGoogleHttp,
  createLock,
  createPkce,
  deleteGoogleData,
  exchangeCode,
  getChatMarkRead,
  getMeta,
  GOOGLE_AUTH_PROBLEM_KEY,
  GoogleClient,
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
import type { PushDispatcher } from '../push/dispatcher';
import { userAgent, type Config } from '../config';
import { Scheduler } from '../scheduler';
import type { Semaphore } from '../semaphore';
import type { GoogleClientSecret, GoogleTokenRecord, JsonSlot } from './credentials';
import { errorForLog } from '../security';

const BLOCKED_ERRORS = new Set(['admin_policy_enforced', 'org_internal']);

/** O que a conta Google precisa do resto do servidor: o banco do aluno e o logger. */
export interface GoogleHost {
  readonly db: DbAdapter;
  readonly logger: Logger;
  /** Despachante de push do aluno (add-push-notifications §4.2), chamado no fim de cada sincronização. */
  readonly push: PushDispatcher | null;
}

export type ConnectResult = 'conectado' | 'cancelado' | 'bloqueado' | 'erro';

/** Validade de um fluxo de conexão em andamento (design §10.2). */
const CONNECT_TTL_MS = 600_000;

export interface GoogleAccountOptions {
  config: Pick<Config, 'googleBaseUrl' | 'googleSyncIntervalMs'>;
  host: GoogleHost;
  /** Cliente OAuth Web do servidor, compartilhado por todos os alunos (design §10.1). */
  client: JsonSlot<GoogleClientSecret>;
  /** Token do aluno, no cofre dele. */
  token: JsonSlot<GoogleTokenRecord>;
  /** Vagas globais de sincronização Google (design §6.6). */
  slot: Semaphore;
  /** Só para testes: troca os HttpClients (ex.: sem throttle). */
  http?: GoogleHttp;
  /** Só para testes: troca o executor da sincronização. */
  syncRunner?: (signal: AbortSignal) => Promise<void>;
}

export class GoogleAccount {
  readonly client: JsonSlot<GoogleClientSecret>;
  readonly token: JsonSlot<GoogleTokenRecord>;
  readonly endpoints: GoogleEndpoints;
  readonly http: GoogleHttp;
  readonly scheduler: Scheduler;
  /** Pausa por `invalid_grant` (espelho de `meta.google_auth_problem`). */
  problem: 'reconnect_required' | null = null;
  private clientCache: { key: string; client: GoogleClient } | null = null;
  private pending: { state: string; verifier: string; redirectUri: string; generation: number; expiresAt: number } | null = null;
  /** Serializa conectar, adotar o token, desconectar e apagar (design §5.2 e §5.5). */
  private readonly lock = createLock();
  /** Muda a cada novo fluxo, desconexão ou exclusão: retorno de uma geração antiga não grava. */
  private generation = 0;
  private readonly host: GoogleHost;

  constructor(private readonly opts: GoogleAccountOptions) {
    this.host = opts.host;
    this.client = opts.client;
    this.token = opts.token;
    this.endpoints = googleEndpoints(opts.config.googleBaseUrl || undefined);
    this.http = opts.http ?? createGoogleHttp(userAgent());
    const runner = opts.syncRunner ?? ((signal: AbortSignal) => this.sync(signal));
    this.scheduler = new Scheduler({
      runner: ({ signal }) => runner(signal),
      hasCredential: () => this.canSync,
      manualMinIntervalMs: 0,
      intervalMs: opts.config.googleSyncIntervalMs,
      onError: (err) => this.host.logger.error({ err: errorForLog(err) }, 'erro na sincronização Google'),
    });
  }

  /** Lê a pausa guardada no banco (no início e depois de reabrir o banco). */
  async loadProblem(): Promise<void> {
    this.problem = (await getMeta(this.host.db, GOOGLE_AUTH_PROBLEM_KEY)) === 'reconnect_required' ? 'reconnect_required' : null;
  }

  get connected(): boolean {
    return this.token.load() !== null;
  }

  /** Há cliente e token, e o Google não está pausado. */
  get canSync(): boolean {
    return this.client.load() !== null && this.connected && this.problem === null;
  }

  private googleClient(secret: GoogleClientSecret, token: GoogleTokenRecord): GoogleClient {
    // O `client_secret` entra na chave: a troca do cliente pelo admin chega aos alunos (design §10.1).
    const key = `${secret.clientId}\n${secret.clientSecret}\n${token.refreshToken}`;
    if (this.clientCache?.key !== key) {
      this.clientCache = { key, client: new GoogleClient({ ...secret, refreshToken: token.refreshToken, http: this.http, endpoints: this.endpoints }) };
    }
    return this.clientCache.client;
  }

  /** Funcionalidade implementada e concedida na conexão atual (design §5.3). */
  hasFeature(feature: GoogleFeature): boolean {
    const token = this.token.load();
    return token !== null && IMPLEMENTED_FEATURES.includes(feature) && grantedFeatures(token.scopes).includes(feature);
  }

  /** Cliente das APIs para as rotas de leitura e envio; `null` sem cliente OAuth ou sem conta. */
  apiClient(): GoogleClient | null {
    const secret = this.client.load();
    const token = this.token.load();
    return secret && token ? this.googleClient(secret, token) : null;
  }

  /** E-mail da conta conectada (remetente do envio e `gmailUrl`). */
  get email(): string | null {
    return this.token.load()?.email ?? null;
  }

  /** Uma execução de `runGoogleSync` com o estado atual (design §7). Nunca lança erro do Google. */
  async sync(signal: AbortSignal): Promise<void> {
    const secret = this.client.load();
    const token = this.token.load();
    if (!secret || !token || this.problem) return;
    const release = await this.opts.slot.acquire(signal);
    if (release === null) return;
    try {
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
      void this.host.push?.dispatch();
    } finally {
      release();
    }
  }

  // ---- conectar (design §10.2) ----

  /**
   * Serializa as mudanças da conta (conectar, adotar o token, desconectar, apagar) e invalida os retornos em voo: um
   * retorno que termina a troca do código depois disso não grava nada.
   */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    return this.lock(async () => {
      this.generation++;
      return fn();
    });
  }

  /** Novo fluxo (substitui o anterior). `null` sem cliente OAuth. */
  startConnect(redirectUri: string): Promise<string | null> {
    return this.exclusive(async () => {
      const secret = this.client.load();
      if (!secret) return null;
      const { verifier, challenge } = await createPkce();
      const state = randomState();
      this.pending = { state, verifier, redirectUri, generation: this.generation, expiresAt: Date.now() + CONNECT_TTL_MS };
      return buildAuthUrl(this.endpoints, { clientId: secret.clientId, redirectUri, scopes: requestedScopes(), challenge, state });
    });
  }

  /** Retorno do Google; nunca lança. */
  async finishConnect(params: { code: string | null; state: string | null; error: string | null }): Promise<ConnectResult> {
    const fail = (reason: string, result: ConnectResult = 'erro'): ConnectResult => {
      this.host.logger.warn({ event: 'google_connect_failed', reason }, 'conexão Google falhou');
      return result;
    };
    const flow = this.pending;
    // Um GET de outro site, com outro `state`, não cancela o fluxo em andamento.
    if (flow === null || params.state !== flow.state) return fail('state_mismatch');
    this.pending = null;
    if (Date.now() > flow.expiresAt) return fail('state_mismatch');
    if (params.error !== null) {
      if (params.error === 'access_denied') return fail('access_denied', 'cancelado');
      if (BLOCKED_ERRORS.has(params.error)) return fail('blocked', 'bloqueado');
      return fail('callback_error');
    }
    if (!params.code) return fail('missing_code');
    const secret = this.client.load();
    // O admin removeu o cliente no meio do fluxo: sem cliente não há troca, e o motivo do log é o da troca.
    if (!secret) return fail('token_exchange_failed');
    let exchanged: Awaited<ReturnType<typeof exchangeCode>>;
    try {
      exchanged = await exchangeCode(this.http.oauth, this.endpoints, { ...secret, code: params.code, verifier: flow.verifier, redirectUri: flow.redirectUri });
    } catch {
      return fail('token_exchange_failed');
    }
    // Novo fluxo, desconexão ou exclusão enquanto a troca rodava: o token novo é revogado e nada é gravado.
    const adopted = await this.lock(async () => {
      if (flow.generation !== this.generation) return false;
      await this.adopt(exchanged);
      return true;
    }).catch(() => false);
    if (!adopted) {
      await this.revoke(exchanged.refreshToken);
      return fail('adopt_failed');
    }
    this.host.logger.info({ event: 'google_connected' }, 'conta Google conectada');
    this.scheduler.trigger('session');
    return 'conectado';
  }

  /** Adoção do token (dentro de `lock`): revoga o token antigo, troca de conta apaga os dados e grava. */
  private async adopt(t: { refreshToken: string; scopes: string[]; email: string; sub: string }): Promise<void> {
    await this.scheduler.lockAndWait();
    try {
      const previous = this.token.load();
      if (previous) await this.revoke(previous.refreshToken);
      const previousSub = await getMeta(this.host.db, 'google_sub');
      // meta antes do chaveiro: se o banco falhar, o token novo não fica gravado pela metade
      await this.host.db.transaction(async (tx) => {
        if (previousSub !== null && previousSub !== t.sub) await deleteGoogleData(tx);
        await setMeta(tx, 'google_email', t.email);
        await setMeta(tx, 'google_sub', t.sub);
        await tx.run('DELETE FROM meta WHERE key = ?', [GOOGLE_AUTH_PROBLEM_KEY]);
      });
      this.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: t.email, sub: t.sub });
      this.problem = null;
      this.clientCache = null;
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
      const token = this.token.load();
      if (token) await this.revoke(token.refreshToken);
      this.token.clear();
      await this.host.db.transaction((tx) => deleteGoogleData(tx));
      this.problem = null;
      this.clientCache = null;
    } finally {
      this.scheduler.unlock();
    }
  }

  /**
   * Parte Google da exclusão do aluno (design §8.8), chamada dentro de `exclusive` com o agendador Google já travado:
   * revoga como melhor esforço e apaga só `google-token`. O cliente OAuth é do servidor e fica. A falha do cofre sobe.
   */
  async forgetCredentials(): Promise<void> {
    const token = this.token.load();
    if (token) await this.revoke(token.refreshToken);
    this.problem = null;
    this.clientCache = null;
    this.token.clear();
  }

  // ---- status (design §10) ----

  async status(): Promise<GoogleStatus> {
    const token = this.token.load();
    const scopes = token?.scopes ?? [];
    const run = await lastFinishedSyncRun(this.host.db, 'google');
    return {
      client: this.client.load() ? 'present' : 'missing',
      connected: token !== null,
      email: token?.email ?? null,
      problem: this.problem,
      implementedFeatures: [...IMPLEMENTED_FEATURES],
      grantedFeatures: grantedFeatures(scopes),
      missingFeatures: missingFeatures(scopes),
      chatMarkRead: await getChatMarkRead(this.host.db),
      lastRun: run ? toSyncRun(run) : null,
    };
  }
}
