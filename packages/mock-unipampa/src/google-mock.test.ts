import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MOCK_MAILS, NEW_MAIL } from './gmail-data';
import { GROUP_CALENDAR, HIDDEN_CALENDAR, MOCK_ACCOUNT, PRIMARY_CALENDAR } from './google-data';
import { startMock, type RunningMock } from './server';

let mock: RunningMock;
let G: string;
const REDIRECT = 'http://127.0.0.1:51234';
const CLIENT = 'mock-client.apps.googleusercontent.com';
const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.readonly';

beforeAll(async () => {
  mock = await startMock({ port: 0 });
  G = `${mock.url}/google`;
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
});

const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

async function authorize(challenge: string, state = 'st-1') {
  const q = new URLSearchParams({
    client_id: CLIENT,
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  const res = await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' });
  return { status: res.status, location: new URL(res.headers.get('location') ?? 'http://x/') };
}

const tokenCall = (params: Record<string, string>) =>
  fetch(`${G}/oauth/token`, { method: 'POST', body: new URLSearchParams(params) });

async function connect(): Promise<{ access_token: string; refresh_token: string; scope: string; id_token: string }> {
  const { verifier, challenge } = pkce();
  const { location } = await authorize(challenge);
  const res = await tokenCall({
    grant_type: 'authorization_code',
    code: location.searchParams.get('code')!,
    client_id: CLIENT,
    code_verifier: verifier,
    redirect_uri: REDIRECT,
  });
  expect(res.status).toBe(200);
  return (await res.json()) as never;
}

const api = (path: string, access?: string) =>
  fetch(`${G}${path}`, access ? { headers: { authorization: `Bearer ${access}` } } : {});

const idPayload = (idToken: string) => JSON.parse(Buffer.from(idToken.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;

describe('mock Google: OAuth', () => {
  it('auth redireciona para o loopback com code e state; recusa redirect que não é loopback', async () => {
    const { status, location } = await authorize(pkce().challenge, 'abc/123');
    expect(status).toBe(302);
    expect(location.origin).toBe(REDIRECT);
    expect(location.pathname).toBe('/');
    expect(location.searchParams.get('code')).toMatch(/^mock-code-\d+$/);
    expect(location.searchParams.get('state')).toBe('abc/123');
    const bad = await fetch(`${G}/oauth/auth?client_id=x&redirect_uri=https://exemplo.org&code_challenge=c&code_challenge_method=S256&state=s`, { redirect: 'manual' });
    expect(bad.status).toBe(400);
    const noState = await fetch(`${G}/oauth/auth?client_id=x&redirect_uri=${REDIRECT}&code_challenge=c&code_challenge_method=S256`, { redirect: 'manual' });
    expect(noState.status).toBe(400);
  });

  it('troca confere o PKCE: verifier errado é invalid_grant e o código não serve duas vezes', async () => {
    const { challenge } = pkce();
    const code = (await authorize(challenge)).location.searchParams.get('code')!;
    const wrong = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: pkce().verifier, redirect_uri: REDIRECT });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({ error: 'invalid_grant' });
    const again = await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: 'x', redirect_uri: REDIRECT });
    expect(again.status).toBe(400);
  });

  it('troca válida devolve tokens, escopos normalizados e id_token não assinado com a conta fictícia', async () => {
    const t = await connect();
    expect(t.scope.split(' ')).toEqual(['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/calendar.readonly']);
    expect(t.id_token.endsWith('.')).toBe(true);
    expect(idPayload(t.id_token)).toMatchObject({ email: MOCK_ACCOUNT.email, sub: MOCK_ACCOUNT.sub });
    const refreshed = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT });
    expect(refreshed.status).toBe(200);
    const body = (await refreshed.json()) as { access_token: string; expires_in: number };
    expect(body.expires_in).toBe(3600);
    expect((await api('/calendar/v3/users/me/calendarList', body.access_token)).status).toBe(200);
    expect(mock.state.counters.googleTokenCalls).toBe(2);
  });

  it('revoke conta e invalida o refresh token', async () => {
    const t = await connect();
    expect((await fetch(`${G}/oauth/revoke`, { method: 'POST', body: new URLSearchParams({ token: t.refresh_token }) })).status).toBe(200);
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect((await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT })).status).toBe(400);
  });
});

