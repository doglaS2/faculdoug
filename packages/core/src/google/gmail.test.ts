// G2.2: caixa de entrada por retrato da janela (design D5 e §7.2 da change add-google-workspace-integration).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { MOCK_MAILS, NEW_MAIL } from '../../../mock-unipampa/src/gmail-data';
import { connectMockGoogle } from '../../../mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { runMigrations } from '../db/migrations';
import type { MailMessageRow } from '../db/repositories/mail-messages';
import { getMeta } from '../db/repositories/meta';
import { createFetchHttpClient } from '../http/fetch-client';
import { GoogleClient, singleGoogleHttp } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { GMAIL_MAX_DOWNLOAD_BYTES } from './attachments';
import { buildRawMessage } from './mime';
import { parseSentRaw } from '../../../mock-unipampa/src/gmail-data';
import { fetchAttachmentBytes, fetchMailFull, fetchMailSnapshot, sendMailWithAttachments, markMailReadRemote, METADATA_QUERY, saveMailSnapshot, toMailMetadata } from './gmail';
import { googleEndpoints } from './oauth';

let mock: RunningMock;
let db: NodeDb;
let client: GoogleClient;
const control = createFetchHttpClient({ userAgent: 'test' });
const NOW = Math.floor(Date.now() / 1000);
const GMAIL_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/gmail.modify'];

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
  const { refreshToken } = await connectMockGoogle(mock.url, { scopes: GMAIL_SCOPES });
  client = new GoogleClient({
    clientId: 'mock-client.apps.googleusercontent.com',
    clientSecret: 's',
    refreshToken,
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    endpoints: googleEndpoints(`${mock.url}/google`),
    sleep: () => Promise.resolve(),
  });
});

const rows = () => db.all<MailMessageRow>('SELECT * FROM mail_messages ORDER BY internal_date DESC');
const sync = async (now = NOW) => {
  const known = new Set((await db.all<{ id: string }>('SELECT id FROM mail_messages')).map((r) => r.id));
  return saveMailSnapshot(db, await fetchMailSnapshot(client, known), now);
};
const gmailRequests = () => mock.state.google.requests.filter((r) => r.startsWith('/google/gmail/'));
const metadataGets = () => gmailRequests().filter((r) => r.includes('format=metadata'));

describe('fetchMailSnapshot', () => {
  it('pede a janela de 200 da INBOX, o conjunto de não lidos e metadata com os cabeçalhos exatos', async () => {
    await fetchMailSnapshot(client, new Set());
    const reqs = gmailRequests();
    expect(reqs[0]).toBe('/google/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=200');
    expect(reqs[1]).toBe('/google/gmail/v1/users/me/messages?labelIds=INBOX&labelIds=UNREAD&maxResults=500');
    expect(METADATA_QUERY).toBe('format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References');
    expect(reqs.slice(2)).toEqual(MOCK_MAILS.map((m) => `/google/gmail/v1/users/me/messages/${m.id}?${METADATA_QUERY}`));
  });

  it('janela de 200: com 250 mensagens a mais, só as 200 mais novas entram e só elas pedem metadata', async () => {
    mock.state.google.bulkMail = 250;
    const snap = await fetchMailSnapshot(client, new Set());
    expect(snap.windowIds.size).toBe(200);
    expect(snap.metas).toHaveLength(200);
    expect(snap.metas.every((m) => m.subject.startsWith('Boletim '))).toBe(true);
    expect(metadataGets()).toHaveLength(200);
  });

  it('mensagem que some entre a listagem e o get (404) é pulada sem derrubar as outras', async () => {
    const gone = MOCK_MAILS[3]!.id;
    const origFetch = client.getJson.bind(client);
    client.getJson = (async (service: 'gmail', url: string, signal?: AbortSignal) => {
      if (url.includes(`/messages/${gone}?`)) throw new GoogleApiError('unexpected_status', 404);
      return origFetch(service, url, signal);
    });
    const snap = await fetchMailSnapshot(client, new Set());
    expect(snap.metas.map((m) => m.id)).toEqual(MOCK_MAILS.filter((m) => m.id !== gone).map((m) => m.id));
    expect(snap.windowIds.has(gone)).toBe(false);
  });

  it('outro erro no get derruba a execução do e-mail', async () => {
    const origFetch = client.getJson.bind(client);
    client.getJson = (async (service: 'gmail', url: string, signal?: AbortSignal) => {
      if (url.includes('format=metadata')) throw new GoogleApiError('server_error', 500);
      return origFetch(service, url, signal);
    });
    await expect(fetchMailSnapshot(client, new Set())).rejects.toBeInstanceOf(GoogleApiError);
  });

  it('metadata só para ids novos', async () => {
    await sync();
    mock.state.google.requests.length = 0;
    mock.state.google.newMail = true;
    await sync(NOW + 300);
    expect(metadataGets()).toEqual([`/google/gmail/v1/users/me/messages/${NEW_MAIL.id}?${METADATA_QUERY}`]);
    expect(await rows()).toHaveLength(10);
  });
});

