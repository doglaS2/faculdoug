// Repositório e consultas do quadro (add-task-board design §2, §6).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { insertOwnCard, listBoardJoin, updateItemFacts, upsertBoardItem } from '../db/repositories/board';
import { upsertCourse } from '../db/repositories/courses';
import { setMeta } from '../db/repositories/meta';
import { BOARD_OWN_TASK_LIMIT } from '../domain/board';
import { boardCardQuery, boardQuery, createBoardCard, patchBoardCard, removeBoardCard } from './board';

const NOW = Date.parse('2026-12-11T14:40:00Z') / 1000; // 11:40 em São Paulo
const D = 86400;

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
  await setMeta(db, 'current_term', '2026-2');
  await setMeta(db, 'current_term_source', 'guri');
  await setMeta(db, 'last_moodle_sync_at', String(NOW - 60));
  const course = (id: number, name: string, year: number | null, period: number | null) =>
    upsertCourse(db, { id, shortname: name, fullname: name, category: null, term_year: year, term_period: period, view_url: `u${id}`, updated_at: NOW });
  await course(101, 'CADEIRA ATUAL', 2026, 2);
  await course(102, 'OUTRA ATUAL', 2026, 2);
  await course(201, 'CADEIRA ANTIGA', 2026, 1);
  await course(202, 'MAIS ANTIGA', 2025, 2);
  await course(301, 'SEM TERMO', null, null);
});
afterEach(() => db.close());

const item = async (cmid: number, courseId = 101, facts: Parameters<typeof updateItemFacts>[2] = {}, modname: 'assign' | 'quiz' = 'assign') => {
  await upsertBoardItem(db, { cmid, course_id: courseId, modname, name: `Atividade ${cmid}`, url: `https://moodle.invalid/mod/${modname}/view.php?id=${cmid}` }, NOW);
  await updateItemFacts(db, cmid, facts);
  return (await db.get<{ id: number }>('SELECT id FROM board_cards WHERE cmid = ?', [cmid]))!.id;
};
const own = async (title: string, more: Partial<Parameters<typeof createBoardCard>[1]> = {}) => {
  const r = await createBoardCard(db, { title, ...more }, NOW);
  if (typeof r === 'string') throw new Error(r);
  return r;
};
const board = (view: 'current' | 'past' = 'current') => boardQuery(db, NOW, view);
const col = async (column: string) => (await board()).cards.filter((c) => c.column === column).map((c) => c.title);
const patch = (id: number, body: Parameters<typeof patchBoardCard>[2]) => patchBoardCard(db, id, body, NOW);

