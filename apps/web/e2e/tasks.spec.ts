// Quadro de tarefas (change add-task-board, design §8 e §9.2): fluxos funcionais contra o mock, só pelos atributos
// de §8.1. Sem conferência de pixel, cor ou animação.
import { formatTz, type BoardCard, type BoardResponse } from '@faculdoug/core';
import { describe, expect, it, vi } from 'vitest';
import { ab, APP_URL, axe, click, count, evalJs, fill, open, press, reload, text, theme, viewport, wait } from './support/ab';
import { apiFetch, mockScenario, syncNow } from './support/fixture';

// Vários testes sincronizam de 2 a 4 vezes com o mock: o teto de 60 s da suíte não basta.
vi.setConfig({ testTimeout: 180_000 });

const MUT = { Origin: APP_URL, 'X-Faculdoug': '1', 'content-type': 'application/json' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function board(view: 'current' | 'past' = 'current'): Promise<BoardResponse> {
  const res = await apiFetch(view === 'past' ? '/api/board?semestres=anteriores' : '/api/board', { headers: { 'X-Faculdoug': '1' } });
  if (res.status !== 200) throw new Error(`GET /api/board respondeu ${res.status}`);
  return (await res.json()) as BoardResponse;
}
const byCmid = async (cmid: number, view: 'current' | 'past' = 'current'): Promise<BoardCard> => {
  const c = (await board(view)).cards.find((x) => x.cmid === cmid);
  if (!c) throw new Error(`cartão do cmid ${cmid} ausente`);
  return c;
};
const byId = async (id: number): Promise<BoardCard | undefined> => (await board()).cards.find((x) => x.id === id);
async function patch(id: number, body: unknown): Promise<number> {
  return (await apiFetch(`/api/board/cards/${id}`, { method: 'PATCH', headers: MUT, body: JSON.stringify(body) })).status;
}
async function createOwn(body: Record<string, unknown>): Promise<BoardCard> {
  const res = await apiFetch('/api/board/cards', { method: 'POST', headers: MUT, body: JSON.stringify(body) });
  if (res.status !== 201) throw new Error(`POST /api/board/cards respondeu ${res.status}`);
  return (await res.json()) as BoardCard;
}
/** Move pela API passando pelas colunas dadas (só destinos permitidos). */
async function walk(id: number, ...cols: string[]): Promise<void> {
  for (const column of cols) expect(await patch(id, { column }), column).toBe(200);
}

/** Lê as páginas que faltaram no primeiro ciclo (10 por sincronização). */
const settle = async () => {
  await syncNow();
  await syncNow();
};
async function openBoard(): Promise<void> {
  await open('/app/tarefas');
  // A visão (atual ou anteriores) fica no sessionStorage, que sobrevive entre testes na mesma aba.
  await wait('[data-board-term="current"]');
  if ((await evalJs<string | null>("document.querySelector('[data-board-term=\"current\"]').getAttribute('aria-pressed')")) !== 'true') {
    await click('[data-board-term="current"]');
  }
  await wait('[data-board] [data-board-column="todo"] [data-board-card]');
}
const card = (id: number) => `[data-board-card="${id}"]`;
const columnOf = (id: number) => evalJs<string | null>(`document.querySelector('${card(id)}')?.closest('[data-board-column]')?.getAttribute('data-board-column') ?? null`);
const bodyText = () => evalJs<string>('document.body.innerText');

async function boxOf(sel: string): Promise<{ x: number; y: number; width: number; height: number }> {
  return ((await ab(['get', 'box', sel])) as { box: { x: number; y: number; width: number; height: number } }).box;
}
/** Arrasta com o mouse (passos inteiros: o agent-browser só aceita coordenada inteira). */
async function dragTo(src: string, dst: string, release = true): Promise<void> {
  const a = await boxOf(src);
  const b = await boxOf(dst);
  const x0 = Math.round(a.x + a.width / 2);
  const y0 = Math.round(a.y + a.height / 2);
  const x1 = Math.round(b.x + b.width / 2);
  const y1 = Math.round(b.y + Math.min(b.height / 2, 160));
  await ab(['mouse', 'move', String(x0), String(y0)]);
  await ab(['mouse', 'down']);
  for (let i = 1; i <= 12; i++) {
    await ab(['mouse', 'move', String(Math.round(x0 + ((x1 - x0) * i) / 12)), String(Math.round(y0 + ((y1 - y0) * i) / 12))]);
    await sleep(30);
  }
  if (release) {
    await ab(['mouse', 'up']);
    await sleep(500);
  }
}
/** Abre o "Mover para…" do cartão (desktop: menu ao lado do botão) e lista os destinos. */
async function moveOptions(id: number): Promise<string[]> {
  await evalJs(`document.querySelector('${card(id)} [data-card-open]').focus()`);
  await click(`${card(id)} [data-card-move]`);
  await wait('[data-board-move] [data-move-to]');
  return evalJs<string[]>("[...document.querySelectorAll('[data-board-move] [data-move-to]')].map((e) => e.getAttribute('data-move-to'))");
}

describe('Quadro de tarefas: cartões do Moodle', () => {
  it('cada tarefa e questionário do Moodle entra em A fazer; atividade nova entra no topo', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openBoard();
    const b = await board();
    expect(b.term).toBe('2026/2');
    expect(await count('[data-board-column]')).toBe(6);
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-board-column]')].map((e) => e.getAttribute('data-board-column'))")).toEqual([
      'todo',
      'doing',
      'blocked',
      'ready',
      'delivered',
      'expired',
    ]);
    const c = await byCmid(5101);
    expect(await columnOf(c.id)).toBe('todo');
    expect(await evalJs<string | null>(`document.querySelector('${card(c.id)}').getAttribute('data-origin')`)).toBe('moodle');
    expect(await count(`${card(c.id)} [data-badge="origin"]`)).toBe(1);
    // Sem prazo: selo e nunca vence.
    const noDue = await byCmid(5108);
    expect(await count(`${card(noDue.id)} [data-badge="noDue"]`)).toBe(1);
    // Contagem inclui todos os cartões da coluna.
    expect(Number(await text('[data-board-column="todo"] [data-board-count]'))).toBe(b.cards.filter((x) => x.column === 'todo').length);
    expect(await count('[data-board-chip]')).toBe(1);
    await axe({ include: '[data-board]' });

    const before = (await board()).cards.filter((x) => x.column === 'todo').map((x) => x.id);
    await mockScenario('new-activity');
    await syncNow();
    await reload();
    await wait('[data-board-column="todo"] [data-board-card]');
    const novo = await byCmid(5029);
    if (novo.column === 'expired') {
      // A página da tarefa foi lida no mesmo ciclo e o prazo do mock já passou: Expiradas é o certo.
      expect(novo.dueAt !== null && new Date(novo.dueAt).getTime() < Date.now()).toBe(true);
    } else {
      expect(novo.column).toBe('todo');
      // Acima de todo cartão que já estava em A fazer (outro que mudou de coluna no mesmo ciclo também vai ao topo).
      const order = (await evalJs<string[]>("[...document.querySelectorAll('[data-board-column=\"todo\"] [data-board-card]')].map((e) => e.getAttribute('data-board-card'))")).map(Number);
      const stayed = before.filter((id) => order.includes(id)).map((id) => order.indexOf(id));
      expect(order.indexOf(novo.id)).toBeLessThan(Math.min(...stayed));
    }
  });

  it('vai sozinha para Entregue quando o Moodle registra a entrega, de qualquer coluna; a vencida chega com atraso', async () => {
    await viewport(1440, 900);
    await settle();
    const t = await byCmid(5101);
    await walk(t.id, 'doing');
    const late = await byCmid(5104);
    expect(late.column).toBe('expired');
    expect(late.badges.acceptsLate).toBe(true);
    await mockScenario('board-submit');
    await syncNow();
    await openBoard();
    expect(await columnOf(t.id)).toBe('delivered');
    expect(await columnOf(late.id)).toBe('delivered');
    expect(await count(`${card(late.id)} [data-badge="late"]`)).toBe(1);
    expect(await count(`${card(t.id)} [data-badge="late"]`)).toBe(0);
  });

  it('Expiradas no prazo; prazo movido pelo professor tira de Expiradas', async () => {
    await viewport(1440, 900);
    await openBoard();
    const t = await byCmid(5105);
    expect(await columnOf(t.id)).toBe('expired');
    await mockScenario('board-due-moved');
    await syncNow();
    await reload();
    await wait(card(t.id));
    expect(await columnOf(t.id)).toBe('todo');
  });

  it('entrega desfeita no Moodle volta à coluna de antes; com o prazo vencido, vai para Expiradas', async () => {
    await viewport(1440, 900);
    const t = await byCmid(5101);
    await walk(t.id, 'doing', 'ready');
    await mockScenario('board-submit');
    await syncNow();
    expect((await byCmid(5101)).column).toBe('delivered');
    expect((await byCmid(5102)).column).toBe('delivered');
    await mockScenario('board-reopen');
    await syncNow();
    await openBoard();
    expect(await columnOf(t.id)).toBe('ready');
    expect(await columnOf((await byCmid(5102)).id)).toBe('expired');
  });

  it('tarefa sem envio online: Entregue à mão, desfazer, e Entregue sozinha quando a nota sai', async () => {
    await viewport(1440, 900);
    await settle();
    const t = await byCmid(5106);
    await walk(t.id, 'doing', 'ready');
    await openBoard();
    expect(await moveOptions(t.id)).toEqual(['doing', 'delivered']);
    await click('[data-board-move] [data-move-to="delivered"]');
    await sleep(800);
    expect(await columnOf(t.id)).toBe('delivered');
    expect((await byCmid(5106)).deliveredManually).toBe(true);
    // Desfazer: volta a Pronto.
    expect(await moveOptions(t.id)).toEqual(['ready']);
    await click('[data-board-move] [data-move-to="ready"]');
    await sleep(800);
    expect(await columnOf(t.id)).toBe('ready');
    expect((await byCmid(5106)).deliveredAt).toBeNull();
    // A nota sai: vai sozinha, com "Nota saiu", sem desfazer.
    await mockScenario('board-grade');
    await syncNow();
    await reload();
    await wait(card(t.id));
    expect(await columnOf(t.id)).toBe('delivered');
    expect(await count(`${card(t.id)} [data-badge="graded"]`)).toBe(1);
    expect(await count(`${card(t.id)} [data-card-move]`)).toBe(0);
  });
});