describe('mock Google: Agenda', () => {
  it('toda rota de API exige Bearer emitido pelo mock', async () => {
    expect((await api('/calendar/v3/users/me/calendarList')).status).toBe(401);
    expect((await api('/calendar/v3/users/me/calendarList', 'inventado')).status).toBe(401);
  });

  it('calendarList traz as duas agendas selecionadas e a não selecionada', async () => {
    const { access_token } = await connect();
    const list = (await (await api('/calendar/v3/users/me/calendarList?minAccessRole=reader', access_token)).json()) as {
      items: { id: string; summary: string; selected?: boolean; backgroundColor: string }[];
    };
    expect(list.items.map((c) => [c.summary, c.selected ?? false])).toEqual([
      ['Aluno Teste', true],
      ['Grupo de Estudos', true],
      ['Feriados Fictícios', false],
    ]);
    expect(list.items[0]!.backgroundColor).toBe('#7986cb');
  });

  it('events filtra por janela e eventTypes, ordena por início e pagina por nextPageToken', async () => {
    const { access_token } = await connect();
    const now = Date.now();
    const q = (extra: Record<string, string>) =>
      new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        timeMin: new Date(now - 31 * 86400e3).toISOString(),
        timeMax: new Date(now + 180 * 86400e3).toISOString(),
        ...extra,
      });
    const get = async (cal: string, extra: Record<string, string> = {}) =>
      (await (await api(`/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${q(extra).toString()}`, access_token)).json()) as {
        items: { id: string; summary: string; status: string }[];
        nextPageToken?: string;
      };
    const all = await get(PRIMARY_CALENDAR, { eventTypes: 'default' });
    expect(all.items.map((e) => e.id)).toEqual(['evento-cancelado', 'reuniao-pet', 'convite-recusado', 'call-tcc', 'prova-calculo']);
    expect(all.items.some((e) => e.id === 'local-trabalho')).toBe(false);
    expect((await get(PRIMARY_CALENDAR)).items.some((e) => e.id === 'local-trabalho')).toBe(true);
    const page1 = await get(PRIMARY_CALENDAR, { eventTypes: 'default', maxResults: '2' });
    expect(page1.items).toHaveLength(2);
    const page2 = await get(PRIMARY_CALENDAR, { eventTypes: 'default', maxResults: '2', pageToken: page1.nextPageToken! });
    expect(page2.items[0]!.id).toBe(all.items[2]!.id);
    expect((await get(GROUP_CALENDAR)).items.map((e) => e.summary)).toEqual(['Revisão em grupo']);
    expect((await get(HIDDEN_CALENDAR)).items.map((e) => e.summary)).toEqual(['Feriado Fictício']);
    const outside = await get(PRIMARY_CALENDAR, { timeMin: new Date(now + 400 * 86400e3).toISOString(), timeMax: new Date(now + 500 * 86400e3).toISOString() });
    expect(outside.items).toEqual([]);
    expect((await api('/calendar/v3/calendars/desconhecida/events', access_token)).status).toBe(404);
    expect(mock.state.google.requests.at(-1)).toBe('/google/calendar/v3/calendars/desconhecida/events');
  });
});

