// Integração do quadro: core + mock + SQLite em memória (add-task-board design §4, §9.2).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import type { BoardCard } from '../api-types';
import { runMigrations } from '../db/migrations';
import { setMeta } from '../db/repositories/meta';
import { createFetchHttpClient } from '../http/fetch-client';
import type { HttpClient } from '../http/types';
import { MoodleClient } from '../moodle/client';
import { boardQuery, patchBoardCard } from '../queries/board';
import { MAX_PAGE_READS } from './board-sync';
import { runSync } from './engine';
import { syncMoodle } from './moodle-sync';

const NOW = Date.parse('2026-12-11T14:40:00Z') / 1000; // 11:40 em São Paulo, termo 2026/2
const D = 86400;

let mock: RunningMock;
let db: NodeDb;
let moodle: MoodleClient;
let requests: string[];
let breakPage: ((url: string) => boolean) | null;
/** Troca o texto da resposta (ex.: tirar uma atividade só do `get_state`). */
let rewrite: ((url: string, body: string, text: string) => string) | null;
let clock: number;

function countingHttp(): HttpClient {
  const inner = createFetchHttpClient({ userAgent: 'test' });
  return {
    send: async (req) => {
      const u = new URL(req.url);
      requests.push(`${req.method} ${u.pathname}${u.search}`);
      const res = await inner.send(req);
      if (breakPage?.(req.url)) return { ...res, text: () => '<html><body>outra coisa</body></html>' };
      if (rewrite) {
        const text = rewrite(req.url, typeof req.body === 'string' ? req.body : '', res.text());
        return { ...res, text: () => text };
      }
      return res;
    },
    clearCookies: () => inner.clearCookies(),
    exportCookies: () => inner.exportCookies(),
    importCookies: (s) => inner.importCookies(s),
  };
}

const scenario = (name: string) =>
  fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } });

/** Uma sincronização do Moodle, 60 s depois da anterior. */
const sync = async () => {
  clock += 60;
  return runSync({ db, moodle, now: clock, authProblem: { moodle: null, guri: null }, sources: ['moodle'] });
};
/** Sincroniza até não sobrar página pendente. */
const settle = async () => {
  await sync();
  for (let i = 0; i < 6 && (await db.all('SELECT cmid FROM board_moodle_items WHERE page_needed = 1')).length > 0; i++) await sync();
};
const board = async (view: 'current' | 'past' = 'current') => (await boardQuery(db, clock, view)).cards;
const card = async (cmid: number, view: 'current' | 'past' = 'current'): Promise<BoardCard> => (await board(view)).find((c) => c.cmid === cmid)!;
const pageReads = () => requests.filter((r) => /^GET \/moodle\/mod\/(assign|quiz)\/view\.php/.test(r)).map((r) => Number(/id=(\d+)/.exec(r)![1]));
const assignOf = (cmid: number) => mock.state.moodle.boardCourse.assigns.find((a) => a.cmid === cmid)!;

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  mock.state.clockNow = NOW * 1000;
  clock = NOW;
  requests = [];
  breakPage = null;
  rewrite = null;
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await setMeta(db, 'current_term', '2026-2');
  await setMeta(db, 'current_term_source', 'guri');
  moodle = new MoodleClient({ baseUrl: `${mock.url}/moodle`, http: countingHttp() });
  await moodle.login('0000000000', 'senha-teste');
});
afterEach(() => {
  db.close();
});

