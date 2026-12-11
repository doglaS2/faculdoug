import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb } from '../apps/server/src/db-node';
import { connectMockGoogle } from '../packages/mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../packages/mock-unipampa/src/server';
import { createFetchHttpClient, googleEndpoints, runMigrations, setMeta, singleGoogleHttp } from '../packages/core/src/index';
import type { KeyringEntry } from '../apps/server/src/credentials';
import { clientSlot, tokenSlot } from '../apps/server/src/google/credentials';
import { formatSmokeGoogleLine, NO_GOOGLE_MESSAGE, parseSmokeGoogleArgs, runSmokeGoogle } from './smoke-google';

let mock: RunningMock;

/** Entrada de cofre em memória, só deste teste. */
function memoryEntry(): KeyringEntry {
  let value: string | null = null;
  return {
    getPassword: () => value,
    setPassword: (v) => {
      value = v;
    },
    deletePassword: () => {
      const had = value !== null;
      value = null;
      return had;
    },
  };
}

/** Os dois slots que o smoke lê, vazios. */
function emptyStore() {
  return { client: clientSlot(memoryEntry()), token: tokenSlot(memoryEntry()) };
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
});

const GMAIL_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/gmail.modify'];

async function smoke(scopes?: string[], appDbPath?: string) {
  const store = emptyStore();
  const t = await connectMockGoogle(mock.url, { scopes });
  store.client.save({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' });
  store.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: 'aluno.teste@unipampa.edu.br', sub: '100000000000000000001' });
  const lines: string[] = [];
  const code = await runSmokeGoogle({
    store,
    endpoints: googleEndpoints(`${mock.url}/google`),
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    print: (l) => lines.push(l),
    appDbPath,
  });
  return { code, lines, refreshToken: t.refreshToken };
}

