import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { AuthError, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { GURI_DEFAULT_BASE_URL, GuriClient, isGuriSessionExpired } from './client';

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

  it('expired-session: redirect para mensagemNaoLogado leva a um re-login e uma repetição', async () => {
    const g = client();
    await g.login('0000000000', 'senha-teste');
    await scenario('expired-session');
    const before = mock.state.counters.guriLoginPosts;
    const painel = await g.page('/pta/painel');
    expect(painel.url).toBe(`${mock.url}/guri/pta/painel`);
    expect(mock.state.counters.guriLoginPosts - before).toBe(1);
  });

  it('sem credencial, sessão expirada vira SessionExpired', async () => {
    await expect(client().page('/pta/painel')).rejects.toBeInstanceOf(SessionExpired);
  });

  it('se o re-login não resolver, a segunda expiração chega ao chamador', async () => {
    const g = client();
    await g.login('0000000000', 'senha-teste');
    // a página de login tem o input senha: sempre parece sessão expirada
    await expect(g.page('/')).rejects.toBeInstanceOf(SessionExpired);
    g.forget();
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