describe('Quadro de tarefas: movimentos', () => {
  it('arrasto permitido grava; colunas proibidas ficam apagadas com cadeado e não aceitam; Travado nunca vai direto a Pronto; Moodle nunca à mão para Entregue', async () => {
    await viewport(1440, 900);
    const own = await createOwn({ title: 'Arrastar para Fazendo' });
    const m = await byCmid(5101);
    await walk(m.id, 'doing', 'ready');
    await openBoard();
    await dragTo(card(own.id), '[data-board-column="doing"] [data-board-list]');
    await reload();
    await wait(card(own.id));
    expect(await columnOf(own.id)).toBe('doing');

    // Durante o arrasto do Moodle em Pronto: só Pronto e Fazendo aceitam.
    await dragTo(card(m.id), '[data-board-column="expired"] [data-board-list]', false);
    const forbidden = await evalJs<string[]>("[...document.querySelectorAll('[data-board-column][data-forbidden=\"true\"]')].map((e) => e.getAttribute('data-board-column'))");
    expect(forbidden.sort()).toEqual(['blocked', 'delivered', 'expired', 'todo']);
    expect(await count('[data-drop-hint="lock"]')).toBe(4);
    await ab(['mouse', 'up']);
    await sleep(600);
    expect((await byCmid(5101)).column).toBe('ready');

    // Pela API: os dois movimentos proibidos respondem 409 e nada muda.
    const blocked = await createOwn({ title: 'Travada', column: 'blocked' });
    expect(await patch(blocked.id, { column: 'ready' })).toBe(409);
    expect(await patch(m.id, { column: 'delivered' })).toBe(409);
    expect((await byId(blocked.id))?.column).toBe('blocked');
    await reload();
    await wait(card(blocked.id));
    expect(await moveOptions(blocked.id)).toEqual(['todo', 'doing']);
    await press('Escape');
    expect(await moveOptions(m.id)).toEqual(['doing']);
    await press('Escape');
    // "Mover para…" sem posição vai para o topo do destino.
    await click(`${card(own.id)} [data-card-move]`).catch(() => undefined);
    await press('Escape');
    const o2 = await createOwn({ title: 'Vai para o topo' });
    await reload();
    await wait(card(o2.id));
    await moveOptions(o2.id);
    await click('[data-board-move] [data-move-to="doing"]');
    await sleep(800);
    expect(await evalJs<string | null>("document.querySelector('[data-board-column=\"doing\"] [data-board-card]').getAttribute('data-board-card')")).toBe(String(o2.id));
  });
});