describe('syncBoard: itens, cartões e colunas', () => {
  it('cria um cartão por tarefa e questionário das cadeiras atuais, com ou sem prazo, e cada um na coluna certa', async () => {
    await settle();
    const cards = await board();
    expect(cards.map((c) => c.cmid).sort()).toEqual([5011, 5012, 5013, 5021, 5031, 5032, 5101, 5102, 5103, 5104, 5105, 5106, 5107, 5108, 5111, 5112, 5113, 5114, 5115]);
    expect(cards.every((c) => c.origin === 'moodle' && !c.readOnly && c.term === '2026/2')).toBe(true);
    const col = (cmid: number) => cards.find((c) => c.cmid === cmid)!;
    expect(col(5101)).toMatchObject({ column: 'todo', kind: 'assign', badges: { noDue: false } });
    expect(col(5108)).toMatchObject({ column: 'todo', badges: { noDue: true } });
    expect(col(5102)).toMatchObject({ column: 'delivered', badges: { late: false } });
    expect(col(5103)).toMatchObject({ column: 'delivered', badges: { late: true } });
    expect(col(5104)).toMatchObject({ column: 'expired', badges: { acceptsLate: true } });
    expect(col(5105)).toMatchObject({ column: 'expired', badges: { acceptsLate: false } });
    expect(col(5106)).toMatchObject({ column: 'todo' });
    expect(col(5107)).toMatchObject({ column: 'delivered', badges: { graded: true } });
    // Questionários: nota no índice, tentativa finalizada com nota pendente, "Nunca enviadas" e "Em progresso".
    expect(col(5112)).toMatchObject({ column: 'delivered', kind: 'quiz', badges: { graded: true } });
    expect(col(5113)).toMatchObject({ column: 'delivered', badges: { graded: false } });
    expect(col(5114).column).toBe('todo');
    expect(col(5115)).toMatchObject({ column: 'todo', badges: { noDue: true } });
    // Sem prazo no índice e sem evento: nunca vence.
    expect(col(5115).dueAt).toBeNull();
  });

  it('primeira sincronização: entrega antiga nasce em Entregue com a data do prazo (D15)', async () => {
    assignOf(5102).dueOffset = -40 * D;
    await sync();
    const c = await card(5102);
    expect(c.column).toBe('delivered');
    const due = new Date(c.dueAt!).getTime() / 1000;
    expect(Math.abs(due - (NOW - 40 * D))).toBeLessThan(60);
    expect(c.deliveredAt).toBe(c.dueAt);
  });

  it('questionário vencido e finalizado sem nota no índice: não expira antes da página e chega a Entregue sem atraso (D15)', async () => {
    await sync();
    // Vencido, a página fica para o fim da fila e não é lida no primeiro ciclo (teto de 10).
    expect(pageReads()).not.toContain(5113);
    const before = await card(5113);
    expect(before.column).toBe('todo');
    await settle();
    const c = await card(5113);
    expect(c).toMatchObject({ column: 'delivered', badges: { late: false } });
    expect(c.deliveredAt).toBe(c.dueAt);
  });

  it('entrega vista no índice leva a Entregue de qualquer coluna; vinda de Expiradas ganha "entregue com atraso"', async () => {
    await settle();
    const doing = await card(5101);
    await patchBoardCard(db, doing.id, { column: 'doing' }, clock);
    await scenario('board-submit');
    await sync();
    expect(await card(5101)).toMatchObject({ column: 'delivered', badges: { late: false } });
    expect(await card(5104)).toMatchObject({ column: 'delivered', badges: { late: true } });
  });

  it('reaberta antes do prazo volta à coluna de antes; depois do prazo vai para Expiradas', async () => {
    await settle();
    const c = await card(5101);
    await patchBoardCard(db, c.id, { column: 'doing' }, clock);
    await patchBoardCard(db, c.id, { column: 'ready' }, clock);
    assignOf(5101).submitted = true;
    await sync();
    expect((await card(5101)).column).toBe('delivered');
    assignOf(5101).submitted = false;
    await sync();
    expect((await card(5101)).column).toBe('ready');
    await scenario('board-reopen'); // 5102, prazo ontem
    await sync();
    expect(await card(5102)).toMatchObject({ column: 'expired', deliveredAt: null });
  });

  it('prazo movido para o futuro tira de Expiradas para a coluna de antes', async () => {
    await settle();
    expect((await card(5105)).column).toBe('expired');
    await scenario('board-due-moved');
    await sync();
    expect((await card(5105)).column).toBe('todo');
  });

  it('nota na tarefa sem envio online leva a Entregue com "Nota saiu"; antes disso aceita Entregue manual', async () => {
    await settle();
    expect((await card(5106)).allowedMoves).toEqual(['doing', 'blocked']);
    await scenario('board-grade');
    await sync();
    expect(await card(5106)).toMatchObject({ column: 'delivered', deliveredManually: false, badges: { graded: true }, allowedMoves: [] });
  });

  it('"ainda aceita envios" some quando a página relida 24 h depois não tem mais o botão', async () => {
    await settle();
    expect((await card(5104)).badges.acceptsLate).toBe(true);
    assignOf(5104).accepts = false;
    requests = [];
    await sync();
    expect(pageReads()).not.toContain(5104); // menos de 24 h: não relê
    clock += D;
    await sync();
    expect(pageReads()).toContain(5104);
    expect((await card(5104)).badges.acceptsLate).toBe(false);
  });
});

