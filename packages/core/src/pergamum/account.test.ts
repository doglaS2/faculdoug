// Cliente do Meu Pergamum (design §16.2 da change add-push-notifications), contra o mock e com HTTP falso.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { ParseError } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient, type HttpRequest, type HttpResponse } from '../http/types';
import { PergamumAccountClient, PergamumApiError, PergamumAuthError } from './account';

function fakeHttp(
  respond: (req: HttpRequest) => HttpResponse | Promise<HttpResponse>,
  seen: HttpRequest[] = [],
): HttpClient {
  return {
    async send(req) {
      seen.push(req);
      return respond(req);
    },
    clearCookies: () => Promise.resolve(),
    exportCookies: async () => '{}',
    importCookies: async () => {},
  };
}

function res(status: number, body: unknown): HttpResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    url: 'http://pergamum.test/',
    headers: { 'content-type': 'application/json' },
    bytes: new TextEncoder().encode(text),
    text: () => text,
  };
}

const loan = (over: Record<string, unknown> = {}) => ({
  codExemplar: 1,
  codBibliotecaExemplar: '7',
  descricao: 'Livro Fictício',
  tipoObra: 'Livros',
  dataDevolucaoPrevista: '17/12/2026',
  qtdeRenovacoes: 2,
  reservado: false,
  descBiblioteca: 'Biblioteca Fictícia',
  ...over,
});

let mock: RunningMock;
let client: PergamumAccountClient;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  mock.state.clockNow = Date.parse('2026-12-16T15:00:00Z');
  client = new PergamumAccountClient({
    http: createFetchHttpClient({ userAgent: 'test' }),
    baseUrl: `${mock.url}/pergamum`,
  });
});

describe('PergamumAccountClient contra o mock', () => {
  it('login, refresh rotativo, empréstimos e renovação', async () => {
    const first = await client.login('0000000000', 'senha-teste');
    expect(first.refreshToken).toMatch(/^mock-pergamum-refresh-/);
    const next = await client.refresh(first.refreshToken);
    expect(next.refreshToken).not.toBe(first.refreshToken);
    await expect(client.refresh(first.refreshToken)).rejects.toBeInstanceOf(PergamumAuthError);

    const loans = await client.loans(next.accessToken);
    expect(loans).toHaveLength(3);
    expect(loans[0]).toEqual({
      codExemplar: '900001',
      codBibliotecaExemplar: '7',
      title: 'Livro Fictício de Algoritmos',
      kind: 'Livros',
      library: 'Biblioteca Fictícia do Campus',
      dueDate: '2026-12-17',
      renewals: 0,
      renewalsAllowed: 10,
      reserved: false,
    });
    const results = await client.renew(next.accessToken, [
      { codExemplar: '900001', codBibliotecaExemplar: '7' },
    ]);
    expect(results).toEqual([{ codExemplar: '900001', ok: true, message: 'Renovação efetuada.' }]);
    expect(mock.state.pergamumAccount.renewCalls).toBe(1);
  });

  it('senha errada e refresh recusado viram PergamumAuthError', async () => {
    await expect(client.login('0000000000', 'errada')).rejects.toBeInstanceOf(PergamumAuthError);
    const t = await client.login('0000000000', 'senha-teste');
    await fetch(`${mock.url}/__scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'pergamum-refresh-denied' }),
    });
    await expect(client.refresh(t.refreshToken)).rejects.toMatchObject({
      name: 'PergamumAuthError',
      status: 401,
    });
  });

  it('Pergamum fora do ar vira PergamumApiError(503)', async () => {
    await fetch(`${mock.url}/__scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'pergamum-down' }),
    });
    await expect(client.login('0000000000', 'senha-teste')).rejects.toMatchObject({
      name: 'PergamumApiError',
      status: 503,
    });
  });
});