describe('Quadro de tarefas: tarefa própria', () => {
  it('criar, editar, mover até Entregue, desfazer, expirar e excluir', async () => {
    await viewport(1440, 900);
    await theme('dark');
    await openBoard();
    await click('[data-board-new]');
    await wait('[data-board-new-dialog] [data-field="title"]');
    await fill('[data-board-new-dialog] [data-field="title"]', 'Imprimir relatório');
    await click('[data-board-create]');
    await sleep(800);
    const created = (await board()).cards.find((c) => c.title === 'Imprimir relatório')!;
    expect(created).toMatchObject({ origin: 'own', column: 'todo', badges: { noDue: true } });
    expect(await count(`${card(created.id)} [data-badge="noDue"]`)).toBe(1);

    // Editar o título no detalhe: grava 800 ms depois.
    await click(card(created.id));
    await wait(`[data-board-detail="${created.id}"] [data-field="title"]`);
    expect(await evalJs<string>('location.search')).toContain(`cartao=${created.id}`);
    await fill(`[data-board-detail="${created.id}"] [data-field="title"]`, 'Imprimir relatório final');
    await sleep(1500);
    expect((await byId(created.id))?.title).toBe('Imprimir relatório final');
    await click('[data-detail-close]');

    // Mover até Entregue e desfazer.
    await walk(created.id, 'doing', 'ready');
    await reload();
    await wait(card(created.id));
    expect(await moveOptions(created.id)).toEqual(['doing', 'delivered']);
    await click('[data-board-move] [data-move-to="delivered"]');
    await sleep(800);
    expect(await columnOf(created.id)).toBe('delivered');
    await moveOptions(created.id);
    await click('[data-board-move] [data-move-to="ready"]');
    await sleep(800);
    expect((await byId(created.id))).toMatchObject({ column: 'ready', deliveredAt: null });

    // Expirar: em Fazendo, com prazo de ontem, vai para Expiradas; prazo novo devolve.
    await walk(created.id, 'doing');
    expect(await patch(created.id, { due: { date: '2020-01-10', time: '10:00' } })).toBe(200);
    await reload();
    await wait(card(created.id));
    expect(await columnOf(created.id)).toBe('expired');
    expect(await patch(created.id, { due: null })).toBe(200);
    expect((await byId(created.id))?.column).toBe('doing');

    // Excluir com confirmação.
    await reload();
    await wait(card(created.id));
    await click(card(created.id));
    await wait('[data-card-delete]');
    await click('[data-card-delete]');
    await wait('[data-confirm-delete]');
    expect(await bodyText()).toContain('Excluir esta tarefa?');
    await click('[data-confirm-delete]');
    await sleep(800);
    expect(await byId(created.id)).toBeUndefined();
    expect(await count(card(created.id))).toBe(0);
  });

  it('ocultar deixa o cartão na coluna, transparente e contado; mostrar desfaz', async () => {
    await viewport(1440, 900);
    await openBoard();
    const t = await byCmid(5101);
    const before = await text('[data-board-column="todo"] [data-board-count]');
    await click(card(t.id));
    await wait('[data-card-hide]');
    await click('[data-card-hide]');
    await sleep(800);
    expect(await evalJs<string | null>(`document.querySelector('${card(t.id)}').getAttribute('data-hidden')`)).toBe('true');
    expect(await columnOf(t.id)).toBe('todo');
    expect(await text('[data-board-column="todo"] [data-board-count]')).toBe(before);
    await click('[data-card-hide]');
    await sleep(800);
    expect(await evalJs<string | null>(`document.querySelector('${card(t.id)}').getAttribute('data-hidden')`)).toBe('false');
  });
});