describe('syncBoard: páginas por gatilho', () => {
  it(`no máximo ${MAX_PAGE_READS} páginas, prazos futuros por prazo crescente, depois as sem prazo e as vencidas`, async () => {
    await sync();
    expect(pageReads()).toEqual([5011, 5021, 5111, 5101, 5114, 5106, 5031, 5032, 5108, 5115]);
    requests = [];
    await sync();
    // Vencidas por prazo decrescente.
    expect(pageReads()).toEqual([5104, 5113, 5102, 5105, 5112, 5103, 5107, 5013, 5012]); // empate por cmid
  });

  it('página com estrutura desconhecida: erro parcial, sem releitura antes de 24 h', async () => {
    breakPage = (url) => url.includes('/mod/assign/view.php?id=5101');
    const r = await sync();
    expect(r.moodle.errorCode).toBe('parse_assign_view');
    requests = [];
    await sync();
    expect(pageReads()).not.toContain(5101);
    clock += D;
    breakPage = null;
    requests = [];
    await sync();
    expect(pageReads()).toContain(5101);
  });

  it('visão geral com estrutura desconhecida: cartões mantêm as colunas e o run grava parse_assign_overview', async () => {
    await settle();
    const before = (await board()).map((c) => [c.cmid, c.column]);
    await scenario('board-overview-broken');
    const r = await sync();
    expect(r.moodle.errorCode).toBe('parse_assign_overview');
    expect((await board()).map((c) => [c.cmid, c.column])).toEqual(before);
  });

  it('updates_since com configuration pede a página; sem mudança não', async () => {
    await settle();
    requests = [];
    await sync();
    expect(pageReads()).toEqual([]);
    mock.state.moodle.feedback = true; // grades + feedbacks em 5013
    requests = [];
    await sync();
    expect(pageReads()).toEqual([5013]);
  });

  it('custo em regime: 3 + 2N + A + Q requisições lógicas, e o mock recebe A a mais (redirecionamentos)', async () => {
    await settle();
    const before = mock.state.counters.moodleRequests;
    requests = [];
    const r = await syncMoodle({ db, moodle, now: (clock += 60) });
    // N = 4 cadeiras atuais, todas com tarefa (A = 4) e 2 com questionário (Q = 2).
    expect(r.requests).toBe(3 + 4 + 4 + 4 + 2);
    expect(mock.state.counters.moodleRequests - before).toBe(r.requests + 4);
    expect(pageReads()).toEqual([]);
    expect(requests.filter((x) => x.startsWith('GET /moodle/mod/assign/index.php'))).toHaveLength(4);
    expect(requests.filter((x) => x.startsWith('GET /moodle/mod/quiz/index.php'))).toHaveLength(2);
  });
});

describe('syncBoard: idempotência (§11)', () => {
  it('duas sincronizações sem mudança no Moodle não mudam cartão nem item', async () => {
    await settle();
    const snapshot = async () => [await db.all('SELECT * FROM board_cards ORDER BY id'), await db.all('SELECT * FROM board_moodle_items ORDER BY cmid')];
    const before = await snapshot();
    await sync();
    await sync();
    expect(await snapshot()).toEqual(before);
  });
});