describe('boardQuery', () => {
  it('termo atual, cadeiras do termo, carimbo do Moodle e cartões em ordem de coluna e posição', async () => {
    await item(5001, 101, { due_at: NOW + 3 * D });
    await item(5002, 102, { due_at: NOW + 4 * D });
    await own('Minha', { column: 'doing' });
    const b = await board();
    expect(b.term).toBe('2026/2');
    expect(b.view).toBe('current');
    expect(b.moodleSyncedAt).toBe(new Date((NOW - 60) * 1000).toISOString());
    expect(b.courses.map((c) => c.id)).toEqual([101, 102, 301]); // sem termo conhecido = termo atual (D10)
    expect(b.cards.map((c) => [c.title, c.column])).toEqual([
      ['Atividade 5002', 'todo'],
      ['Atividade 5001', 'todo'],
      ['Minha', 'doing'],
    ]);
    expect(b.cards[0]).toMatchObject({ origin: 'moodle', kind: 'assign', cmid: 5002, courseColor: 102 % 8, readOnly: false, term: '2026/2' });
    expect(b.cards[2]).toMatchObject({ origin: 'own', kind: null, cmid: null, courseId: null, term: null, badges: { noDue: true } });
  });

  it('aplica reconcile antes de responder: prazo vencido vai para Expiradas e é gravado', async () => {
    const id = await item(5001, 101, { due_at: NOW - 60 });
    expect(await col('expired')).toEqual(['Atividade 5001']);
    expect((await db.get<{ col: string; prev_col: string }>('SELECT col, prev_col FROM board_cards WHERE id = ?', [id]))).toEqual({ col: 'expired', prev_col: 'todo' });
  });

  it('semestres anteriores: só os congelados, só leitura, termo decrescente', async () => {
    await item(5001, 201, { due_at: NOW - 30 * D });
    await item(5002, 202, { submitted: 1 });
    await item(5003, 101);
    await item(5004, 301); // sem termo conhecido: atual
    await own('Própria antiga', { courseId: 101 });
    await db.run('UPDATE courses SET term_year = 2026, term_period = 1 WHERE id = 101');
    const past = await board('past');
    expect(past.view).toBe('past');
    expect(past.cards.map((c) => [c.title, c.term, c.readOnly])).toEqual([
      ['Própria antiga', '2026/1', true],
      ['Atividade 5003', '2026/1', true],
      ['Atividade 5001', '2026/1', true],
      ['Atividade 5002', '2025/2', true],
    ]);
    // Congelado: o prazo vencido não move, e a entrega não chega.
    expect(past.cards.find((c) => c.cmid === 5001)!.column).toBe('todo');
    expect(past.cards.find((c) => c.cmid === 5002)!.column).toBe('todo');
    expect(past.cards.every((c) => c.allowedMoves.length === 0)).toBe(true);
    expect((await board()).cards.map((c) => c.title)).toEqual(['Atividade 5004']);
  });
});

describe('createBoardCard', () => {
  it('título só: A fazer, no topo, sem prazo; prazo em hora de São Paulo; outra coluna de trabalho', async () => {
    const a = await own('  Imprimir relatório  ');
    expect(a).toMatchObject({ title: 'Imprimir relatório', column: 'todo', origin: 'own', badges: { noDue: true } });
    expect(a.own).toEqual({ description: '', steps: [], links: [], observations: '' });
    const b = await own('Ler capítulo', { due: { date: '2026-12-18', time: '10:00' }, column: 'blocked', courseId: 101 });
    expect(b).toMatchObject({ column: 'blocked', dueAt: '2026-12-18T13:00:00.000Z', courseId: 101 });
    const c = await own('Outra');
    expect((await board()).cards.filter((x) => x.column === 'todo').map((x) => x.id)).toEqual([c.id, a.id]);
  });

  it('cadeira de outro termo ou inexistente = invalid_body; sem termo conhecido vale', async () => {
    expect(await createBoardCard(db, { title: 'x', courseId: 201 }, NOW)).toBe('invalid_body');
    expect(await createBoardCard(db, { title: 'x', courseId: 999 }, NOW)).toBe('invalid_body');
    expect(await createBoardCard(db, { title: 'x', courseId: 301 }, NOW)).toMatchObject({ courseId: 301 });
    expect((await board()).cards).toHaveLength(1);
  });

  it('prazo já vencido: nasce em Expiradas com a coluna escolhida guardada', async () => {
    const a = await own('Atrasada', { due: { date: '2026-12-10', time: '08:00' }, column: 'doing' });
    expect(a.column).toBe('expired');
    expect(await patch(a.id, { due: null })).toMatchObject({ column: 'doing' });
  });
});