describe('Quadro de tarefas: Entregue', () => {
  it('7 dias mostra os recentes e recolhe os antigos; "Ver todas", "Recolher anteriores" e os filtros', async () => {
    await viewport(1440, 900);
    await settle();
    const delivered = (await board()).cards.filter((c) => c.column === 'delivered');
    const within = (days: number) => delivered.filter((c) => c.deliveredAt === null || Date.now() - new Date(c.deliveredAt).getTime() <= days * 86_400_000).length;
    expect(delivered.length).toBeGreaterThan(within(7));
    await openBoard();
    // Os de fora da janela ficam montados, mas recolhidos (inert): conta só os abertos.
    const shown = () => count('[data-board-column="delivered"] [data-board-card]:not([data-board-collapsed] *)');
    expect(await shown()).toBe(within(7));
    expect(await text('[data-board-expand]')).toContain(`(+${delivered.length - within(7)})`);
    await click('[data-board-expand]');
    expect(await shown()).toBe(delivered.length);
    await click('[data-board-collapse]');
    expect(await shown()).toBe(within(7));
    await click('[data-board-range="30"]');
    expect(await shown()).toBe(within(30));
    await click('[data-board-range="semester"]');
    expect(await shown()).toBe(delivered.length);
    expect(await count('[data-board-expand]')).toBe(0);
    // O filtro fica na sessão do navegador.
    await reload();
    await wait('[data-board-column="delivered"] [data-board-card]');
    expect(await shown()).toBe(delivered.length);
  });
});