describe('saveMailSnapshot', () => {
  it('primeira sincronização: 9 mensagens da mais nova para a mais antiga, 4 não lidas, classificadas e com RFC 2047 decodificado', async () => {
    expect(await sync()).toBe(0);
    const r = await rows();
    expect(r.map((m) => m.id)).toEqual(MOCK_MAILS.map((m) => m.id));
    expect(r.filter((m) => m.unread === 1).map((m) => m.id)).toEqual([1, 2, 3, 9].map((n) => MOCK_MAILS[n - 1]!.id));
    // RFC 2047 B no From da 2 e Q no assunto da 7
    expect(r[1]).toMatchObject({ from_name: 'Coordenação de Engenharia de Software', from_email: 'coord.es@unipampa.edu.br', category: 'coordenacao' });
    expect(r[6]).toMatchObject({ subject: 'Calendário acadêmico', category: 'coordenacao' });
    expect(r[7]).toMatchObject({
      from_name: 'Prof. Bruno Exemplo',
      to_json: JSON.stringify(['aluno.teste@unipampa.edu.br']),
      cc_json: JSON.stringify(['colega@unipampa.edu.br', 'aluno.teste@unipampa.edu.br']),
      message_id_header: '<duvida-8@mock.exemplo>',
      references_header: '<anterior-8@mock.exemplo>',
      first_seen_at: NOW,
    });
    expect(r[0]!.internal_date).toBeLessThanOrEqual(NOW);
    expect(await getMeta(db, 'google_mail_synced')).toBe('1');
    // sem cadeiras do termo atual, a regra do código não casa: Outros
    expect(r.map((m) => m.category)).toEqual(['outros', 'coordenacao', 'secretaria', 'outros', 'outros', 'outros', 'coordenacao', 'outros', 'outros']);
  });

  it('lida no Gmail: unread vira 0 pelo segundo list, sem novo messages.get', async () => {
    await sync();
    mock.state.google.requests.length = 0;
    mock.state.google.readMail.add(MOCK_MAILS[0]!.id);
    await sync(NOW + 300);
    expect(metadataGets()).toEqual([]);
    expect((await rows())[0]).toMatchObject({ id: MOCK_MAILS[0]!.id, unread: 0, first_seen_at: NOW });
  });

  it('remoção fora da janela: mensagens que saem dos 200 mais novos são apagadas', async () => {
    await sync();
    mock.state.google.bulkMail = 195;
    await sync(NOW + 300);
    const ids = new Set((await rows()).map((m) => m.id));
    expect(ids.size).toBe(200);
    for (const m of MOCK_MAILS.slice(0, 5)) expect(ids.has(m.id)).toBe(true);
    for (const m of MOCK_MAILS.slice(5)) expect(ids.has(m.id)).toBe(false);
  });
});

describe('toMailMetadata', () => {
  const res = (from: string) => ({ id: 'x', threadId: 't', snippet: 'a &amp; b &#39;c&#39;', internalDate: '1700000000123', payload: { headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'S' }] } });

  it('From nos três formatos, assunto e listas vazias, snippet com entidades decodificadas e data em segundos', () => {
    expect(toMailMetadata(res('"Prof. Ana Exemplo" <ana@x.org>'))).toMatchObject({ fromName: 'Prof. Ana Exemplo', fromEmail: 'ana@x.org' });
    expect(toMailMetadata(res('Ana <ana@x.org>'))).toMatchObject({ fromName: 'Ana', fromEmail: 'ana@x.org' });
    expect(toMailMetadata(res('ana@x.org'))).toMatchObject({ fromName: 'ana@x.org', fromEmail: 'ana@x.org' });
    expect(toMailMetadata(res('ana@x.org'))).toMatchObject({ subject: 'S', to: [], cc: [], snippet: "a & b 'c'", internalDate: 1700000000, messageIdHeader: null, referencesHeader: null });
  });

  it('sem id, threadId ou internalDate: GoogleParseError email', () => {
    expect(() => toMailMetadata({ threadId: 't', internalDate: '1' })).toThrow(GoogleParseError);
    expect(() => toMailMetadata({ id: 'x', threadId: 't', internalDate: 'abc', payload: { headers: [] } })).toThrow(GoogleParseError);
    expect(() => toMailMetadata({ id: 'x', threadId: 't', internalDate: '1', payload: { headers: 'x' } })).toThrow(GoogleParseError);
  });
});

