// R1.4: leitura dos relatórios do GURI contra o mock (design.md §4.1 e §12 de add-academic-record).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { ParseError, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import type { HttpClient, HttpRequest, HttpResponse } from '../http/types';
import { GuriClient } from './client';
import { fetchGuriReport, GURI_REPORT_TIMEOUT_MS } from './reports';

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

/** Cliente HTTP real que registra cada requisição e deixa o teste mexer antes do envio ou na resposta. */
function recording(
  hooks: {
    before?: (req: HttpRequest) => void;
    after?: (req: HttpRequest, res: HttpResponse) => HttpResponse;
  } = {},
) {
  const inner = createFetchHttpClient({ userAgent: 'test' });
  const requests: HttpRequest[] = [];
  const http: HttpClient = {
    clearCookies: () => inner.clearCookies(),
    exportCookies: () => inner.exportCookies(),
    importCookies: (s) => inner.importCookies(s),
    send: async (req) => {
      requests.push(req);
      hooks.before?.(req);
      const res = await inner.send(req);
      return hooks.after ? hooks.after(req, res) : res;
    },
  };
  return { http, requests };
}

async function loggedClient(http: HttpClient) {
  const g = new GuriClient({ baseUrl: `${mock.url}/guri`, http });
  await g.login('0000000000', 'senha-teste');
  return g;
}

const isReportPost = (r: HttpRequest) =>
  r.method === 'POST' && r.url.endsWith('pta/relatorios/geraRelatorio');
const isReportGet = (r: HttpRequest) =>
  r.method === 'GET' && r.url.includes('pta/relatorios/visualizaRelatorio/');

describe('fetchGuriReport (contra o mock)', () => {
  it('multipart com hdnRelatorio, e chkIntegral[] 1, 2 e 3 só no relatório 5; devolve o HTML do redirect', async () => {
    const { http, requests } = recording();
    const g = await loggedClient(http);
    expect(await fetchGuriReport(g, 5)).toContain('Integralização Curricular');
    expect(await fetchGuriReport(g, 4)).toContain('Histórico Escolar');
    expect(mock.state.guri.reportPosts).toEqual([
      { multipart: true, hdnRelatorio: '5', chkIntegral: ['1', '2', '3'] },
      { multipart: true, hdnRelatorio: '4', chkIntegral: [] },
    ]);
    const post = requests.find(isReportPost)!;
    expect(post.headers).toMatchObject({ 'X-Requested-With': 'XMLHttpRequest' });
    expect(post.body).toBeInstanceOf(FormData);
  });

  it('o GET do relatório tem prazo próprio de GURI_REPORT_TIMEOUT_MS, porque o GURI leva mais de 45 s para gerar', async () => {
    const { http, requests } = recording();
    const g = await loggedClient(http);
    await fetchGuriReport(g, 5);
    expect(GURI_REPORT_TIMEOUT_MS).toBe(180_000);
    expect(requests.find(isReportGet)!.timeoutMs).toBe(GURI_REPORT_TIMEOUT_MS);
    // O POST que pede o relatório responde rápido e fica no prazo padrão do cliente.
    expect(requests.find(isReportPost)!.timeoutMs).toBeUndefined();
  });

  it('sessão expirada no POST faz re-login uma vez e repete o POST, com o corpo recriado', async () => {
    const { http, requests } = recording();
    const g = await loggedClient(http);
    await scenario('expired-session');
    const logins = mock.state.counters.guriLoginPosts;
    expect(await fetchGuriReport(g, 5)).toContain('Integralização Curricular');
    expect(mock.state.counters.guriLoginPosts - logins).toBe(1);
    const posts = requests.filter(isReportPost);
    expect(posts).toHaveLength(2);
    expect(posts[0]!.body).not.toBe(posts[1]!.body);
    // A primeira tentativa caiu no redirect de sessão; só a repetição chegou ao mock.
    expect(mock.state.guri.reportPosts).toHaveLength(1);
  });

  it('sessão expirada no GET do relatório faz re-login uma vez e repete o GET', async () => {
    let expireOnce = true;
    const { http, requests } = recording({
      before: (req) => {
        if (isReportGet(req) && expireOnce) {
          expireOnce = false;
          mock.state.guriExpireNextPage = true;
        }
      },
    });
    const g = await loggedClient(http);
    const logins = mock.state.counters.guriLoginPosts;
    expect(await fetchGuriReport(g, 4)).toContain('Histórico Escolar');
    expect(mock.state.counters.guriLoginPosts - logins).toBe(1);
    expect(requests.filter(isReportGet)).toHaveLength(2);
    expect(requests.filter(isReportPost)).toHaveLength(1);
  });

  it('sem credencial, a sessão expirada vira SessionExpired', async () => {
    const g = new GuriClient({
      baseUrl: `${mock.url}/guri`,
      http: createFetchHttpClient({ userAgent: 'test' }),
    });
    await expect(fetchGuriReport(g, 5)).rejects.toBeInstanceOf(SessionExpired);
  });

  it('resposta do POST que não é JSON, ou sem redirect, vira ParseError do relatório, sem GET', async () => {
    for (const [body, n, page] of [
      ['<html>erro</html>', 5, 'integralizacao'],
      ['{"ocorrencia":"Erro"}', 4, 'historico'],
    ] as const) {
      const { http, requests } = recording({
        after: (req, res) =>
          isReportPost(req) ? { ...res, text: () => body, bytes: new TextEncoder().encode(body) } : res,
      });
      const g = await loggedClient(http);
      const err = await fetchGuriReport(g, n).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ParseError);
      expect((err as ParseError).page).toBe(page);
      expect(requests.filter(isReportGet)).toEqual([]);
    }
  });

  it('redirect fora do prefixo do GURI (guri-report-bad-redirect) vira ParseError sem GET para o outro host, e a URL não vai na mensagem', async () => {
    const { http, requests } = recording();
    const g = await loggedClient(http);
    await scenario('guri-report-bad-redirect');
    const err = await fetchGuriReport(g, 5).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ParseError);
    expect((err as ParseError).page).toBe('integralizacao');
    expect((err as Error).message).toBe('parse_integralizacao');
    expect(requests.some((r) => r.url.includes('outro-host.invalid'))).toBe(false);
    expect(requests.filter(isReportGet)).toEqual([]);
  });
});