describe('Quadro de tarefas: removida do Moodle e Semestres anteriores', () => {
  it('"removida do Moodle" só depois de duas leituras boas seguidas; leitura sem seções nunca marca', async () => {
    await viewport(1440, 900);
    const q = await byCmid(5111);
    await walk(q.id, 'doing');
    await mockScenario('board-empty-state');
    await syncNow();
    await syncNow();
    expect((await byCmid(5111)).badges.removed).toBe(false);
    await mockScenario('board-remove');
    await syncNow();
    expect((await byCmid(5111)).badges.removed).toBe(false);
    await syncNow();
    const removed = await byCmid(5111);
    expect(removed).toMatchObject({ column: 'doing', badges: { removed: true }, allowedMoves: [] });
    await openBoard();
    expect(await count(`${card(q.id)} [data-badge="removed"]`)).toBe(1);
    expect(await count(`${card(q.id)} [data-card-move]`)).toBe(0);
    await click(card(q.id));
    await wait('[data-detail-removed]');
    expect(await text('[data-detail-removed]')).toBe('Esta atividade não está mais no Moodle.');
    await click('[data-card-delete]');
    await wait('[data-confirm-delete]');
    await click('[data-confirm-delete]');
    await sleep(800);
    expect((await board()).cards.some((c) => c.id === q.id)).toBe(false);
   });

  it('Semestres anteriores: os cartões do termo que acabou ficam só leitura, com o termo', async () => {
    await viewport(1440, 900);
    const t = await byCmid(5101);
    await walk(t.id, 'doing');
    await mockScenario('board-next-term');
    await syncNow();
    expect((await board()).cards.some((c) => c.cmid === 5101)).toBe(false);
    const past = await byCmid(5101, 'past');
    expect(past).toMatchObject({ column: 'doing', readOnly: true, term: '2026/2', allowedMoves: [] });
    expect(await patch(past.id, { column: 'todo' })).toBe(409);
    expect(await patch(past.id, { hidden: true })).toBe(409);

    await open('/app/tarefas');
    await wait('[data-board-term="past"]');
    await click('[data-board-term="past"]');
    await wait(card(past.id));
    expect(await columnOf(past.id)).toBe('doing');
    expect(await text(card(past.id))).toContain('2026/2');
    expect(await count('[data-card-move]')).toBe(0);
    // Nova tarefa fica no lugar, desabilitada (layout estável entre as visões).
    expect(await evalJs<boolean>("document.querySelector('[data-board-new]').disabled")).toBe(true);
    expect(await evalJs<boolean>("document.querySelector('[data-board-new-col]').disabled")).toBe(true);
    await click(card(past.id));
    await wait(`[data-board-detail="${past.id}"]`);
    expect(await count('[data-card-hide]')).toBe(0);
    expect(await count('[data-card-delete]')).toBe(0);
    expect(await evalJs<boolean>("document.querySelector('[data-field=\"notes\"]').readOnly")).toBe(true);
    // Link para o cartão congelado abre Semestres anteriores com o detalhe.
    await evalJs("sessionStorage.removeItem('faculdoug.board.view')");
    await open(`/app/tarefas?cartao=${past.id}`);
    await wait(`[data-board-detail="${past.id}"]`);
    expect(await evalJs<string | null>("document.querySelector('[data-board-term=\"past\"]').getAttribute('aria-pressed')")).toBe('true');
  });
});