/** Banco do app fictício com as cadeiras do termo atual (para "assunto cita uma cadeira"). */
async function appDb(): Promise<{ path: string; dispose: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'faculdoug-smoke-'));
  const path = join(dir, 'faculdoug.db');
  const db = openNodeDb(path);
  await runMigrations(db);
  await setMeta(db, 'current_term', '2026-2');
  await setMeta(db, 'current_term_source', 'guri');
  for (const [id, name] of [[101, '447001-ESTRUTURAS DE DADOS II'], [103, '447003-ENGENHARIA DE SOFTWARE I']] as const) {
    await db.run('INSERT INTO courses (id, shortname, fullname, term_year, term_period, view_url, updated_at) VALUES (?, ?, ?, 2026, 2, ?, 1)', [id, name, name, 'https://exemplo.org']);
  }
  db.close();
  return { path, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

describe('smoke:google contra o mock', () => {
  it('imprime só chaves de contagem e booleanos, sem e-mail, título, link ou token', async () => {
    const { code, lines, refreshToken } = await smoke();
    expect(code).toBe(0);
    expect(lines).toEqual([
      'refresh=ok',
      'grantedFeatures.agenda=true',
      'grantedFeatures.email=false',
      'grantedFeatures.chat=false',
      'calendars=2',
      'events=4',
      'invitesPending=1',
      'withMeet=2',
    ]);
    const all = lines.join('\n');
    for (const line of lines) expect(line).toMatch(/^[A-Za-z.]+=(\d+|true|false|ok|fail)$/);
    for (const leak of ['@', 'Reunião', 'Aluno Teste', 'https:', 'mock-', refreshToken]) expect(all).not.toContain(leak);
  });

  it('G2: com o e-mail concedido, inboxWindow, unread e byCategory com as regras e cadeiras do banco do app (só leitura)', async () => {
    const db = await appDb();
    try {
      const { code, lines } = await smoke(GMAIL_SCOPES, db.path);
      expect(code).toBe(0);
      expect(lines.slice(1, 4)).toEqual(['grantedFeatures.agenda=true', 'grantedFeatures.email=true', 'grantedFeatures.chat=false']);
      expect(lines.slice(8)).toEqual(['inboxWindow=9', 'unread=4', 'byCategory.professores=2', 'byCategory.coordenacao=2', 'byCategory.secretaria=1', 'byCategory.outros=4']);
      const all = lines.join('\n');
      for (const line of lines) expect(line).toMatch(/^[A-Za-z.]+=(\d+|true|false|ok|fail)$/);
      for (const leak of ['@', 'Lista 3', 'Ana', 'matrícula', 'https:']) expect(all).not.toContain(leak);
      expect(mock.state.counters.gmailModifyCalls).toBe(0);
      expect(mock.state.counters.gmailSendCalls).toBe(0);
      expect(mock.state.google.requests.some((r) => /\/(modify|send)\b/.test(r))).toBe(false);
    } finally {
      db.dispose();
    }
  });

  it('G2: sem banco do app, as regras-semente classificam (sem cadeiras, nada cai em Professores)', async () => {
    const { lines } = await smoke(GMAIL_SCOPES, join(tmpdir(), 'nao-existe-faculdoug.db'));
    expect(lines.slice(-4)).toEqual(['byCategory.professores=0', 'byCategory.coordenacao=2', 'byCategory.secretaria=1', 'byCategory.outros=6']);
  });

  it('G2: Gmail fora do ar: inboxWindow=fail e código ≠ 0', async () => {
    await fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-gmail-down' }) });
    const { code, lines } = await smoke(GMAIL_SCOPES);
    expect(code).toBe(1);
    expect(lines.at(-1)).toBe('inboxWindow=fail');
  });

  it('G4: com o Chat concedido, spaces, byType, messagesSample e selfIdMatches; nunca chama create', async () => {
    const scopes = [...GMAIL_SCOPES, 'https://www.googleapis.com/auth/chat.spaces.readonly', 'https://www.googleapis.com/auth/chat.messages.readonly', 'https://www.googleapis.com/auth/chat.messages.create'];
    const { code, lines } = await smoke(scopes);
    expect(code).toBe(0);
    expect(lines).toContain('grantedFeatures.chat=true');
    expect(lines.slice(-6)).toEqual(['spaces=4', 'byType.dm=2', 'byType.group=1', 'byType.space=1', 'messagesSample=10', 'selfIdMatches=true']);
    for (const line of lines) expect(line).toMatch(/^[A-Za-z.]+=(\d+|true|false|ok|fail)$/);
    const all = lines.join('\n');
    for (const leak of ['Colega', 'Trabalho', 'users/', 'spaces/']) expect(all).not.toContain(leak);
    expect(mock.state.counters.chatCreateCalls).toBe(0);
  });

  it('G4: token de outra conta (sub diferente): selfIdMatches=false', async () => {
    const store = emptyStore();
    const scopes = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/chat.spaces.readonly', 'https://www.googleapis.com/auth/chat.messages.readonly', 'https://www.googleapis.com/auth/chat.messages.create'];
    const t = await connectMockGoogle(mock.url, { scopes });
    store.client.save({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' });
    store.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: 'outra.conta@unipampa.edu.br', sub: '100000000000000000002' });
    const lines: string[] = [];
    await runSmokeGoogle({ store, endpoints: googleEndpoints(`${mock.url}/google`), http: singleGoogleHttp(createFetchHttpClient({ userAgent: 't' })), print: (l) => lines.push(l) });
    expect(lines.at(-1)).toBe('selfIdMatches=false');
  });

  it('nunca chama modify, send ou create: só GETs de API', async () => {
    await smoke();
    expect(mock.state.google.requests.every((r) => r.startsWith('/google/calendar/v3/'))).toBe(true);
  });

  it('refresh revogado: refresh=fail e código ≠ 0, sem mensagem de erro', async () => {
    const store = emptyStore();
    const t = await connectMockGoogle(mock.url);
    store.client.save({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' });
    store.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: 'aluno.teste@unipampa.edu.br', sub: '1' });
    await fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'google-revoked' }) });
    const lines: string[] = [];
    const code = await runSmokeGoogle({ store, endpoints: googleEndpoints(`${mock.url}/google`), http: singleGoogleHttp(createFetchHttpClient({ userAgent: 't' })), print: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines).toEqual(['refresh=fail']);
  });

  it('sem a Agenda concedida: código ≠ 0 depois dos booleanos', async () => {
    const { code, lines } = await smoke(['openid', 'email']);
    expect(code).toBe(1);
    expect(lines).toContain('grantedFeatures.agenda=false');
    expect(lines.some((l) => l.startsWith('events='))).toBe(false);
  });

  it('sem cliente ou token: mensagem fixa e código 2', async () => {
    const lines: string[] = [];
    const code = await runSmokeGoogle({ store: emptyStore(), endpoints: googleEndpoints(), http: singleGoogleHttp(createFetchHttpClient({ userAgent: 't' })), print: (l) => lines.push(l) });
    expect(code).toBe(2);
    expect(lines).toEqual([NO_GOOGLE_MESSAGE]);
  });

  it('allowlist: chave desconhecida ou número inválido lança', () => {
    expect(() => formatSmokeGoogleLine('email' as never, 1)).toThrow();
    expect(() => formatSmokeGoogleLine('events', Number.NaN)).toThrow();
  });
});

describe('parseSmokeGoogleArgs (design §15 da change add-multi-user-sessions)', () => {
  it('--user obrigatório, --key-stdin opcional, em qualquer ordem', () => {
    expect(parseSmokeGoogleArgs(['--user', '0000000000'])).toEqual({ user: '0000000000', keyStdin: false });
    expect(parseSmokeGoogleArgs(['--key-stdin', '--user', '0000000000'])).toEqual({ user: '0000000000', keyStdin: true });
  });
  it('sem --user, matrícula inválida, repetida, desconhecida ou --submission-form: null', () => {
    for (const bad of [[], ['--key-stdin'], ['--user', 'abc'], ['--user'], ['--user', '0000000000', '--user', '0000000001'], ['--user', '0000000000', '--submission-form', '5011'], ['--x']]) {
      expect(parseSmokeGoogleArgs(bad)).toBeNull();
    }
  });
});
