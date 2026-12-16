import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { AuthError, GuriUnavailable, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { startTestServer } from '../http/test-server';
import { HttpTransportError } from '../http/types';
import { GURI_DEFAULT_BASE_URL, GuriClient, isGuriSessionExpired, isGuriUnavailablePage } from './client';

let mock: RunningMock;
const control = createFetchHttpClient({ userAgent: 'test' });

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await control.send({ method: 'POST', url: `${mock.url}/__reset` });
});

const scenario = (name: string) =>
  control.send({
    method: 'POST',
    url: `${mock.url}/__scenario`,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });

const client = () => new GuriClient({ baseUrl: `${mock.url}/guri`, http: createFetchHttpClient({ userAgent: 'test' }) });

describe('GuriClient (contra o mock)', () => {
  it('login válido segue o Location: e fica autenticado', async () => {
    const g = client();
    await g.login('0000000000', 'senha-teste');
    const painel = await g.page('/pta/painel');
    expect(painel.url).toBe(`${mock.url}/guri/pta/painel`);
    expect(painel.html).toContain('Painel do Aluno');
  });

  it('senha errada lança invalid_credentials', async () => {
    const err = await client()
      .login('0000000000', 'errada')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect((err as AuthError).code).toBe('invalid_credentials');
  });

  it('cenário captcha lança captcha_required', async () => {
    await scenario('captcha');
    await expect(client().login('0000000000', 'senha-teste')).rejects.toMatchObject({ code: 'captcha_required' });
  });

  it('GURI fora do ar (HTTP 500, corpo vazio) lança login_unexpected, não invalid_credentials', async () => {
    const down = {
      clearCookies: async () => {},
      exportCookies: async () => '{}',
      importCookies: async () => {},
      send: async (req: { url: string }) => ({
        status: 500,
        url: req.url,
        headers: {},
        bytes: new Uint8Array(),
        text: () => '',
      }),
    };
    const g = new GuriClient({ baseUrl: `${mock.url}/guri`, http: down });
    await expect(g.login('0000000000', 'senha-teste')).rejects.toMatchObject({ code: 'login_unexpected' });
  });

  it('cenário invalid-credentials lança invalid_credentials', async () => {
    await scenario('invalid-credentials');
    await expect(client().login('0000000000', 'senha-teste')).rejects.toMatchObject({ code: 'invalid_credentials' });
  });

  it('sessão expirada lança SessionExpired e hasSession fica false, sem POST de login', async () => {
    const g = client();
    await g.login('0000000000', 'senha-teste');
    expect(g.hasSession).toBe(true);
    await scenario('expired-session');
    const before = mock.state.counters.guriLoginPosts;
    await expect(g.page('/pta/painel')).rejects.toBeInstanceOf(SessionExpired);
    expect(g.hasSession).toBe(false);
    expect(mock.state.counters.guriLoginPosts).toBe(before);
  });

  it('página 503 lança HttpTransportError', async () => {
    const down = {
      clearCookies: async () => {},
      exportCookies: async () => '{}',
      importCookies: async () => {},
      send: async (req: { url: string }) => ({
        status: 503,
        url: req.url,
        headers: {},
        bytes: new Uint8Array(),
        text: () => 'Service Unavailable',
      }),
    };
    const g = new GuriClient({ baseUrl: `${mock.url}/guri`, http: down });
    const err = await g.page('/pta/painel').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpTransportError);
    expect((err as HttpTransportError).kind).toBe('network');
  });

  it('GURI fora do ar: 5xx, corpo vazio, timeout e rede viram GuriUnavailable com o motivo', async () => {
    const http = (send: (req: { url: string }) => Promise<unknown>) => ({
      clearCookies: async () => {},
      exportCookies: async () => '{}',
      importCookies: async () => {},
      send,
    });
    const res = (status: number, body: string) => async (req: { url: string }) => ({
      status,
      url: req.url,
      headers: {},
      bytes: new Uint8Array(),
      text: () => body,
    });
    const cases = [
      [res(500, ''), 'status'],
      [res(200, '  \n'), 'empty'],
      [async () => Promise.reject(new HttpTransportError('timeout', 'lento')), 'timeout'],
      [async () => Promise.reject(new HttpTransportError('network', 'recusado')), 'network'],
    ] as const;
    for (const [send, reason] of cases) {
      const g = new GuriClient({ baseUrl: `${mock.url}/guri`, http: http(send) as never });
      const err = await g.page('/pta/diario/').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GuriUnavailable);
      expect(err).toBeInstanceOf(HttpTransportError);
      expect((err as GuriUnavailable).reason).toBe(reason);
      expect((err as Error).message).toBe('guri_unavailable');
    }
    const redirect = new GuriClient({
      baseUrl: `${mock.url}/guri`,
      http: http(async () => Promise.reject(new HttpTransportError('unexpected_redirect', 'x'))) as never,
    });
    const err = await redirect.page('/pta/diario/').catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(GuriUnavailable);
  });

  it('isGuriUnavailablePage: vazio, manutenção e HTML sem o título do GURI; página do GURI não', () => {
    expect(isGuriUnavailablePage('')).toBe(true);
    expect(isGuriUnavailablePage('<html><head><title>GURI - Login</title></head><body>Sistema em manutenção</body></html>')).toBe(true);
    expect(isGuriUnavailablePage('<html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>')).toBe(true);
    expect(isGuriUnavailablePage('<html><head><title>Aviso</title></head><body>Volte mais tarde</body></html>')).toBe(true);
    expect(isGuriUnavailablePage('<html><head><title>GURI - Login</title></head><body><table></table></body></html>')).toBe(false);
  });

  it('restore e página funcionam com o jar exportado de outro cliente', async () => {
    const g1 = client();
    await g1.login('0000000000', 'senha-teste');
    const exported = await g1.http.exportCookies();
    const g2 = client();
    await g2.restore(exported);
    expect(g2.hasSession).toBe(true);
    const painel = await g2.page('/pta/painel');
    expect(painel.url).toBe(`${mock.url}/guri/pta/painel`);
    expect(painel.html).toContain('Painel do Aluno');
  });

  it('logout chama ptl/sistema/logout', async () => {
    const g = client();
    await g.login('0000000000', 'senha-teste');
    await g.logout();
    expect(g.hasSession).toBe(false);
    expect(mock.state.counters.guriLogouts).toBe(1);
    await expect(g.page('/pta/painel')).rejects.toBeInstanceOf(SessionExpired);
  });
});

