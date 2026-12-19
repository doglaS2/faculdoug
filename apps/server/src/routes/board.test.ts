// Rotas do quadro de tarefas (add-task-board design §6) contra o mock, com o app de um aluno.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_OWN_TASK_LIMIT, createFetchHttpClient, GuriClient, insertOwnCard, MoodleClient, setMeta, type BoardCard, type BoardCardDetail, type BoardResponse } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import type { AppContext } from '../context';
import { createLogger } from '../security';
import { createTestApp, type TestApp } from '../test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let t: TestApp;

const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);
const get = (path: string) => req(path, { headers: API });
const send = (method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
  req(path, { method, headers: MUT, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const board = async (query = '') => (await (await get(`/api/board${query}`)).json()) as BoardResponse;
const byCmid = async (cmid: number): Promise<BoardCard> => (await board()).cards.find((c) => c.cmid === cmid)!;
const create = async (body: unknown) => {
  const res = await send('POST', '/api/board/cards', body);
  expect(res.status).toBe(201);
  return (await res.json()) as BoardCardDetail;
};
const errorOf = async (res: Response) => ({ status: res.status, body: (await res.json()) });

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-board-'));
  const config = {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  t = await createTestApp({
    config,
    logger: createLogger({ write: () => undefined }),
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx = t.ctx;
  await setMeta(ctx.db, 'current_term', '2026-2');
  await setMeta(ctx.db, 'current_term_source', 'guri');
  const login = await send('POST', '/api/session', { username: '0000000000', password: 'senha-teste' });
  expect(login.status).toBe(200);
  await ctx.scheduler.idle();
});
afterEach(async () => {
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/board', () => {
  it('termo atual com os cartões do Moodle depois da sincronização', async () => {
    const b = await board();
    expect(b).toMatchObject({ term: '2026/2', view: 'current' });
    expect(b.moodleSyncedAt).not.toBeNull();
    expect(b.cards.length).toBeGreaterThan(10);
    expect(b.courses.map((c) => c.id)).toEqual(expect.arrayContaining([101, 102, 103, 104]));
    expect(await byCmid(5101)).toMatchObject({ origin: 'moodle', column: 'todo', kind: 'assign', readOnly: false });
  });

  it('?semestres=anteriores devolve a visão de termos anteriores; outro valor = 400 invalid_query', async () => {
    expect(await board('?semestres=anteriores')).toMatchObject({ view: 'past', cards: [] });
    expect(await errorOf(await get('/api/board?semestres=todos'))).toEqual({ status: 400, body: { error: 'invalid_query' } });
  });

  it('GET de cartão: detalhe; id inexistente ou inválido = 404 not_found', async () => {
    const c = await byCmid(5101);
    const d = (await (await get(`/api/board/cards/${c.id}`)).json()) as BoardCardDetail;
    expect(d.moodle).toMatchObject({ url: expect.stringContaining('/mod/assign/view.php?id=5101') as unknown, notes: '' });
    expect(d.moodle!.intro!.length).toBeGreaterThan(0);
    expect(d.moodle!.attachments).toEqual([{ name: 'modelo-relatorio.pdf', url: expect.stringContaining('/introattachment/') as unknown }]);
    for (const id of ['999999', 'abc', '1.5', '-1']) expect(await errorOf(await get(`/api/board/cards/${id}`))).toEqual({ status: 404, body: { error: 'not_found' } });
  });
});

describe('POST /api/board/cards', () => {
  it('título só: 201, "Minha", A fazer, "sem prazo"', async () => {
    const d = await create({ title: 'Imprimir relatório' });
    expect(d).toMatchObject({ origin: 'own', title: 'Imprimir relatório', column: 'todo', badges: { noDue: true } });
  });

  it('campos completos, prazo em hora de São Paulo, outra coluna de trabalho', async () => {
    const d = await create({
      title: 'Ler capítulo',
      // Prazo longe no futuro: com a data já vencida o cartão sai da coluna pedida e vai para Expiradas.
      due: { date: '2030-12-18', time: '10:00' },
      courseId: 101,
      column: 'doing',
      description: 'd',
      steps: [{ text: 'um', done: false }],
      links: [{ label: 'Guia', url: 'https://exemplo.invalid/guia' }],
      observations: 'o',
    });
    expect(d).toMatchObject({ column: 'doing', dueAt: '2030-12-18T13:00:00.000Z', courseId: 101, own: { steps: [{ text: 'um', done: false }] } });
  });

  it('corpo inválido = 400 invalid_body e nada é criado', async () => {
    const before = (await board()).cards.length;
    const bad: unknown[] = [
      { title: '   ' },
      { title: 'x'.repeat(201) },
      {},
      { title: 'x', extra: 1 },
      { title: 'x', column: 'delivered' },
      { title: 'x', due: { date: '2026-02-30', time: '10:00' } },
      { title: 'x', due: { date: '2026-12-18', time: '24:00' } },
      { title: 'x', due: { date: '18/12/2026', time: '10:00' } },
      { title: 'x', courseId: 201 },
      { title: 'x', courseId: 0 },
      { title: 'x', links: [{ label: 'x', url: 'javascript:alert(1)' }] },
      { title: 'x', links: [{ label: 'x', url: 'ftp://exemplo.invalid' }] },
      { title: 'x', links: [{ label: 'x', url: `https://exemplo.invalid/${'a'.repeat(2000)}` }] },
      { title: 'x', links: Array.from({ length: 21 }, () => ({ label: 'x', url: 'https://exemplo.invalid' })) },
      { title: 'x', steps: Array.from({ length: 51 }, () => ({ text: 'x', done: false })) },
      { title: 'x', steps: [{ text: '', done: false }] },
      { title: 'x', description: 'a'.repeat(5001) },
      { title: 'x', observations: 'a'.repeat(5001) },
      'texto',
    ];
    for (const body of bad) expect(await errorOf(await send('POST', '/api/board/cards', body)), JSON.stringify(body).slice(0, 80)).toEqual({ status: 400, body: { error: 'invalid_body' } });
    expect((await board()).cards.length).toBe(before);
  });
});

describe('limites exatos aceitos (§6)', () => {
  it('título de 200, textos de 5000, 50 passos, 20 links e horários 00:00 e 23:59 passam; chave desconhecida e cadeira antiga no PATCH não', async () => {
    const d = await create({
      title: 't'.repeat(200),
      description: 'd'.repeat(5000),
      observations: 'o'.repeat(5000),
      steps: Array.from({ length: 50 }, (_, i) => ({ text: 's'.repeat(200), done: i % 2 === 0 })),
      links: Array.from({ length: 20 }, () => ({ label: 'l'.repeat(200), url: ` https://exemplo.invalid/${'a'.repeat(1900)}` })),
      due: { date: '2026-12-18', time: '00:00' },
    });
    expect(d.own!.links[0]!.url.startsWith('https://')).toBe(true);
    expect((await send('PATCH', `/api/board/cards/${d.id}`, { due: { date: '2026-12-18', time: '23:59' } })).status).toBe(200);
    const m = await byCmid(5101);
    expect((await send('PATCH', `/api/board/cards/${m.id}`, { notes: 'n'.repeat(5000) })).status).toBe(200);
    for (const body of [{ color: 'rosa' }, { courseId: 201 }, { due: { date: '2026-13-01', time: '10:00' } }, { afterId: 0 }]) {
      expect(await errorOf(await send('PATCH', `/api/board/cards/${d.id}`, body)), JSON.stringify(body)).toEqual({ status: 400, body: { error: 'invalid_body' } });
    }
  });
});

describe('PATCH /api/board/cards/:id', () => {
  it('Moodle com envio online não vai à mão para Entregue: 409 move_not_allowed e fica em Pronto', async () => {
    const c = await byCmid(5101);
    expect((await send('PATCH', `/api/board/cards/${c.id}`, { column: 'doing' })).status).toBe(200);
    expect((await send('PATCH', `/api/board/cards/${c.id}`, { column: 'ready' })).status).toBe(200);
    expect(await errorOf(await send('PATCH', `/api/board/cards/${c.id}`, { column: 'delivered' }))).toEqual({ status: 409, body: { error: 'move_not_allowed' } });
    expect((await byCmid(5101)).column).toBe('ready');
  });

  it('Travado nunca vai direto para Pronto; movimento sem posição vai para o topo', async () => {
    const own = await create({ title: 'T', column: 'blocked' });
    expect(await errorOf(await send('PATCH', `/api/board/cards/${own.id}`, { column: 'ready' }))).toEqual({ status: 409, body: { error: 'move_not_allowed' } });
    await create({ title: 'F1', column: 'doing' });
    const moved = (await (await send('PATCH', `/api/board/cards/${own.id}`, { column: 'doing' })).json()) as BoardCardDetail;
    expect(moved.column).toBe('doing');
    expect((await board()).cards.filter((c) => c.column === 'doing')[0]!.id).toBe(own.id);
  });

  it('afterId: logo depois do cartão; cartão de outra coluna = 400', async () => {
    const a = await create({ title: 'A', column: 'doing' });
    const b = await create({ title: 'B', column: 'doing' });
    const c = await create({ title: 'C' });
    expect((await send('PATCH', `/api/board/cards/${c.id}`, { column: 'doing', afterId: b.id })).status).toBe(200);
    expect((await board()).cards.filter((x) => x.column === 'doing').map((x) => x.title)).toEqual(['B', 'C', 'A']);
    expect(await errorOf(await send('PATCH', `/api/board/cards/${a.id}`, { afterId: (await byCmid(5101)).id }))).toEqual({ status: 400, body: { error: 'invalid_body' } });
  });

  it('campo errado para a origem e corpo inválido = 400', async () => {
    const m = await byCmid(5101);
    const own = await create({ title: 'P' });
    for (const [id, body] of [
      [m.id, { title: 'x' }],
      [m.id, { due: null }],
      [own.id, { notes: 'x' }],
      [own.id, { notes: 'a'.repeat(5001) }],
      [own.id, { column: 'backlog' }],
      [own.id, { hidden: 'sim' }],
      [own.id, { links: [{ label: 'x', url: 'javascript:alert(1)' }] }],
      [m.id, { notes: 'a'.repeat(5001) }],
    ] as const) {
      expect(await errorOf(await send('PATCH', `/api/board/cards/${id}`, body)), JSON.stringify(body).slice(0, 60)).toEqual({ status: 400, body: { error: 'invalid_body' } });
    }
  });

  it('tarefa sem envio online: Entregue à mão, de Pronto, e desfazer volta a Pronto sem data', async () => {
    const c = await byCmid(5106);
    for (const column of ['doing', 'ready', 'delivered'] as const) expect((await send('PATCH', `/api/board/cards/${c.id}`, { column })).status).toBe(200);
    expect(await byCmid(5106)).toMatchObject({ column: 'delivered', deliveredManually: true, allowedMoves: ['ready'] });
    const undo = (await (await send('PATCH', `/api/board/cards/${c.id}`, { column: 'ready' })).json()) as BoardCardDetail;
    expect(undo).toMatchObject({ column: 'ready', deliveredAt: null, deliveredManually: false });
  });

  it('anotações e ocultar no cartão do Moodle; anotações ficam depois de recarregar', async () => {
    const c = await byCmid(5101);
    expect((await send('PATCH', `/api/board/cards/${c.id}`, { notes: 'levar pendrive', hidden: true })).status).toBe(200);
    const d = (await (await get(`/api/board/cards/${c.id}`)).json()) as BoardCardDetail;
    expect(d).toMatchObject({ hidden: true, moodle: { notes: 'levar pendrive' } });
  });

  it('id inexistente = 404', async () => {
    expect(await errorOf(await send('PATCH', '/api/board/cards/999999', { hidden: true }))).toEqual({ status: 404, body: { error: 'not_found' } });
  });
});

describe('DELETE /api/board/cards/:id', () => {
  it('própria: 204; Moodle: 409 not_own; inexistente: 404', async () => {
    const own = await create({ title: 'P' });
    expect((await send('DELETE', `/api/board/cards/${own.id}`)).status).toBe(204);
    expect(await errorOf(await send('DELETE', `/api/board/cards/${own.id}`))).toEqual({ status: 404, body: { error: 'not_found' } });
    const m = await byCmid(5101);
    expect(await errorOf(await send('DELETE', `/api/board/cards/${m.id}`))).toEqual({ status: 409, body: { error: 'not_own' } });
    expect(await byCmid(5101)).toBeDefined();
  });

  it('removida do Moodle: só hidden e notes; mover = 409; DELETE apaga com 204', async () => {
    await ctx.db.run('UPDATE board_moodle_items SET removed_at = 1 WHERE cmid = 5111');
    const c = await byCmid(5111);
    expect(c.badges.removed).toBe(true);
    expect(await errorOf(await send('PATCH', `/api/board/cards/${c.id}`, { column: 'doing' }))).toEqual({ status: 409, body: { error: 'move_not_allowed' } });
    expect(await errorOf(await send('PATCH', `/api/board/cards/${c.id}`, { afterId: null }))).toEqual({ status: 409, body: { error: 'move_not_allowed' } });
    expect((await send('PATCH', `/api/board/cards/${c.id}`, { notes: 'x', hidden: true })).status).toBe(200);
    expect((await send('DELETE', `/api/board/cards/${c.id}`)).status).toBe(204);
    expect(await byCmid(5111)).toBeUndefined();
  });
});

describe('semestres anteriores (D10)', () => {
  it('cartão de termo anterior: PATCH e DELETE = 409 read_only sem mudar nada, inclusive movimento proibido', async () => {
    const own = await create({ title: 'Própria', courseId: 101 });
    const m = await byCmid(5101);
    await setMeta(ctx.db, 'current_term', '2027-1');
    const past = await board('?semestres=anteriores');
    expect(past.cards.find((c) => c.id === own.id)).toMatchObject({ readOnly: true, term: '2026/2', allowedMoves: [] });
    for (const [id, body] of [
      [m.id, { column: 'delivered' }],
      [m.id, { notes: 'x' }],
      [own.id, { title: 'outro' }],
      [own.id, { hidden: true }],
    ] as const) {
      expect(await errorOf(await send('PATCH', `/api/board/cards/${id}`, body))).toEqual({ status: 409, body: { error: 'read_only' } });
    }
    expect(await errorOf(await send('DELETE', `/api/board/cards/${own.id}`))).toEqual({ status: 409, body: { error: 'read_only' } });
    const again = await board('?semestres=anteriores');
    expect(again.cards.find((c) => c.id === own.id)).toMatchObject({ title: 'Própria', hidden: false });
    expect((await board()).cards.some((c) => c.id === own.id)).toBe(false);
  });
});

describe('teto de tarefas próprias e lista sem texto (harden-delta-review-findings)', () => {
  it('com o teto cheio: 409 card_limit e nada gravado; apagar uma libera a vaga', async () => {
    const now = Math.floor(Date.now() / 1000);
    for (let i = 0; i < BOARD_OWN_TASK_LIMIT - 1; i++) {
      await insertOwnCard(ctx.db, { title: `T${i}`, due_at: null, course_id: null, description: '', steps_json: '[]', links_json: '[]', observations: '' }, 'todo', -i, now);
    }
    const last = await create({ title: 'Última' });
    const count = async () => (await ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM board_cards'))!.n;
    const before = await count();
    expect(await errorOf(await send('POST', '/api/board/cards', { title: 'Uma a mais' }))).toEqual({ status: 409, body: { error: 'card_limit' } });
    expect(await count()).toBe(before);
    expect((await send('DELETE', `/api/board/cards/${last.id}`)).status).toBe(204);
    await create({ title: 'Cabe de novo' });
  });

  it('o detalhe devolve descrição, passos, links e observações iguais ao gravado', async () => {
    const own = { description: 'Ler o capítulo 3', steps: [{ text: 'Resumo', done: false }], links: [{ label: 'Guia', url: 'https://exemplo.invalid/guia' }], observations: 'Levar caderno' };
    const card = await create({ title: 'Completa', ...own });
    const detail = (await (await get(`/api/board/cards/${card.id}`)).json()) as BoardCardDetail;
    expect(detail.own).toEqual(own);
    expect((await board()).cards.find((c) => c.id === card.id)).not.toHaveProperty('own');
  });
});