describe('Quadro de tarefas: cabeçalho, colunas vazias, selos e fundo', () => {
  it('chip de data e semestre, texto próprio por coluna vazia, "Hoje"/"Amanhã", "ainda aceita envios" e o fundo animado entre as colunas', async () => {
    await viewport(1440, 900);
    // "ainda aceita envios" vem da página da tarefa, lida por gatilho em até 10 por ciclo.
    await settle();
    const day = (offset: number) => formatTz(new Date(Date.now() + offset * 86_400_000), 'yyyy-MM-dd');
    const today = await createOwn({ title: 'Vence hoje', due: { date: day(0), time: '23:59' } });
    const tomorrow = await createOwn({ title: 'Vence amanhã', due: { date: day(1), time: '12:00' } });
    await openBoard();
    expect(await text('[data-board-chip]')).toMatch(/^\d{1,2} [a-z]{3} · Semestre 2026\/2$/);
    expect(await text('[data-board-column="blocked"] [data-board-empty]')).toBe('Nada travado.');
    expect(await count(`${card(today.id)} [data-badge="dueToday"]`)).toBe(1);
    expect(await count(`${card(tomorrow.id)} [data-badge="dueTomorrow"]`)).toBe(1);
    const late = await byCmid(5104);
    expect(await count(`${card(late.id)} [data-badge="acceptsLate"]`)).toBe(1);
    expect(await text(`${card(late.id)} [data-badge="acceptsLate"]`)).toBe('ainda aceita envios');
    // Fundo animado real: o canvas do CloudBackdrop existe e nem a página nem o quadro pintam fundo.
    expect(await count('[data-cloud-backdrop]')).toBe(1);
    const bg = await evalJs<string[]>(
      "['[data-tasks-page]', '[data-board]'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor)",
    );
    expect(bg).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  });
});

