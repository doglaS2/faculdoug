// Meu Pergamum fictício (design §16.7 da change add-push-notifications): login, refresh rotativo, empréstimos
// e renovação que só muda o mock.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from './server';

let mock: RunningMock;
const NOW = Date.parse('2026-12-16T15:00:00Z'); // 12:00 em São Paulo

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  mock.state.clockNow = NOW;
});

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${mock.url}/pergamum${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
const scenario = (name: string) => fetch(`${mock.url}/__scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

interface Tokens {
  token_type: string;
  expires_in: number;
  access_token: string;
  refresh_token: string;
}

async function login(): Promise<Tokens> {
  const r = await post('/api/login', { username: '0000000000', password: 'senha-teste' });
  expect(r.status).toBe(200);
  return (await r.json()) as Tokens;
}

const loans = (token: string) => fetch(`${mock.url}/pergamum/api/emprestimo/titulos-pendentes?showDetails=0`, { headers: { authorization: `Bearer ${token}` } });

describe('Meu Pergamum fictício', () => {
  it('login do ALUNO TESTE devolve o par de tokens; senha errada dá 401', async () => {
    const t = await login();
    expect(t).toMatchObject({ token_type: 'Bearer', expires_in: 7200 });
    expect(t.access_token).not.toBe(t.refresh_token);
    expect((await post('/api/login', { username: '0000000000', password: 'errada' })).status).toBe(401);
  });

  it('refresh roda o token e o antigo passa a dar 401', async () => {
    const t = await login();
    const r = await post('/api/login', { grant_type: 'refresh_token', scope: '', refresh_token: t.refresh_token });
    expect(r.status).toBe(200);
    const next = (await r.json()) as Tokens;
    expect(next.refresh_token).not.toBe(t.refresh_token);
    expect((await post('/api/login', { grant_type: 'refresh_token', scope: '', refresh_token: t.refresh_token })).status).toBe(401);
    expect((await loans(next.access_token)).status).toBe(200);
  });

  it('3 empréstimos fictícios: amanhã renovável, amanhã reservado e daqui a 10 dias', async () => {
    const t = await login();
    const body = (await (await loans(t.access_token)).json()) as { titulos: Record<string, unknown>[]; numRenovacoesPermitidas: number };
    expect(body.numRenovacoesPermitidas).toBe(10);
    expect(body.titulos.map((l) => [l.dataDevolucaoPrevista, l.reservado])).toEqual([
      ['17/12/2026', false],
      ['17/12/2026', true],
      ['26/12/2026', false],
    ]);
    expect(Object.keys(body.titulos[0]!).sort()).toEqual(
      ['codBibliotecaExemplar', 'codExemplar', 'dataDevolucaoPrevista', 'descBiblioteca', 'descricao', 'qtdeRenovacoes', 'reservado', 'tipoObra'].sort(),
    );
    expect((await loans('token-invalido')).status).toBe(401);
  });

  it('renovação só muda o mock e conta as chamadas', async () => {
    const t = await login();
    const [first] = ((await (await loans(t.access_token)).json()) as { titulos: { codExemplar: string; codBibliotecaExemplar: string }[] }).titulos;
    const r = await post('/api/emprestimo/renovacao', [{ codExemplar: first!.codExemplar, codBibliotecaExemplar: first!.codBibliotecaExemplar }], t.access_token);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual([{ sucesso: true, exemplar: first!.codExemplar, mensagem: 'Renovação efetuada.' }]);
    expect(mock.state.pergamumAccount.renewCalls).toBe(1);
    const after = ((await (await loans(t.access_token)).json()) as { titulos: { dataDevolucaoPrevista: string; qtdeRenovacoes: number }[] }).titulos[0]!;
    expect(after).toMatchObject({ dataDevolucaoPrevista: '24/12/2026', qtdeRenovacoes: 1 });
    expect((await post('/api/emprestimo/renovacao', [], 'token-invalido')).status).toBe(401);
  });

  it('reservado não renova', async () => {
    const t = await login();
    const list = ((await (await loans(t.access_token)).json()) as { titulos: { codExemplar: string; codBibliotecaExemplar: string }[] }).titulos;
    const r = await post('/api/emprestimo/renovacao', [{ codExemplar: list[1]!.codExemplar, codBibliotecaExemplar: list[1]!.codBibliotecaExemplar }], t.access_token);
    expect((await r.json()) as unknown[]).toEqual([{ sucesso: false, exemplar: list[1]!.codExemplar, mensagem: 'Exemplar reservado.' }]);
  });

  it('cenário pergamum-refresh-denied: o refresh dá 401', async () => {
    const t = await login();
    await scenario('pergamum-refresh-denied');
    expect((await post('/api/login', { grant_type: 'refresh_token', scope: '', refresh_token: t.refresh_token })).status).toBe(401);
  });
});