describe('syncBoard: removida do Moodle (D10)', () => {
  it('item ausente do get_state não usa fatos do índice, mesmo listado nele', async () => {
    await settle();
    mock.state.moodle.boardCourse.quizzes.find((q) => q.cmid === 5111)!.indexGrade = '9,00/10,00';
    // Só o get_state da cadeira 104 deixa de listar o questionário 5111; o índice continua com ele.
    rewrite = (url, body, text) => {
      if (!url.includes('core_courseformat_get_state') || !body.includes('"courseid":104')) return text;
      const outer = JSON.parse(text) as { data: string }[];
      const state = JSON.parse(outer[0]!.data) as { cm: { id: string }[] };
      state.cm = state.cm.filter((c) => c.id !== '5111');
      outer[0]!.data = JSON.stringify(state);
      return JSON.stringify(outer);
    };
    await sync();
    expect(await card(5111)).toMatchObject({ column: 'todo', badges: { graded: false, removed: false } });
    expect(await db.get('SELECT missing_count, graded, index_grade_text FROM board_moodle_items WHERE cmid = 5111')).toEqual({ missing_count: 1, graded: 0, index_grade_text: null });
    rewrite = null;
    await sync();
    expect(await card(5111)).toMatchObject({ column: 'delivered', badges: { graded: true } });
  });

  const removed = async (cmid: number) => (await card(cmid)).badges.removed;

  it('ausente numa leitura: nada; ausente na segunda seguida: selo, coluna e anotações ficam', async () => {
    await settle();
    const c = await card(5111);
    await patchBoardCard(db, c.id, { column: 'doing', notes: 'estudar' }, clock);
    await scenario('board-remove');
    requests = [];
    await sync();
    expect(await removed(5111)).toBe(false);
    // Ausente uma vez: nada de página dela.
    expect(pageReads()).not.toContain(5111);
    await sync();
    const after = await card(5111);
    expect(after).toMatchObject({ column: 'doing', badges: { removed: true }, allowedMoves: [] });
    const detail = await patchBoardCard(db, c.id, { hidden: true }, clock);
    expect(detail).toMatchObject({ moodle: { notes: 'estudar' }, hidden: true });
  });

  it('ausente, presente e ausente de novo não marca', async () => {
    await settle();
    await scenario('board-remove');
    await sync();
    await scenario('board-restore');
    await sync();
    await scenario('board-remove');
    await sync();
    expect(await removed(5111)).toBe(false);
  });

  it('presente com uservisible falso não conta como ausente', async () => {
    await settle();
    await scenario('board-hide');
    await sync();
    await sync();
    expect(await removed(5108)).toBe(false);
  });

  it('get_state sem seções e falha de leitura não contam; ausente, leitura ruim, ausente marca', async () => {
    await settle();
    await scenario('board-empty-state');
    await sync();
    await sync();
    expect(await removed(5101)).toBe(false);
    await scenario('board-remove'); // zera o empty-state e tira 5111
    await sync();
    await scenario('moodle-ajax-502-once');
    const failed = await sync();
    expect(failed.moodle.errorCode).toBe('network');
    await scenario('board-empty-state');
    mock.state.moodle.boardCourse.removed.add(5111);
    await sync();
    expect(await removed(5111)).toBe(false);
    await scenario('board-remove');
    await sync();
    expect(await removed(5111)).toBe(true);
  });

  it('a atividade volta: o selo sai, a página é relida e o cartão volta a seguir o Moodle', async () => {
    await settle();
    await scenario('board-remove');
    await sync();
    await sync();
    expect(await removed(5111)).toBe(true);
    await scenario('board-restore');
    requests = [];
    await sync();
    expect(await removed(5111)).toBe(false);
    expect(pageReads()).toContain(5111);
    expect((await card(5111)).allowedMoves).toEqual(['doing', 'blocked']);
  });

  it('cadeira fora do termo atual: item e cartão intactos, congelados e só em Semestres anteriores', async () => {
    await settle();
    const c = await card(5104);
    await patchBoardCard(db, c.id, { notes: 'pendente' }, clock);
    await setMeta(db, 'current_term', '2027-1');
    const items = await db.all('SELECT * FROM board_moodle_items ORDER BY cmid');
    assignOf(5104).submitted = true;
    await sync();
    expect(await db.all('SELECT * FROM board_moodle_items ORDER BY cmid')).toEqual(items);
    expect(await board()).toEqual([]);
    const past = await card(5104, 'past');
    expect(past).toMatchObject({ column: 'expired', readOnly: true, term: '2026/2', allowedMoves: [] });
  });
});