describe('PergamumAccountClient com HTTP falso', () => {
  const make = (respond: (req: HttpRequest) => HttpResponse | Promise<HttpResponse>, seen?: HttpRequest[]) =>
    new PergamumAccountClient({ http: fakeHttp(respond, seen), baseUrl: 'http://pergamum.test/' });

  it('manda os corpos e cabeçalhos de §16.1, sem seguir redirect', async () => {
    const seen: HttpRequest[] = [];
    const c = make(
      (req) =>
        req.url.endsWith('/api/login')
          ? res(200, { access_token: 'a', refresh_token: 'r' })
          : res(200, { titulos: [], numRenovacoesPermitidas: 10 }),
      seen,
    );
    await c.login('0000000000', 'senha-teste');
    await c.refresh('r0');
    await c.loans('a');
    expect(seen.map((r) => [r.method, r.url, r.redirect])).toEqual([
      ['POST', 'http://pergamum.test/api/login', 'error'],
      ['POST', 'http://pergamum.test/api/login', 'error'],
      ['GET', 'http://pergamum.test/api/emprestimo/titulos-pendentes?showDetails=0', 'error'],
    ]);
    expect(JSON.parse(seen[0]!.body as string)).toEqual({ username: '0000000000', password: 'senha-teste' });
    expect(JSON.parse(seen[1]!.body as string)).toEqual({
      grant_type: 'refresh_token',
      scope: '',
      refresh_token: 'r0',
    });
    expect(seen[2]!.headers?.authorization).toBe('Bearer a');
  });

  it('400 no login é PergamumAuthError; 500 é PergamumApiError; token ausente é PergamumApiError', async () => {
    await expect(make(() => res(400, {})).login('x', 'y')).rejects.toBeInstanceOf(PergamumAuthError);
    await expect(make(() => res(500, {})).refresh('r')).rejects.toBeInstanceOf(PergamumApiError);
    await expect(make(() => res(200, { access_token: 'a' })).refresh('r')).rejects.toBeInstanceOf(
      PergamumApiError,
    );
  });

  it('falha de transporte continua HttpTransportError', async () => {
    const c = make(() => {
      throw new HttpTransportError('timeout', 'timeout');
    });
    await expect(c.loans('a')).rejects.toBeInstanceOf(HttpTransportError);
  });

  it('converte datas, aceita códigos numéricos e reservado em S/N', async () => {
    const c = make(() =>
      res(200, {
        titulos: [loan(), loan({ codExemplar: '2', reservado: 'S', dataDevolucaoPrevista: '01/02/2027' })],
        numRenovacoesPermitidas: '5',
      }),
    );
    const loans = await c.loans('a');
    expect(loans.map((l) => [l.codExemplar, l.dueDate, l.reserved, l.renewalsAllowed, l.renewals])).toEqual([
      ['1', '2026-12-17', false, 5, 2],
      ['2', '2027-02-01', true, 5, 2],
    ]);
  });

  it.each([
    ['sem codExemplar', { titulos: [loan({ codExemplar: undefined })], numRenovacoesPermitidas: 10 }],
    [
      'sem biblioteca do exemplar',
      { titulos: [loan({ codBibliotecaExemplar: '' })], numRenovacoesPermitidas: 10 },
    ],
    [
      'data inválida',
      { titulos: [loan({ dataDevolucaoPrevista: '31/02/2026' })], numRenovacoesPermitidas: 10 },
    ],
    [
      'data em outro formato',
      { titulos: [loan({ dataDevolucaoPrevista: '2026-12-17' })], numRenovacoesPermitidas: 10 },
    ],
    ['sem lista', { numRenovacoesPermitidas: 10 }],
    ['não JSON', '<html>'],
  ])('empréstimos %s: ParseError pergamum_loans', async (_, body) => {
    await expect(make(() => res(200, body)).loans('a')).rejects.toEqual(new ParseError('pergamum_loans'));
  });

  it('renovação: resultado por item, mensagem cortada em 200; status inesperado e corpo quebrado', async () => {
    const long = 'x'.repeat(300);
    const c = make(() => res(200, [{ sucesso: false, exemplar: 5, mensagem: long }]));
    expect(await c.renew('a', [{ codExemplar: '5', codBibliotecaExemplar: '7' }])).toEqual([
      { codExemplar: '5', ok: false, message: 'x'.repeat(200) },
    ]);
    await expect(make(() => res(502, {})).renew('a', [])).rejects.toBeInstanceOf(PergamumApiError);
    await expect(make(() => res(200, { nada: 1 })).renew('a', [])).rejects.toEqual(
      new ParseError('pergamum_renew'),
    );
  });
});
