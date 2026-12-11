import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { ParseError, PergamumStatusError } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { HttpTransportError, type HttpClient, type HttpRequest, type HttpResponse } from '../http/types';
import { PergamumClient } from './client';

function fakeHttp(respond: (req: HttpRequest) => HttpResponse | Promise<HttpResponse>): HttpClient {
  return {
    async send(req) {
      return respond(req);
    },
    clearCookies: () => Promise.resolve(),
    exportCookies: async () => '{}',
    importCookies: async () => {},
  };
}

function makeRes(status: number, body: string, contentType = 'application/json; charset=utf-8'): HttpResponse {
  const bytes = new TextEncoder().encode(body);
  return {
    status,
    url: 'http://pergamum.test/',
    headers: { 'content-type': contentType },
    bytes,
    text: () => body,
  };
}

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

describe('PergamumClient (design §1, §2, §8)', () => {
  it('busca mapeia os campos, manda lang: 1 e user-agent, e usa sid diferente em duas chamadas seguidas', async () => {
    const ua = 'faculdoug-test/1.0';
    let nextSid = 1_500_000;
    const client = new PergamumClient({
      http: createFetchHttpClient({ userAgent: ua }),
      baseUrl: `${mock.url}/pergamum/`,
      randomId: () => ++nextSid,
    });

    const first = await client.search('dados', 1);
    const second = await client.search('dados', 2);

    expect(first.total).toBe(12);
    expect(first.records).toHaveLength(10);
    expect(first.records[0]).toEqual({
      cod_acervo: '900001',
      obra: 'Algoritmos e dados fictícios - 1. ed. / 2020',
      autor: 'AUTOR TESTE',
      ano_publicacao: '2020',
      desc_tipo_obra: '( Livros )',
    });
    expect(second.total).toBe(12);
    expect(second.records).toHaveLength(2);

    expect(mock.state.pergamumRequests).toHaveLength(2);
    const [r1, r2] = mock.state.pergamumRequests;
    expect(r1!.headers.lang).toBe('1');
    expect(r1!.headers['user-agent']).toBe(ua);
    expect(r1!.headers.accept).toBe('application/json');
    expect(r1!.query).toMatchObject({
      termo_pesquisa: 'dados',
      coluna_um: 'LIVRE',
      page: '1',
      perPage: '10',
      orderBy: 'obra',
      direction: 'C',
    });
    const sid1 = r1!.path.split('/').at(-1);
    const sid2 = r2!.path.split('/').at(-1);
    expect(sid1).toBe('1500001');
    expect(sid2).toBe('1500002');
    expect(sid1).not.toBe(sid2);
  });

  it('busca com 409 devolve { total: 0, records: [] }', async () => {
    const client = new PergamumClient({
      http: createFetchHttpClient({ userAgent: 't' }),
      baseUrl: `${mock.url}/pergamum/`,
    });
    await expect(client.search('termo-inexistente-xyz', 1)).resolves.toEqual({ total: 0, records: [] });
  });

  it('copies mapeia os grupos e exemplares no 200 e devolve null para código desconhecido', async () => {
    const client = new PergamumClient({
      http: createFetchHttpClient({ userAgent: 't' }),
      baseUrl: `${mock.url}/pergamum/`,
    });
    const groups = await client.copies('900002');
    expect(groups).toEqual([
      {
        descLibrary: 'Alegrete   ',
        copies: [
          {
            volume: null,
            desc_situacao: 'Normal',
            desc_local_exemplar: 'Disponível no acervo',
            data_dev_prevista_web: null,
          },
          {
            volume: null,
            desc_situacao: 'Consulta local',
            desc_local_exemplar: 'Disponível no acervo',
            data_dev_prevista_web: null,
          },
          {
            volume: null,
            desc_situacao: 'Emprestado',
            desc_local_exemplar: 'Emprestado',
            data_dev_prevista_web: '14/12/2026 00:00:00',
          },
        ],
      },
    ]);
    await expect(client.copies('9999999')).resolves.toBeNull();
  });

  it('courseBibliography mapeia os 3 registros de AL9001, devolve [] para AL9002 (409), usa coluna_um=DISCIPLINA e sid novo', async () => {
    let nextSid = 2_000_000;
    const client = new PergamumClient({
      http: createFetchHttpClient({ userAgent: 't' }),
      baseUrl: `${mock.url}/pergamum/`,
      randomId: () => ++nextSid,
    });

    const al9001 = await client.courseBibliography('AL9001');
    const al9002 = await client.courseBibliography('AL9002');

    expect(al9001.map((r) => r.cod_acervo)).toEqual(['900002', '900006', '900003']);
    expect(al9002).toEqual([]);
    expect(mock.state.pergamumRequests).toHaveLength(2);
    const [r1, r2] = mock.state.pergamumRequests;
    expect(r1!.query).toMatchObject({
      tipo_termos: '99',
      coluna_um: 'DISCIPLINA',
      termo_pesquisa: 'AL9001',
      condicao_um: 'AND',
      page: '1',
      perPage: '100',
      orderBy: 'obra',
      direction: 'C',
    });
    expect(r2!.query.coluna_um).toBe('DISCIPLINA');
    expect(r1!.path.split('/').at(-1)).not.toBe(r2!.path.split('/').at(-1));
  });

  it('nenhuma requisição do cliente leva o header authorization', async () => {
    const client = new PergamumClient({
      http: createFetchHttpClient({ userAgent: 't' }),
      baseUrl: `${mock.url}/pergamum/`,
    });
    await client.search('dados', 1);
    await client.copies('900002');
    await client.courseBibliography('AL9001');
    expect(mock.state.pergamumRequests).toHaveLength(3);
    for (const req of mock.state.pergamumRequests) {
      expect(req.headers.authorization).toBeUndefined();
    }
  });

  it('um 302 em qualquer chamada vira HttpTransportError(unexpected_redirect) e confere redirect: error', async () => {
    const redirects: (HttpRequest['redirect'])[] = [];
    const client = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp((req) => {
        redirects.push(req.redirect);
        if (req.redirect === 'error') {
          throw new HttpTransportError('unexpected_redirect', '302 recusado');
        }
        return makeRes(200, '{}');
      }),
    });

    await expect(client.search('dados', 1)).rejects.toMatchObject({ name: 'HttpTransportError', kind: 'unexpected_redirect' });
    await expect(client.copies('900001')).rejects.toMatchObject({ name: 'HttpTransportError', kind: 'unexpected_redirect' });
    await expect(client.courseBibliography('AL9001')).rejects.toMatchObject({
      name: 'HttpTransportError',
      kind: 'unexpected_redirect',
    });
    expect(redirects).toEqual(['error', 'error', 'error']);
  });

  it('no cenário pergamum-down, a busca vira PergamumStatusError(503)', async () => {
    await fetch(`${mock.url}/__scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'pergamum-down' }),
    });
    const client = new PergamumClient({
      http: createFetchHttpClient({ userAgent: 't' }),
      baseUrl: `${mock.url}/pergamum/`,
    });
    await expect(client.search('dados', 1)).rejects.toEqual(expect.objectContaining({ name: 'PergamumStatusError', status: 503 }));
    await expect(client.search('dados', 1)).rejects.toBeInstanceOf(PergamumStatusError);
  });

  it('403 HTML -> PergamumStatusError(403), 409 outro corpo -> PergamumStatusError(409), JSON sem cod_acervo -> ParseError(pergamum_search)', async () => {
    const html403 = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp(() => makeRes(403, '<html><body>Firewall</body></html>', 'text/html')),
    });
    await expect(html403.search('dados', 1)).rejects.toMatchObject({ name: 'PergamumStatusError', status: 403 });

    const other409 = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp(() => makeRes(409, JSON.stringify({ message: 'Conflito de sessão' }))),
    });
    await expect(other409.search('dados', 1)).rejects.toMatchObject({ name: 'PergamumStatusError', status: 409 });

    const missingField = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp(() =>
        makeRes(200, JSON.stringify({ totalRegistros: 1, registros: [{ obra: 'Sem código', desc_tipo_obra: '( Livros )' }] })),
      ),
    });
    await expect(missingField.search('dados', 1)).rejects.toEqual(new ParseError('pergamum_search'));
  });

  it('200 com content-type não JSON vira PergamumStatusError(200) e payloads malformados de copies/bibliography viram ParseError', async () => {
    const html200 = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp(() => makeRes(200, '<html>ok</html>', 'text/html')),
    });
    await expect(html200.copies('900001')).rejects.toMatchObject({ name: 'PergamumStatusError', status: 200 });

    const badCopies = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp(() => makeRes(200, JSON.stringify({ data: { copies: [{ descLibrary: '   ', copies: [] }] } }))),
    });
    await expect(badCopies.copies('900001')).rejects.toEqual(new ParseError('pergamum_copies'));

    const badBib = new PergamumClient({
      baseUrl: 'https://pergamum.test/',
      http: fakeHttp(() => makeRes(200, 'not-json')),
    });
    await expect(badBib.courseBibliography('AL9001')).rejects.toEqual(new ParseError('pergamum_bibliography'));
  });
});