describe('leitura e marcação', () => {
  it('fetchMailFull pede format=full e devolve o payload; markMailReadRemote remove UNREAD', async () => {
    const full = await fetchMailFull(client, MOCK_MAILS[2]!.id);
    expect(gmailRequests().at(-1)).toBe(`/google/gmail/v1/users/me/messages/${MOCK_MAILS[2]!.id}?format=full`);
    expect(full.payload.parts?.some((p) => p.filename === 'documentos.pdf')).toBe(true);
    await markMailReadRemote(client, MOCK_MAILS[2]!.id);
    expect(mock.state.counters.gmailModifyCalls).toBe(1);
    expect(mock.state.google.readMail.has(MOCK_MAILS[2]!.id)).toBe(true);
  });
});

describe('fetchAttachmentBytes', () => {
  // cliente que falha se for chamado: os dois casos abaixo não podem ir ao Gmail
  const offline = { endpoints: { gmail: 'https://gmail.invalid' }, getJson: () => Promise.reject(new Error('não deveria chamar o Gmail')) } as unknown as GoogleClient;

  it('usa body.data quando o Gmail já mandou o anexo na parte', async () => {
    const data = btoa('oi').replace(/=+$/, '');
    expect(new TextDecoder().decode(await fetchAttachmentBytes(offline, 'm1', { filename: 'a.txt', body: { size: 2, data } }))).toBe('oi');
  });

  it('acima de 25 MB ou sem attachmentId: GoogleParseError, sem chamar o Gmail', async () => {
    await expect(fetchAttachmentBytes(offline, 'm1', { filename: 'grande.zip', body: { size: GMAIL_MAX_DOWNLOAD_BYTES + 1, attachmentId: 'X' } })).rejects.toBeInstanceOf(GoogleParseError);
    await expect(fetchAttachmentBytes(offline, 'm1', { filename: 'sem-id.bin', body: { size: 3 } })).rejects.toBeInstanceOf(GoogleParseError);
  });
});

describe('anexos do Gmail (add-chat-mail-attachments §6)', () => {
  const offline = { endpoints: { gmail: 'https://gmail.invalid' }, getJson: () => Promise.reject(new Error('não deveria chamar o Gmail')) } as unknown as GoogleClient;

  it('fetchAttachmentBytes recusa acima de GMAIL_MAX_DOWNLOAD_BYTES (25 MiB) pelo size e pelos bytes', async () => {
    expect(GMAIL_MAX_DOWNLOAD_BYTES).toBe(26_214_400);
    await expect(fetchAttachmentBytes(offline, 'm1', { filename: 'g.bin', body: { size: GMAIL_MAX_DOWNLOAD_BYTES + 1, attachmentId: 'X' } })).rejects.toBeInstanceOf(GoogleParseError);
    const data = Buffer.alloc(GMAIL_MAX_DOWNLOAD_BYTES + 1).toString('base64url');
    await expect(fetchAttachmentBytes(offline, 'm1', { filename: 'g.bin', body: { size: 1, data } })).rejects.toBeInstanceOf(GoogleParseError);
    const ok = Buffer.alloc(GMAIL_MAX_DOWNLOAD_BYTES).toString('base64url');
    expect((await fetchAttachmentBytes(offline, 'm1', { filename: 'g.bin', body: { size: 1, data: ok } })).length).toBe(GMAIL_MAX_DOWNLOAD_BYTES);
  });

  it('sendMailWithAttachments manda pelo upload multipart do mock, com threadId e o raw', async () => {
    const raw = buildRawMessage({
      from: 'aluno.teste@unipampa.edu.br',
      to: ['ana.exemplo@unipampa.edu.br'],
      cc: [],
      subject: 'Com anexo',
      body: 'Segue.',
      attachments: [{ filename: 'nota.txt', contentType: 'text/plain', bytes: new TextEncoder().encode('abc') }],
    });
    expect(await sendMailWithAttachments(client, raw, 't-1')).toEqual({ id: 'sent-1', threadId: 't-1' });
    expect(await sendMailWithAttachments(client, raw, null)).toEqual({ id: 'sent-2', threadId: 'sent-2' });
    expect(gmailRequests()).toContain('/google/gmail/upload/v1/users/me/messages/send?uploadType=multipart');
    const sent = mock.state.google.sent[0]!;
    expect(sent.threadId).toBe('t-1');
    expect(Buffer.from(sent.raw, 'base64url').toString('utf8')).toBe(raw);
    expect(parseSentRaw(sent.raw)).toMatchObject({ subject: 'Com anexo', body: 'Segue.', attachments: [{ filename: 'nota.txt', size: 3 }] });
  });

  it('400 do Gmail no envio vira GoogleApiError unexpected_status 400', async () => {
    await control.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-gmail-send-reject' }) });
    const err = await sendMailWithAttachments(client, 'From: a@x.br\r\n\r\n', null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect((err as GoogleApiError).status).toBe(400);
  });
});