describe('mock Google: cenários', () => {
  it('google-denied devolve error=access_denied com o state', async () => {
    await scenario('google-denied');
    const { location } = await authorize(pkce().challenge, 'st-9');
    expect(location.searchParams.get('error')).toBe('access_denied');
    expect(location.searchParams.get('state')).toBe('st-9');
    expect(location.searchParams.get('code')).toBeNull();
  });

  it('google-revoked: refresh vira invalid_grant e o access token antigo vira 401; conexão nova funciona', async () => {
    const t = await connect();
    await scenario('google-revoked');
    const r = await tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: CLIENT });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: 'invalid_grant' });
    expect((await api('/calendar/v3/users/me/calendarList', t.access_token)).status).toBe(401);
    const fresh = await connect();
    expect((await api('/calendar/v3/users/me/calendarList', fresh.access_token)).status).toBe(200);
  });

  it('google-narrow-scope devolve só openid, userinfo.email e calendar.readonly', async () => {
    await scenario('google-narrow-scope');
    const { verifier, challenge } = pkce();
    const q = new URLSearchParams({ client_id: CLIENT, redirect_uri: REDIRECT, scope: `${SCOPES} https://www.googleapis.com/auth/gmail.modify`, code_challenge: challenge, code_challenge_method: 'S256', state: 's' });
    const code = new URL((await fetch(`${G}/oauth/auth?${q.toString()}`, { redirect: 'manual' })).headers.get('location')!).searchParams.get('code')!;
    const t = (await (await tokenCall({ grant_type: 'authorization_code', code, client_id: CLIENT, code_verifier: verifier, redirect_uri: REDIRECT })).json()) as { scope: string };
    expect(t.scope).toBe('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.readonly');
  });

  it('google-other-account muda só a próxima troca', async () => {
    await scenario('google-other-account');
    expect(idPayload((await connect()).id_token)).toMatchObject({ email: 'outra.conta@unipampa.edu.br', sub: '100000000000000000002' });
    expect(idPayload((await connect()).id_token)).toMatchObject({ sub: MOCK_ACCOUNT.sub });
  });

  it('google-new-invite, google-recurring-invite e google-bad-link mudam os eventos; __reset zera tudo', async () => {
    const t = await connect();
    const events = async () =>
      ((await (await api(`/calendar/v3/calendars/${encodeURIComponent(PRIMARY_CALENDAR)}/events?singleEvents=true`, t.access_token)).json()) as {
        items: { id: string; summary: string; hangoutLink?: string; recurringEventId?: string; attendees?: { self?: boolean; responseStatus: string }[] }[];
      }).items;
    await scenario('google-new-invite');
    await scenario('google-recurring-invite');
    await scenario('google-bad-link');
    const list = await events();
    const seminario = list.find((e) => e.summary === 'Seminário de Pesquisa');
    expect(seminario?.attendees?.find((a) => a.self)?.responseStatus).toBe('needsAction');
    const monitoria = list.filter((e) => e.recurringEventId === 'monitoria-semanal');
    expect(monitoria.length).toBe(29);
    expect(new Set(monitoria.map((e) => e.id)).size).toBe(29);
    expect(list.find((e) => e.id === 'reuniao-pet')?.hangoutLink).toBe('javascript:alert(1)');
    expect(mock.state.scenario).toBe('google-bad-link');

    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.newInvite || mock.state.google.recurringInvite || mock.state.google.badLink).toBe(false);
    expect(mock.state.google.accessTokens.size).toBe(0);
    expect(mock.state.counters.googleTokenCalls).toBe(0);
    const t2 = await connect();
    const after = ((await (await api(`/calendar/v3/calendars/${encodeURIComponent(PRIMARY_CALENDAR)}/events`, t2.access_token)).json()) as { items: { id: string; hangoutLink?: string }[] }).items;
    expect(after.some((e) => e.id === 'seminario-pesquisa' || e.id.startsWith('monitoria'))).toBe(false);
    expect(after.find((e) => e.id === 'reuniao-pet')?.hangoutLink).toMatch(/^https:/);
  });

  it('google-rate-limit: as 2 próximas chamadas de API respondem 429 rateLimitExceeded', async () => {
    const t = await connect();
    await scenario('google-rate-limit');
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await api('/calendar/v3/users/me/calendarList', t.access_token)).status);
    expect(statuses).toEqual([429, 429, 200]);
  });
});