describe('isGuriSessionExpired', () => {
  it('painel com título "GURI - Login" e sem input de senha é sessão válida', () => {
    expect(
      isGuriSessionExpired({
        url: 'https://guri.test/pta/painel',
        html: '<html><head><title>GURI - Login</title></head><body>Painel</body></html>',
      }),
    ).toBe(false);
  });

  it('URL final em mensagemNaoLogado é sessão expirada', () => {
    expect(isGuriSessionExpired({ url: 'https://guri.test/ptl/sistema/mensagemNaoLogado/normal', html: '' })).toBe(true);
  });

  it("input name='senha' ou name=\"senha\" é sessão expirada", () => {
    expect(isGuriSessionExpired({ url: 'https://guri.test/', html: "<input name='senha'>" })).toBe(true);
    expect(isGuriSessionExpired({ url: 'https://guri.test/', html: '<input name="senha">' })).toBe(true);
  });

  it('base padrão e criação do cliente HTTP próprio', () => {
    const g = new GuriClient();
    expect(g.baseUrl).toBe(GURI_DEFAULT_BASE_URL);
    expect(g.url('/pta/diario/')).toBe('https://guri.unipampa.edu.br/pta/diario/');
  });
});

describe('redirect para outra origem (design §8.1 da change harden-pentest-findings)', () => {
  it('o cliente padrão recusa um 302 de um servidor de teste local para outra porta', async () => {
    const other = await startTestServer((req, res) => res.end('outra origem'));
    const srv = await startTestServer((req, res) => {
      res.writeHead(302, { location: `${other.base}/destino` });
      res.end();
    });
    try {
      const client = new GuriClient({ baseUrl: srv.base });
      const err = await client.http.send({ method: 'GET', url: `${srv.base}/x` }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpTransportError);
      expect((err as HttpTransportError).kind).toBe('unexpected_redirect');
      expect(other.hits).toHaveLength(0);
    } finally {
      await srv.close();
      await other.close();
    }
  });
});