describe('patchBoardCard', () => {
  it('movimento permitido sem afterId vai para o topo (D14); proibido = move_not_allowed sem gravar nada', async () => {
    const a = await own('A');
    const b = await own('B', { column: 'doing' });
    const c = await own('C', { column: 'doing' });
    expect(await patch(a.id, { column: 'doing' })).toMatchObject({ column: 'doing' });
    expect((await board()).cards.filter((x) => x.column === 'doing').map((x) => x.id)).toEqual([a.id, c.id, b.id]);
    const blocked = await own('T', { column: 'blocked' });
    expect(await patch(blocked.id, { column: 'ready', title: 'mudou' })).toBe('move_not_allowed');
    expect((await boardCardQuery(db, blocked.id, NOW)) as { title: string }).toMatchObject({ title: 'T', column: 'blocked' });
  });

  it('afterId: depois do cartão, na coluna de destino; afterId de outra coluna = invalid_body; renumera quando aperta', async () => {
    const a = await own('A', { column: 'doing' });
    const b = await own('B', { column: 'doing' });
    const c = await own('C');
    // doing: B, A
    expect(await patch(c.id, { column: 'doing', afterId: b.id })).toMatchObject({ column: 'doing' });
    expect((await board()).cards.filter((x) => x.column === 'doing').map((x) => x.title)).toEqual(['B', 'C', 'A']);
    expect(await patch(c.id, { afterId: 99999 })).toBe('invalid_body');
    expect(await patch(c.id, { afterId: c.id })).toBe('invalid_body');
    const t = await own('T');
    expect(await patch(t.id, { column: 'doing', afterId: t.id })).toBe('invalid_body');
    // Reordenar na mesma coluna até as posições ficarem a menos de 1e-6.
    for (let i = 0; i < 60; i++) {
      const order = (await board()).cards.filter((x) => x.column === 'doing');
      const first = order[0]!;
      const moving = order.at(-1)!;
      expect(await patch(moving.id, { afterId: first.id })).toMatchObject({ column: 'doing' });
    }
    const positions = (await board()).cards.filter((x) => x.column === 'doing').map((x) => x.position);
    expect(new Set(positions).size).toBe(positions.length);
    expect(positions.every((p, i) => i === 0 || p > positions[i - 1]!)).toBe(true);
    expect(await patch(a.id, { afterId: null })).toMatchObject({ column: 'doing' });
    expect((await board()).cards.filter((x) => x.column === 'doing')[0]!.id).toBe(a.id);
  });

  it('Entregue manual da própria, com data e atraso, e desfazer volta a Pronto sem data', async () => {
    const a = await own('A', { column: 'ready', due: { date: '2026-12-10', time: '08:00' } });
    expect(a.column).toBe('ready'); // própria em Pronto não vence
    const delivered = await patch(a.id, { column: 'delivered' });
    expect(delivered).toMatchObject({ column: 'delivered', deliveredManually: true, deliveredAt: new Date(NOW * 1000).toISOString(), badges: { late: true }, allowedMoves: ['ready'] });
    expect(await patch(a.id, { column: 'ready' })).toMatchObject({ column: 'ready', deliveredAt: null, deliveredManually: false, badges: { late: false } });
  });

  it('Moodle: campo errado para a origem = invalid_body; Entregue à mão só sem envio online e sem nota', async () => {
    const online = await item(5001, 101, { due_at: NOW + D, submission_kind: 'online' });
    expect(await patch(online, { title: 'x' })).toBe('invalid_body');
    await patch(online, { column: 'doing' });
    await patch(online, { column: 'ready' });
    expect(await patch(online, { column: 'delivered' })).toBe('move_not_allowed');
    const offline = await item(5002, 101, { due_at: NOW - D, submission_kind: 'offline' });
    expect(await col('expired')).toEqual(['Atividade 5002']);
    expect(await patch(offline, { column: 'delivered' })).toMatchObject({ column: 'delivered', deliveredManually: true, badges: { late: true } });
    // A nota saiu: o Moodle confirma e o desfazer some.
    await updateItemFacts(db, 5002, { graded: 1 });
    expect(await boardCardQuery(db, offline, NOW)).toMatchObject({ column: 'delivered', deliveredManually: false, allowedMoves: [], badges: { graded: true } });
    const own1 = await own('P');
    expect(await patch(own1.id, { notes: 'x' })).toBe('invalid_body');
  });

  it('anotações, ocultar e detalhe do Moodle', async () => {
    const id = await item(5001, 101, {
      opened_at: NOW - 5 * D,
      intro_json: JSON.stringify([{ kind: 'paragraph', runs: [{ text: 'Olá' }] }]),
      attachments_json: JSON.stringify([{ name: 'a.pdf', url: 'https://moodle.invalid/a.pdf' }]),
      page_read_at: NOW - 60,
      accepts_submission: 1,
      submission_kind: 'online',
    });
    const d = await patch(id, { notes: 'lembrar', hidden: true });
    expect(d).toMatchObject({ hidden: true, own: null, moodle: { notes: 'lembrar', offline: false, acceptsSubmission: true, introTruncated: false } });
    if (typeof d === 'string') throw new Error(d);
    expect(d.moodle!.intro).toEqual([{ kind: 'paragraph', runs: [{ text: 'Olá' }] }]);
    expect(d.moodle!.attachments).toHaveLength(1);
    expect(d.moodle!.openedAt).toBe(new Date((NOW - 5 * D) * 1000).toISOString());
    expect(await patch(id, { hidden: false })).toMatchObject({ hidden: false, moodle: { notes: 'lembrar' } });
  });

  it('removida do Moodle: só hidden e notes; mover e reordenar = move_not_allowed; DELETE apaga cartão e item', async () => {
    const a = await item(5001, 101, { removed_at: NOW - 60 });
    await item(5002, 101);
    expect(await patch(a, { column: 'doing' })).toBe('move_not_allowed');
    expect(await patch(a, { afterId: null })).toBe('move_not_allowed');
    expect(await patch(a, { notes: 'n', hidden: true })).toMatchObject({ badges: { removed: true }, allowedMoves: [], hidden: true });
    expect(await removeBoardCard(db, a, NOW)).toBe('deleted');
    expect(await db.all('SELECT cmid FROM board_moodle_items')).toEqual([{ cmid: 5002 }]);
  });

  it('termo anterior: PATCH e DELETE = read_only sem gravar, inclusive pedido de movimento proibido', async () => {
    const a = await item(5001, 201);
    const o = await own('P', { courseId: 101 });
    await db.run('UPDATE courses SET term_year = 2026, term_period = 1 WHERE id = 101');
    expect(await patch(a, { column: 'delivered' })).toBe('read_only');
    expect(await patch(a, { notes: 'x' })).toBe('read_only');
    expect(await patch(o.id, { title: 'outro' })).toBe('read_only');
    expect(await removeBoardCard(db, o.id, NOW)).toBe('read_only');
    expect(await db.get<{ title: string }>('SELECT title FROM board_cards WHERE id = ?', [o.id])).toEqual({ title: 'P' });
    expect(await db.get<{ notes: string }>('SELECT notes FROM board_cards WHERE id = ?', [a])).toEqual({ notes: '' });
  });

  it('cartão do Moodle sem removed_at não se exclui; própria se exclui; id inexistente = not_found', async () => {
    const a = await item(5001);
    expect(await removeBoardCard(db, a, NOW)).toBe('not_own');
    const o = await own('P');
    expect(await removeBoardCard(db, o.id, NOW)).toBe('deleted');
    expect(await removeBoardCard(db, o.id, NOW)).toBe('not_found');
    expect(await patch(o.id, { hidden: true })).toBe('not_found');
    expect(await boardCardQuery(db, o.id, NOW)).toBe('not_found');
  });

  it('prazo editado da própria tira de Expiradas de volta à coluna de antes', async () => {
    const a = await own('A', { column: 'blocked', due: { date: '2026-12-10', time: '08:00' } });
    expect(a.column).toBe('expired');
    expect(await patch(a.id, { due: { date: '2026-12-12', time: '23:59' } })).toMatchObject({ column: 'blocked' });
  });

  it('passos e links ficam gravados', async () => {
    const a = await own('A');
    const d = await patch(a.id, { steps: [{ text: 'um', done: true }], links: [{ label: 'Guia', url: 'https://exemplo.invalid' }], description: 'd', observations: 'o' });
    expect(d).toMatchObject({ own: { steps: [{ text: 'um', done: true }], links: [{ label: 'Guia', url: 'https://exemplo.invalid' }], description: 'd', observations: 'o' } });
  });
});