describe('mock Google: Gmail (G2)', () => {
  const api = (path: string, token: string, init: RequestInit = {}) =>
    fetch(`${G}/gmail/v1/users/me/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

  it('list com labelIds: 9 na INBOX da mais nova para a mais antiga, 4 não lidas (1, 2, 3 e 9)', async () => {
    const t = await connect();
    const all = (await (await api('messages?labelIds=INBOX&maxResults=200', t.access_token)).json()) as { messages: { id: string; threadId: string }[] };
    expect(all.messages.map((m) => m.id)).toEqual(MOCK_MAILS.map((m) => m.id));
    const unread = (await (await api('messages?labelIds=INBOX&labelIds=UNREAD&maxResults=500', t.access_token)).json()) as { messages: { id: string }[] };
    expect(unread.messages.map((m) => m.id)).toEqual([1, 2, 3, 9].map((n) => MOCK_MAILS[n - 1]!.id));
    expect((await api('messages?labelIds=INBOX', 'outro')).status).toBe(401);
  });

  it('get metadata traz só os cabeçalhos pedidos; full traz as partes; id desconhecido é 404', async () => {
    const t = await connect();
    const id = MOCK_MAILS[7]!.id;
    const meta = (await (await api(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Cc`, t.access_token)).json()) as { payload: { headers: { name: string }[]; parts?: unknown }; internalDate: string };
    expect(meta.payload.headers.map((h) => h.name)).toEqual(['From', 'Cc']);
    expect(meta.payload.parts).toBeUndefined();
    expect(Number(meta.internalDate)).toBeLessThan(Date.now());
    const full = (await (await api(`messages/${MOCK_MAILS[2]!.id}?format=full`, t.access_token)).json()) as { payload: { parts: { filename: string }[] } };
    expect(full.payload.parts.map((p) => p.filename)).toEqual(['', 'documentos.pdf']);
    expect((await api('messages/nao-existe?format=full', t.access_token)).status).toBe(404);
  });

  it('modify removendo UNREAD conta em gmailModifyCalls e tira a mensagem do conjunto de não lidas', async () => {
    const t = await connect();
    const id = MOCK_MAILS[0]!.id;
    const res = await api(`messages/${id}/modify`, t.access_token, { method: 'POST', body: JSON.stringify({ removeLabelIds: ['UNREAD'] }) });
    expect(((await res.json()) as { labelIds: string[] }).labelIds).toEqual(['INBOX']);
    expect(mock.state.counters.gmailModifyCalls).toBe(1);
    const unread = (await (await api('messages?labelIds=INBOX&labelIds=UNREAD', t.access_token)).json()) as { messages: { id: string }[] };
    expect(unread.messages.map((m) => m.id)).not.toContain(id);
  });

  it('google-new-mail acrescenta a não lida da Ana; __reset zera', async () => {
    const t = await connect();
    await scenario('google-new-mail');
    const all = (await (await api('messages?labelIds=INBOX&labelIds=UNREAD', t.access_token)).json()) as { messages: { id: string }[] };
    expect(all.messages[0]!.id).toBe(NEW_MAIL.id);
    expect(NEW_MAIL.headers).toMatchObject({ From: 'Prof. Ana Exemplo <ana.exemplo@unipampa.edu.br>', Subject: '[447001] Aula extra' });
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.newMail).toBe(false);
  });

  it('google-api-disabled: 403 accessNotConfigured só no Gmail', async () => {
    const t = await connect();
    await scenario('google-api-disabled');
    const res = await api('messages?labelIds=INBOX', t.access_token);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { errors: { reason: string }[] } }).error.errors[0]!.reason).toBe('accessNotConfigured');
    expect((await fetch(`${G}/calendar/v3/users/me/calendarList`, { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(200);
  });

  it('google-gmail-down: a conexão do Gmail cai (erro de rede); a Agenda responde', async () => {
    const t = await connect();
    await scenario('google-gmail-down');
    await expect(api('messages?labelIds=INBOX', t.access_token)).rejects.toThrow();
    expect((await fetch(`${G}/calendar/v3/users/me/calendarList`, { headers: { authorization: `Bearer ${t.access_token}` } })).status).toBe(200);
  });
});

describe('mock Google: Gmail send (G3)', () => {
  it('messages/send grava em state.google.sent, conta em gmailSendCalls e devolve {id, threadId}; /__state decodifica o raw', async () => {
    const t = await connect();
    const raw = Buffer.from('From: a@x.br\r\nTo: b@x.br\r\nSubject: =?UTF-8?B?T2zDoQ==?=\r\n\r\nT2kh\r\n').toString('base64url');
    const res = await fetch(`${G}/gmail/v1/users/me/messages/send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${t.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw, threadId: 't-1' }),
    });
    expect(await res.json()).toEqual({ id: 'sent-1', threadId: 't-1', labelIds: ['SENT'] });
    expect(mock.state.counters.gmailSendCalls).toBe(1);
    const state = (await (await fetch(`${mock.url}/__state`)).json()) as { gmailSent: { headers: Record<string, string>; subject: string; body: string; threadId: string }[] };
    expect(state.gmailSent).toEqual([{ id: 'sent-1', threadId: 't-1', headers: { From: 'a@x.br', To: 'b@x.br', Subject: '=?UTF-8?B?T2zDoQ==?=' }, subject: 'Olá', body: 'Oi!' }]);
  });

  it('raw que não é base64url é 400', async () => {
    const t = await connect();
    const res = await fetch(`${G}/gmail/v1/users/me/messages/send`, { method: 'POST', headers: { authorization: `Bearer ${t.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ raw: 'a+b/c=' }) });
    expect(res.status).toBe(400);
    expect(mock.state.google.sent).toEqual([]);
  });
});

