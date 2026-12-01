import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectMockGoogle } from '../packages/mock-unipampa/src/google-data';
import { startMock, type RunningMock } from '../packages/mock-unipampa/src/server';
import { createFetchHttpClient, googleEndpoints, singleGoogleHttp } from '../packages/core/src/index';
import { GoogleCredentialStore } from '../apps/server/src/google/credentials';
import { formatSmokeGoogleLine, NO_GOOGLE_MESSAGE, runSmokeGoogle } from './smoke-google';

let mock: RunningMock;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
});

async function smoke(scopes?: string[]) {
  const store = new GoogleCredentialStore('memory');
  const t = await connectMockGoogle(mock.url, { scopes });
  store.client.save({ clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' });
  store.token.save({ refreshToken: t.refreshToken, scopes: t.scopes, email: 'aluno.teste@unipampa.edu.br', sub: '100000000000000000001' });
  const lines: string[] = [];
  const code = await runSmokeGoogle({
    store,
    endpoints: googleEndpoints(`${mock.url}/google`),
    http: singleGoogleHttp(createFetchHttpClient({ userAgent: 'test' })),
    print: (l) => lines.push(l),
  });
  return { code, lines, refreshToken: t.refreshToken };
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

  it('nunca chama modify, send ou create: só GETs de API', async () => {
    await smoke();
    expect(mock.state.google.requests.every((r) => r.startsWith('/google/calendar/v3/'))).toBe(true);
  });

  it('refresh revogado: refresh=fail e código ≠ 0, sem mensagem de erro', async () => {
    const store = new GoogleCredentialStore('memory');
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
    const code = await runSmokeGoogle({ store: new GoogleCredentialStore('memory'), endpoints: googleEndpoints(), http: singleGoogleHttp(createFetchHttpClient({ userAgent: 't' })), print: (l) => lines.push(l) });
    expect(code).toBe(2);
    expect(lines).toEqual([NO_GOOGLE_MESSAGE]);
  });

  it('allowlist: chave desconhecida ou número inválido lança', () => {
    expect(() => formatSmokeGoogleLine('email' as never, 1)).toThrow();
    expect(() => formatSmokeGoogleLine('events', Number.NaN)).toThrow();
  });
});
