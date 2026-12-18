import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { connectMockGoogle } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import { getMeta } from '../db/repositories/meta';
import { listDirectoryEmails, upsertDirectoryEmail } from '../db/repositories/directory';
import { lastFinishedSyncRun, lastSyncRun } from '../db/repositories/sync-runs';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { googleEndpoints } from './oauth';
import { googleErrorCode, runGoogleSync } from './sync';
import { saveMailSnapshot, type MailMetadata } from './gmail';
import { setMeta } from '../db/repositories/meta';
import { NEW_MAIL } from '../../../mock-unipampa/src/gmail-data';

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

/** Cliente do download das fotos (o mesmo tipo que o `singleGoogleHttp` usa nos testes). */
const photos = createFetchHttpClient({ userAgent: 'test' });

const count = async (sql: string) => (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`))!.n;

describe('runGoogleSync', () => {
  it('agenda concedida: grava uma linha google ok, o retrato e last_google_sync_at', async () => {
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda'] });
    expect(r).toEqual({ aborted: false, ok: true, errorCode: null, reconnectRequired: false, invites: 0, mails: 0, chats: 0 });
    expect(await lastFinishedSyncRun(db, 'google')).toMatchObject({ source: 'google', ok: 1, error_code: null, started_at: NOW });
    expect(await count('sync_runs')).toBe(1);
    expect(await count('google_events')).toBe(4);
    expect(await getMeta(db, 'last_google_sync_at')).toBe(String(NOW));
  });

  it('sem a agenda concedida não chama a API da Agenda', async () => {
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: [] });
    expect(r.ok).toBe(true);
    expect(mock.state.google.requests).toEqual([]);
    expect(await count('google_events')).toBe(0);
  });

  it('convite novo na segunda execução conta em invites', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda'] });
    await scenario('google-new-invite');
    expect((await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['agenda'] })).invites).toBe(1);
  });

  it('google-revoked: pausa com reconnect_required, sync_error uma vez no dia e dados mantidos', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda'] });
    await scenario('google-revoked');
    const r = await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['agenda'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'reconnect_required', reconnectRequired: true });
    expect(await getMeta(db, 'google_auth_problem')).toBe('reconnect_required');
    expect(await lastFinishedSyncRun(db, 'google')).toMatchObject({ ok: 0, error_code: 'reconnect_required' });
    await runGoogleSync({ db, photos, google, now: NOW + 600, features: ['agenda'] });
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
    expect((await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda'] })).ok).toBe(true);
  });

  it('erro de rede: ok = 0, error_code network, retrato anterior mantido', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda'] });
    await mock.close();
    try {
      const r = await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['agenda'] });
      expect(r).toMatchObject({ ok: false, errorCode: 'network', reconnectRequired: false });
      expect(await count('google_events')).toBe(4);
    } finally {
      mock = await startMock({ port: Number(new URL(mock.url).port) });
    }
  });

  it('abortado: para sem terminar a linha de sync_runs', async () => {
    const ac = new AbortController();
    ac.abort();
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda'], signal: ac.signal });
    expect(r.aborted).toBe(true);
    expect(await lastFinishedSyncRun(db, 'google')).toBeUndefined();
    expect(await lastSyncRun(db, 'google')).toMatchObject({ finished_at: null });
  });

  it('resposta fora do formato: parse_google_agenda e nada gravado', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda'] });
    mock.state.google.extraEvents.push({ calendarId: 'grupo-estudos@group.calendar.google.com', event: { status: 'confirmed', start: { dateTime: new Date((NOW + 3600) * 1000).toISOString() }, end: { dateTime: new Date((NOW + 7200) * 1000).toISOString() } } as never });
    const r = await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['agenda'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'parse_google_agenda' });
    expect(await count('google_events')).toBe(4);
  });
});

describe('runGoogleSync com o estado de leitura do Chat (add-chat-read-sync §2)', () => {
  const readCalls = () => mock.state.google.requests.filter((r) => r.endsWith('/spaceReadState'));
  const newChat = () => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-new-chat' }) });

  it('com leitura concedida, o Chat lê o estado de leitura; sem ela, não', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['chat'] });
    await newChat();
    await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['chat'] });
    expect(readCalls()).toEqual([]);
    mock.state.google.chatCreated.push({
      space: 'spaces/dm-colega',
      message: { name: 'spaces/dm-colega/messages/x', sender: { name: 'users/200000000000000000001', displayName: 'Colega Fictício', type: 'HUMAN' }, text: 'x', createdAtMs: Date.now() + 2000, thread: { name: 't' } },
    });
    await runGoogleSync({ db, photos, google, now: NOW + 600, features: ['chat', 'leitura'] });
    expect(readCalls()).toEqual(['/google/chat/v1/users/me/spaces/dm-colega/spaceReadState']);
  });
});

describe('runGoogleSync com o e-mail (G2)', () => {
  /** Cadeiras do termo atual, para a regra "assunto cita uma cadeira" casar. */
  async function seedCourses() {
    await setMeta(db, 'current_term', '2026-2');
    await setMeta(db, 'current_term_source', 'guri');
    for (const [id, name] of [[101, '447001-ESTRUTURAS DE DADOS II'], [103, '447003-ENGENHARIA DE SOFTWARE I']] as const) {
      await db.run('INSERT INTO courses (id, shortname, fullname, term_year, term_period, view_url, updated_at) VALUES (?, ?, ?, 2026, 2, ?, 1)', [id, name, name, 'https://exemplo.org']);
    }
  }
  const mailNotifications = () => db.all<{ title: string; body: string; url: string; dedupe_key: string }>("SELECT title, body, url, dedupe_key FROM notifications WHERE kind = 'mail_new' ORDER BY id");

  it('agenda e e-mail na mesma execução: uma linha ok, 9 e-mails e nenhuma mail_new na primeira vez', async () => {
    await seedCourses();
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda', 'email'] });
    expect(r).toMatchObject({ ok: true, errorCode: null, mails: 0 });
    expect(await count('mail_messages')).toBe(9);
    expect(await count('google_events')).toBe(4);
    expect(await count('sync_runs')).toBe(1);
    expect(await mailNotifications()).toEqual([]);
  });

  it('mail_new só da segunda sincronização, só Professores e Coordenação, abrindo a mensagem no app', async () => {
    await seedCourses();
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['email'] });
    await scenario('google-new-mail');
    const r = await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['email'] });
    expect(r.mails).toBe(1);
    expect(await mailNotifications()).toEqual([
      { title: 'E-mail de Prof. Ana Exemplo', body: '[447001] Aula extra', url: `/app/caixa/email?id=${NEW_MAIL.id}`, dedupe_key: `mail:${NEW_MAIL.id}` },
    ]);
    // a terceira execução não repete
    expect((await runGoogleSync({ db, photos, google, now: NOW + 600, features: ['email'] })).mails).toBe(0);
  });

  it('nova não lida de Secretaria ou Outros não notifica; já lida também não', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['email'] });
    await db.run('DELETE FROM mail_messages'); // as 9 voltam como novas, sem a primeira vez
    await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['email'] });
    // sem cadeiras: a 1 e a 9 caem em Outros; a 2 (coordenacao, não lida) é a única que notifica
    expect((await mailNotifications()).map((n) => n.title)).toEqual(['E-mail de Coordenação de Engenharia de Software']);
  });

  it('no máximo 5 mail_new por execução, as mais novas, com o assunto cortado em 140 caracteres', async () => {
    await setMeta(db, 'google_mail_synced', '1');
    const metas: MailMetadata[] = Array.from({ length: 7 }, (_, i) => ({
      id: `c${i}`,
      threadId: `c${i}`,
      fromName: `Coordenação ${i}`,
      fromEmail: `coord${i}@unipampa.edu.br`,
      to: [],
      cc: [],
      subject: i === 6 ? 'x'.repeat(200) : `Aviso ${i}`,
      snippet: '',
      messageIdHeader: null,
      referencesHeader: null,
      internalDate: NOW - 100 + i,
    }));
    const created = await saveMailSnapshot(db, { windowIds: new Set(metas.map((m) => m.id)), unreadIds: new Set(metas.map((m) => m.id)), metas }, NOW);
    expect(created).toBe(5);
    const n = await mailNotifications();
    expect(n.map((x) => x.dedupe_key).sort()).toEqual(['mail:c2', 'mail:c3', 'mail:c4', 'mail:c5', 'mail:c6']);
    const long = n.find((x) => x.dedupe_key === 'mail:c6')!.body;
    expect(Array.from(long)).toHaveLength(140);
    expect(long.endsWith('…')).toBe(true);
  });

  it('google-gmail-down: a Agenda atualiza, os e-mails ficam e a execução fecha com ok = 0 e network', async () => {
    const google = await client();
    await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda', 'email'] });
    await db.run('DELETE FROM google_events');
    await scenario('google-gmail-down');
    const r = await runGoogleSync({ db, photos, google, now: NOW + 300, features: ['agenda', 'email'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'network', reconnectRequired: false });
    expect(await count('google_events')).toBe(4);
    expect(await count('mail_messages')).toBe(9);
    expect(await lastFinishedSyncRun(db, 'google')).toMatchObject({ ok: 0, error_code: 'network' });
    expect(await getMeta(db, 'last_google_sync_at')).toBe(String(NOW));
  });

  it('google-api-disabled: api_disabled:email, só o e-mail para', async () => {
    const google = await client();
    await scenario('google-api-disabled');
    const r = await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda', 'email'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'api_disabled:email' });
    expect(await count('google_events')).toBe(4);
    expect(await count('mail_messages')).toBe(0);
  });

  it('sem o e-mail concedido não chama a API do Gmail', async () => {
    await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda'] });
    expect(mock.state.google.requests.some((r) => r.startsWith('/google/gmail/'))).toBe(false);
  });
});

describe('runGoogleSync com o Chat (G4)', () => {
  it('uma chat_message por conversa e por execução, nunca na primeira busca', async () => {
    await setMeta(db, 'google_sub', '100000000000000000001');
    const google = await client();
    const first = await runGoogleSync({ db, photos, google, now: NOW, features: ['agenda', 'email', 'chat'] });
    expect(first).toMatchObject({ ok: true, chats: 0 });
    expect(await count('chat_spaces')).toBe(4);
    await scenario('google-new-chat');
    const now2 = NOW + 300;
    // duas mensagens novas do colega na DM e uma no grupo: uma notificação por conversa
    for (const [space, id] of [['spaces/dm-colega', 'x1'], ['spaces/grupo-es', 'x2']] as const) {
      mock.state.google.chatCreated.push({ space, message: { name: `${space}/messages/${id}`, sender: { name: 'users/200000000000000000001', displayName: 'Colega Fictício', type: 'HUMAN' }, text: id, createdAtMs: Date.now() + 2000, thread: { name: 't' } } });
    }
    const second = await runGoogleSync({ db, photos, google, now: now2, features: ['agenda', 'email', 'chat'] });
    expect(second.chats).toBe(2);
    const n = await db.all<{ dedupe_key: string; body: string }>("SELECT dedupe_key, body FROM notifications WHERE kind = 'chat_message' ORDER BY dedupe_key");
    expect(n).toEqual([
      { dedupe_key: 'chat:spaces/dm-colega/messages/x1', body: '2 mensagens novas em Colega Fictício' },
      { dedupe_key: 'chat:spaces/grupo-es/messages/x2', body: 'x2' },
    ]);
    expect((await runGoogleSync({ db, photos, google, now: now2 + 300, features: ['agenda', 'email', 'chat'] })).chats).toBe(0);
  });

  it('sem o chat concedido não chama a API do Chat', async () => {
    await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda', 'email'] });
    expect(mock.state.google.requests.some((r) => r.startsWith('/google/chat/'))).toBe(false);
  });
});

describe('runGoogleSync com pessoas (G5)', () => {
  const peopleOrMembers = () => mock.state.google.requests.filter((r) => r.startsWith('/google/people/') || r.includes('/members'));

  it('pessoas só roda com chat: sem chat, nenhuma chamada a participantes nem à People API', async () => {
    await setMeta(db, 'google_sub', '100000000000000000001');
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda', 'pessoas'] });
    expect(r).toMatchObject({ ok: true, errorCode: null });
    expect(peopleOrMembers()).toEqual([]);
    expect(await count('chat_space_members')).toBe(0);
  });

  it('pessoas não concedida: o Chat sincroniza e o nome vem dos remetentes, sem chamadas de pessoas', async () => {
    await setMeta(db, 'google_sub', '100000000000000000001');
    await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['chat'] });
    expect(peopleOrMembers()).toEqual([]);
    expect(await db.get("SELECT display_name FROM chat_spaces WHERE name = 'spaces/dm-antiga'")).toEqual({ display_name: 'Colega Dois' });
  });

  it('com chat e pessoas: participantes e fotos gravados, execução ok', async () => {
    await setMeta(db, 'google_sub', '100000000000000000001');
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['chat', 'pessoas'] });
    expect(r).toMatchObject({ ok: true, errorCode: null });
    expect(await count('chat_space_members')).toBe(4);
    expect(await count('google_people')).toBe(2);
  });

  it('google-people-disabled: api_disabled:pessoas, sem desfazer o que o Chat gravou', async () => {
    await setMeta(db, 'google_sub', '100000000000000000001');
    await scenario('google-people-disabled');
    const r = await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda', 'email', 'chat', 'pessoas'] });
    expect(r).toMatchObject({ ok: false, errorCode: 'api_disabled:pessoas', reconnectRequired: false });
    expect(await lastFinishedSyncRun(db, 'google')).toMatchObject({ ok: 0, error_code: 'api_disabled:pessoas' });
    expect(await count('chat_spaces')).toBe(4);
    expect(await count('chat_messages')).toBe(10);
    expect(await count('google_events')).toBe(4);
    expect(await count('chat_space_members')).toBe(4);
    expect(await count('google_people')).toBe(0);
  });
});

describe('googleErrorCode', () => {
  it('traduz cada erro de design §16', () => {
    expect(googleErrorCode(new HttpTransportError('timeout', 't'), 'agenda')).toBe('network');
    expect(googleErrorCode(new GoogleApiError('rate_limited', 429), 'agenda')).toBe('google_rate_limited');
    expect(googleErrorCode(new GoogleApiError('scope_missing', 403), 'email')).toBe('scope_missing:email');
    expect(googleErrorCode(new GoogleApiError('api_disabled', 403), 'chat')).toBe('api_disabled:chat');
    expect(googleErrorCode(new GoogleApiError('api_disabled', 403), 'pessoas')).toBe('api_disabled:pessoas');
    expect(googleErrorCode(new GoogleParseError('pessoas'), 'pessoas')).toBe('parse_google_pessoas');
    expect(googleErrorCode(new GoogleApiError('server_error', 503), 'agenda')).toBe('network');
    expect(googleErrorCode(new GoogleApiError('unexpected_status', 404), 'agenda')).toBe('parse_google_agenda');
    expect(googleErrorCode(new GoogleParseError('agenda'), 'agenda')).toBe('parse_google_agenda');
    expect(googleErrorCode(new SyncAborted(), 'agenda')).toBe('internal');
  });
});

describe('runGoogleSync e o e-mail dos docentes (add-class-schedule §6.3)', () => {
  const seed = () =>
    upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIA DOIS', status: 'found', email: 'docente.ficticia.dois@unipampa.edu.br', fetchedAt: NOW });

  it('pessoas sem chat: a tabela fica vazia', async () => {
    await seed();
    await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['agenda', 'pessoas'] });
    expect(await listDirectoryEmails(db)).toEqual([]);
  });

  it('só chat: a tabela fica vazia', async () => {
    await seed();
    await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['chat'] });
    expect(await listDirectoryEmails(db)).toEqual([]);
  });

  it('chat e pessoas: a linha semeada continua (fetched_at recente, não é candidata)', async () => {
    await seed();
    await runGoogleSync({ db, photos, google: await client(), now: NOW, features: ['chat', 'pessoas'] });
    expect(await listDirectoryEmails(db)).toEqual([
      { name_key: 'DOCENTE FICTICIA DOIS', status: 'found', email: 'docente.ficticia.dois@unipampa.edu.br', fetched_at: NOW },
    ]);
  });
});