describe('mock Google: Chat (G4)', () => {
  const chat = (path: string, token: string, init: RequestInit = {}) =>
    fetch(`${G}/chat/v1/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });

  it('spaces: DM, grupo e espaço, com lastActiveTime; Bearer obrigatório', async () => {
    const t = await connect();
    const res = (await (await chat('spaces?pageSize=1000', t.access_token)).json()) as { spaces: { name: string; spaceType: string; displayName: string; lastActiveTime: string }[] };
    expect(res.spaces.map((s) => [s.name, s.spaceType, s.displayName])).toEqual([
      ['spaces/dm-colega', 'DIRECT_MESSAGE', ''],
      ['spaces/grupo-es', 'GROUP_CHAT', 'Trabalho de ES'],
      ['spaces/monitoria-calc', 'SPACE', 'Monitoria de Cálculo'],
    ]);
    expect(Date.parse(res.spaces[0]!.lastActiveTime)).toBeLessThan(Date.now());
    expect((await chat('spaces', 'outro')).status).toBe(401);
  });

  it('messages.list com filter createTime >, orderBy e paginação; filtro inválido é 400', async () => {
    const t = await connect();
    const desc = (await (await chat(`spaces/dm-colega/messages?pageSize=2&orderBy=${encodeURIComponent('createTime desc')}`, t.access_token)).json()) as { messages: { name: string }[]; nextPageToken?: string };
    expect(desc.messages.map((m) => m.name.split('/').at(-1))).toEqual(['dm3', 'dm2']);
    expect(desc.nextPageToken).toBe('2');
    const after = new Date(Date.now() - 2.5 * 3600 * 1000).toISOString();
    const asc = (await (await chat(`spaces/dm-colega/messages?orderBy=${encodeURIComponent('createTime asc')}&filter=${encodeURIComponent(`createTime > "${after}"`)}`, t.access_token)).json()) as { messages: { name: string }[] };
    expect(asc.messages.map((m) => m.name.split('/').at(-1))).toEqual(['dm3']);
    expect((await chat(`spaces/dm-colega/messages?filter=${encodeURIComponent('lixo')}`, t.access_token)).status).toBe(400);
    expect((await chat('spaces/nao-existe/messages', t.access_token)).status).toBe(404);
  });

  it('messages.create grava, conta em chatCreateCalls e respeita requestId (a repetição devolve a mesma mensagem)', async () => {
    const t = await connect();
    const post = () => chat('spaces/dm-colega/messages?requestId=r-1', t.access_token, { method: 'POST', body: JSON.stringify({ text: 'Chego em 5 min' }) });
    const a = (await (await post()).json()) as { name: string; sender: { name: string }; text: string };
    const b = (await (await post()).json()) as { name: string };
    expect(a).toMatchObject({ text: 'Chego em 5 min', sender: { name: 'users/100000000000000000001' } });
    expect(b.name).toBe(a.name);
    expect(mock.state.counters.chatCreateCalls).toBe(2);
    expect(mock.state.google.chatCreated).toHaveLength(1);
  });

  it('google-new-chat acrescenta a mensagem do colega na DM; __reset zera', async () => {
    const t = await connect();
    await scenario('google-new-chat');
    const res = (await (await chat(`spaces/dm-colega/messages?orderBy=${encodeURIComponent('createTime desc')}&pageSize=1`, t.access_token)).json()) as { messages: { text: string; sender: { displayName: string } }[] };
    expect(res.messages[0]).toMatchObject({ text: 'Chegou a nota da prova!', sender: { displayName: 'Colega Fictício' } });
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
    expect(mock.state.google.newChatAt).toBeNull();
  });
});