describe('teto de tarefas próprias (harden-delta-review-findings)', () => {
  /** Tarefas próprias gravadas direto no repositório, sem passar pelo teto. */
  const seed = async (n: number, courseId: number | null = null, hidden = 0) => {
    for (let i = 0; i < n; i++) {
      const id = await insertOwnCard(db, { title: `T${i}`, due_at: null, course_id: courseId, description: '', steps_json: '[]', links_json: '[]', observations: '' }, 'todo', -i, NOW);
      if (hidden) await db.run('UPDATE board_cards SET hidden = 1 WHERE id = ?', [id]);
    }
  };
  const rows = async () => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM board_cards'))!.n;

  it('o teto é 200', () => {
    expect(BOARD_OWN_TASK_LIMIT).toBe(200);
  });

  it('com o teto cheio: card_limit e nada gravado; um abaixo cria', async () => {
    await seed(BOARD_OWN_TASK_LIMIT - 1);
    expect(await createBoardCard(db, { title: 'última' }, NOW)).toMatchObject({ title: 'última' });
    const before = await rows();
    expect(await createBoardCard(db, { title: 'uma a mais', description: 'd' }, NOW)).toBe('card_limit');
    expect(await rows()).toBe(before);
  });

  it('com o teto cheio, apagar uma libera a vaga', async () => {
    await seed(BOARD_OWN_TASK_LIMIT);
    expect(await createBoardCard(db, { title: 'x' }, NOW)).toBe('card_limit');
    const one = (await db.get<{ id: number }>("SELECT id FROM board_cards WHERE origin = 'own' LIMIT 1"))!.id;
    expect(await removeBoardCard(db, one, NOW)).toBe('deleted');
    expect(await createBoardCard(db, { title: 'x' }, NOW)).toMatchObject({ title: 'x' });
  });

  it('contam ocultas, de qualquer coluna, com ou sem cadeira; Moodle e semestre anterior não contam', async () => {
    await item(5001, 101);
    await item(5002, 201);
    await seed(5, 102); // vira semestre anterior abaixo
    await db.run('UPDATE courses SET term_year = 2026, term_period = 1 WHERE id = 102');
    await seed(BOARD_OWN_TASK_LIMIT - 3, null);
    await seed(1, 101, 1); // oculta, cadeira atual
    await seed(1, 301); // cadeira sem termo conhecido: atual
    await db.run("UPDATE board_cards SET col = 'delivered' WHERE id = (SELECT MAX(id) FROM board_cards WHERE origin = 'own')");
    expect(await createBoardCard(db, { title: 'cabe' }, NOW)).toMatchObject({ title: 'cabe' });
    expect(await createBoardCard(db, { title: 'não cabe' }, NOW)).toBe('card_limit');
  });
});

describe('lista do quadro sem o texto dos cartões (harden-delta-review-findings)', () => {
  it('a linha da lista não traz os quatro campos de texto; o detalhe traz', async () => {
    const steps = [{ text: 'passo', done: true }];
    const links = [{ label: 'Guia', url: 'https://exemplo.invalid/a' }];
    const a = await own('Completa', { description: 'desc', steps, links, observations: 'obs' });
    const row = (await listBoardJoin(db)).find((r) => r.id === a.id)!;
    for (const k of ['description', 'observations', 'steps_json', 'links_json']) expect(row).not.toHaveProperty(k);
    // @ts-expect-error a linha da lista não tem o texto da tarefa
    void row.description;
    // @ts-expect-error idem
    void row.observations;
    // @ts-expect-error idem
    void row.steps_json;
    // @ts-expect-error idem
    void row.links_json;
    expect(row).toMatchObject({ id: a.id, origin: 'own', title: 'Completa' });
    expect(await boardCardQuery(db, a.id, NOW)).toMatchObject({ own: { description: 'desc', steps, links, observations: 'obs' } });
  });
});
