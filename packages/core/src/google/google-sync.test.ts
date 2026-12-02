import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { connectMockGoogle } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import { getMeta } from '../db/repositories/meta';
import { lastFinishedSyncRun, lastSyncRun } from '../db/repositories/sync-runs';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { googleEndpoints } from './oauth';
import { googleErrorCode, runGoogleSync } from './sync';

let mock: RunningMock;
let db: NodeDb;
const control = createFetchHttpClient({ userAgent: 'test' });
const NOW = Math.floor(Date.now() / 1000);

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
  db = openNodeDb(':memory:');
  await runMigrations(db);
});

const scenario = (name: string) =>
  control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

async function client(http: HttpClient = createFetchHttpClient({ userAgent: 'test' }), base = `${mock.url}/google`) {
  const { refreshToken } = await connectMockGoogle(mock.url);
  return new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: singleGoogleHttp(http),
    endpoints: googleEndpoints(base),
    sleep: () => Promise.resolve(),
  });
}

const count = async (sql: string) => (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`))!.n;

describe('runGoogleSync', () => {
  it('agenda concedida: grava uma linha google ok, o retrato e last_google_sync_at', async () => {
    const r = await runGoogleSync({ db, google: await client(), now: NOW, features: ['agenda'] });
    expect(r).toEqual({ aborted: false, ok: true, errorCode: null, reconnectRequired: false, invites: 0 });
    expect(await lastFinishedSyncRun(db, 'google')).toMatchObject({ source: 'google', ok: 1, error_code: null, started_at: NOW });
    expect(await count('sync_runs')).toBe(1);
    expect(await count('google_events')).toBe(4);
    expect(await getMeta(db, 'last_google_sync_at')).toBe(String(NOW));
  });

  it('sem a agenda concedida não chama a API da Agenda', async () => {
    const r = await runGoogleSync({ db, google: await client(), now: NOW, features: [] });
    expect(r.ok).toBe(true);
    expect(mock.state.google.requests).toEqual([]);
    expect(await count('google_events')).toBe(0);
  });

  it('convite novo na segunda execução conta em invites', async () => {
    const google = await client();
    await runGoogleSync({ db, google, now: NOW, features: ['agenda'] });
    await scenario('google-new-invite');
    expect((await runGoogleSync({ db, google, now: NOW + 300, features: ['agenda'] })).invites).toBe(1);
  });

  it('google-revoked: pausa com reconnect_required, sync_error uma vez no dia e dados mantidos', async () => {
    const google = await client();
    await runGoogleSync({ db, google, now: NOW, features: ['agenda'] });
    await scenario('google-revoked');
    const r = await runGoogleSync({ db, google, now: NOW + 300, features: ['agenda'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'reconnect_required', reconnectRequired: true });
    expect(await getMeta(db, 'google_auth_problem')).toBe('reconnect_required');
    expect(await lastFinishedSyncRun(db, 'google')).toMatchObject({ ok: 0, error_code: 'reconnect_required' });
    await runGoogleSync({ db, google, now: NOW + 600, features: ['agenda'] });
    const n = await db.all<{ title: string; body: string; url: string; dedupe_key: string }>("SELECT title, body, url, dedupe_key FROM notifications WHERE kind = 'sync_error'");
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ title: 'Sua conta Google desconectou', body: 'Conecte de novo em Configurações.', url: '/app/configuracoes' });
    expect(n[0]!.dedupe_key).toMatch(/^err:google:\d{4}-\d{2}-\d{2}$/);
    expect(await count('google_events')).toBe(4);
    expect(await getMeta(db, 'last_google_sync_at')).toBe(String(NOW));
  });

  it('google-rate-limit: as novas tentativas resolvem e a execução fica ok', async () => {
    const google = await client();
    await scenario('google-rate-limit');
    expect((await runGoogleSync({ db, google, now: NOW, features: ['agenda'] })).ok).toBe(true);
  });

  it('erro de rede: ok = 0, error_code network, retrato anterior mantido', async () => {
    const google = await client();
    await runGoogleSync({ db, google, now: NOW, features: ['agenda'] });
    await mock.close();
    try {
      const r = await runGoogleSync({ db, google, now: NOW + 300, features: ['agenda'] });
      expect(r).toMatchObject({ ok: false, errorCode: 'network', reconnectRequired: false });
      expect(await count('google_events')).toBe(4);
    } finally {
      mock = await startMock({ port: Number(new URL(mock.url).port) });
    }
  });

  it('abortado: para sem terminar a linha de sync_runs', async () => {
    const ac = new AbortController();
    ac.abort();
    const r = await runGoogleSync({ db, google: await client(), now: NOW, features: ['agenda'], signal: ac.signal });
    expect(r.aborted).toBe(true);
    expect(await lastFinishedSyncRun(db, 'google')).toBeUndefined();
    expect(await lastSyncRun(db, 'google')).toMatchObject({ finished_at: null });
  });

  it('resposta fora do formato: parse_google_agenda e nada gravado', async () => {
    const google = await client();
    await runGoogleSync({ db, google, now: NOW, features: ['agenda'] });
    mock.state.google.extraEvents.push({ calendarId: 'grupo-estudos@group.calendar.google.com', event: { status: 'confirmed', start: { dateTime: new Date((NOW + 3600) * 1000).toISOString() }, end: { dateTime: new Date((NOW + 7200) * 1000).toISOString() } } as never });
    const r = await runGoogleSync({ db, google, now: NOW + 300, features: ['agenda'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'parse_google_agenda' });
    expect(await count('google_events')).toBe(4);
  });
});

describe('googleErrorCode', () => {
  it('traduz cada erro de design §16', () => {
    expect(googleErrorCode(new HttpTransportError('timeout', 't'), 'agenda')).toBe('network');
    expect(googleErrorCode(new GoogleApiError('rate_limited', 429), 'agenda')).toBe('google_rate_limited');
    expect(googleErrorCode(new GoogleApiError('scope_missing', 403), 'email')).toBe('scope_missing:email');
    expect(googleErrorCode(new GoogleApiError('api_disabled', 403), 'chat')).toBe('api_disabled:chat');
    expect(googleErrorCode(new GoogleApiError('server_error', 503), 'agenda')).toBe('network');
    expect(googleErrorCode(new GoogleApiError('unexpected_status', 404), 'agenda')).toBe('parse_google_agenda');
    expect(googleErrorCode(new GoogleParseError('agenda'), 'agenda')).toBe('parse_google_agenda');
    expect(googleErrorCode(new SyncAborted(), 'agenda')).toBe('internal');
  });
});