describe('Quadro de tarefas: links e largura', () => {
  it('?cmid= abre o detalhe do cartão; sem cartão, aviso e quadro sem detalhe', async () => {
    await viewport(1440, 900);
    await open('/app/tarefas?cmid=5011');
    const t = await byCmid(5011);
    await wait(`[data-board-detail="${t.id}"]`);
    expect(await evalJs<string>('location.search')).toContain(`cartao=${t.id}`);
    expect(await evalJs<string | null>(`document.querySelector('[data-board-detail]').getAttribute('data-detail-mode')`)).toBe('modal');
    await open('/app/tarefas?cmid=9999');
    await wait('[data-board] [data-board-card]');
    await sleep(500);
    expect(await bodyText()).toContain('Esse cartão não está mais no quadro.');
    expect(await count('[data-board-detail]')).toBe(0);
  });

  it('a partir de 900 px as seis colunas cabem, com o detalhe fechado e aberto, sem rolagem horizontal', async () => {
    const long = await createOwn({ title: 'X'.repeat(200) });
    for (const [w, h] of [
      [900, 800],
      [1024, 768],
      [1280, 800],
      [1440, 900],
    ] as const) {
      await viewport(w, h);
      await openBoard();
      await wait(card(long.id));
      for (const opened of [false, true]) {
        if (opened) {
          await click(card(long.id));
          await wait(`[data-board-detail="${long.id}"]`);
          expect(await evalJs<string | null>(`document.querySelector('[data-board-detail]').getAttribute('data-detail-mode')`), `${w}`).toBe('modal');
        }
        const fit = await evalJs<{ board: boolean; doc: boolean; inside: boolean }>(
          `(() => { const b = document.querySelector('[data-board]'); const cols = [...document.querySelectorAll('[data-board-column]')];
            return { board: b.scrollWidth <= b.clientWidth, doc: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
              inside: cols.length === 6 && cols.every((c) => { const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5; }) }; })()`,
        );
        expect(fit, `${w}x${h} detalhe ${opened ? 'aberto' : 'fechado'}`).toEqual({ board: true, doc: true, inside: true });
        if (opened) {
          // Pop-up centrado, dentro da janela e sem passar de 640 px.
          const box = await evalJs<{ centered: boolean; inside: boolean; narrow: boolean }>(
            `(() => { const r = document.querySelector('[data-board-detail]').getBoundingClientRect();
              return { centered: Math.abs(r.left + r.width / 2 - innerWidth / 2) <= 1, inside: r.top >= 0 && r.bottom <= innerHeight, narrow: r.width <= 640.5 }; })()`,
          );
          expect(box, `${w}`).toEqual({ centered: true, inside: true, narrow: true });
        }
      }
      await press('Escape');
    }
  });

  it('detalhe no pop-up: foco preso, Esc, fundo e X fecham, o foco volta ao cartão e o fundo não rola', async () => {
    await viewport(1440, 900);
    await openBoard();
    const t = await byCmid(5101);
    const backOnCard = `document.activeElement?.closest('[data-board-card]')?.getAttribute('data-board-card') === '${t.id}'`;
    const openDetail = async () => {
      await click(`${card(t.id)} [data-card-open]`);
      await wait(`[data-board-detail="${t.id}"][data-detail-mode="modal"]`);
    };
    const closed = async () => {
      await sleep(300);
      expect(await count('[data-board-detail]')).toBe(0);
      expect(await evalJs<boolean>(backOnCard)).toBe(true);
    };

    await openDetail();
    // O foco começa no painel, não no X; o Tab não sai do pop-up; o corpo fica travado.
    expect(await evalJs<boolean>("document.activeElement?.hasAttribute('data-board-detail')")).toBe(true);
    expect(await evalJs<boolean>("document.body.hasAttribute('data-scroll-locked')")).toBe(true);
    for (let i = 0; i < 12; i++) await press('Tab');
    expect(await evalJs<boolean>("!!document.activeElement?.closest('[data-board-detail]')")).toBe(true);
    // Orientações em seções numeradas, sem HTML do Moodle e só com links http(s).
    expect(await count('[data-detail-intro] .board-guide-step')).toBeGreaterThan(0);
    expect(await count('[data-detail-intro] img, [data-detail-intro] iframe, [data-detail-intro] script')).toBe(0);
    expect(await evalJs<boolean>("[...document.querySelectorAll('[data-detail-intro] a')].every((a) => /^https?:/.test(a.getAttribute('href')))")).toBe(true);
    await press('Escape');
    await closed();

    await openDetail();
    await ab(['mouse', 'move', '20', '450']);
    await ab(['mouse', 'down']);
    await ab(['mouse', 'up']);
    await closed();

    await openDetail();
    await click('[data-detail-close]');
    await closed();
  });

  it('abaixo de 900 px (640×800) é o quadro de uma coluna, sem arrasto, e o detalhe abre no diálogo do app', async () => {
    await viewport(640, 800);
    await openBoard();
    expect(await count('[data-col-name]')).toBe(1);
    expect(await text('[data-col-name]')).toBe('A fazer');
    expect(await count('[data-board-fab]')).toBe(1);
    expect(await evalJs<boolean>('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true);
    // Só a coluna atual fica dentro da janela.
    const inside = await evalJs<number>(
      "[...document.querySelectorAll('[data-board-column]')].filter((c) => { const r = c.getBoundingClientRect(); return r.left >= -0.5 && r.right <= innerWidth + 0.5; }).length",
    );
    expect(inside).toBe(1);
    const t = await byCmid(5101);
    await click(card(t.id));
    await wait(`[data-board-detail="${t.id}"][data-detail-mode="sheet"]`);
  });
});

describe('Quadro de tarefas: celular', () => {
  it('390 px: uma coluna por vez, setas e pontos, "Mover para…" só com os destinos permitidos e botão flutuante', async () => {
    await viewport(390, 844);
    await theme('light');
    await openBoard();
    expect(await text('[data-col-name]')).toBe('A fazer');
    expect(await evalJs<boolean>("document.querySelector('[data-col-prev]').disabled")).toBe(true);
    await click('[data-col-next]');
    await sleep(500);
    expect(await text('[data-col-name]')).toBe('Fazendo');
    await click('[data-col-dot="expired"]');
    await sleep(600);
    expect(await text('[data-col-name]')).toBe('Expiradas');
    expect(await evalJs<boolean>("document.querySelector('[data-col-next]').disabled")).toBe(true);
    expect(await evalJs<boolean>('document.documentElement.scrollWidth <= document.documentElement.clientWidth')).toBe(true);
    expect(await count('[data-board-fab]')).toBe(1);
    expect(await count('[data-shell-bottom-nav]')).toBe(1);
    // A barra de baixo continua livre: o botão flutuante fica acima dela.
    const fabBottom = (await boxOf('[data-board-fab]')).y + (await boxOf('[data-board-fab]')).height;
    expect(fabBottom).toBeLessThanOrEqual((await boxOf('[data-shell-bottom-nav]')).y);

    // "Mover para…" na bandeja: só Fazendo e Travado para A fazer; tocar fora fecha sem mover.
    await click('[data-col-dot="todo"]');
    await sleep(600);
    const t = await byCmid(5101);
    await click(`${card(t.id)} [data-card-move]`);
    await wait('[data-board-move] [data-move-to]');
    expect(await evalJs<string[]>("[...document.querySelectorAll('[data-board-move] [data-move-to]')].map((e) => e.getAttribute('data-move-to'))")).toEqual(['doing', 'blocked']);
    expect(await evalJs<number>("[...document.querySelectorAll('[data-board-move] button')].filter((b) => b.offsetParent && /fechar/i.test(b.getAttribute('aria-label') ?? '') && b.textContent.trim() === 'X').length")).toBe(0);
    await ab(['mouse', 'move', '195', '60']);
    await ab(['mouse', 'down']);
    await ab(['mouse', 'up']);
    await sleep(600);
    expect(await count('[data-board-move]')).toBe(0);
    expect((await byCmid(5101)).column).toBe('todo');
    await click(`${card(t.id)} [data-card-move]`);
    await wait('[data-board-move] [data-move-to="doing"]');
    await click('[data-board-move] [data-move-to="doing"]');
    await sleep(800);
    expect((await byCmid(5101)).column).toBe('doing');

    // Nova tarefa com título digitado: fechar pede "Descartar esta tarefa?".
    await click('[data-board-fab]');
    await wait('[data-board-new-dialog] [data-field="title"]');
    await fill('[data-board-new-dialog] [data-field="title"]', 'Rascunho');
    await press('Escape');
    await wait('[data-keep-editing]');
    expect(await bodyText()).toContain('Descartar esta tarefa?');
    await click('[data-keep-editing]');
    await sleep(300);
    expect(await evalJs<string>("document.querySelector('[data-board-new-dialog] [data-field=\"title\"]').value")).toBe('Rascunho');
  });
});
