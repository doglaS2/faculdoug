// F3.2 e F3.3: mural de anotações (design.md §11) e integração com Calendário, Detalhe e Início.
import { describe, expect, it } from 'vitest';
import { ab, APP_URL, attr, axe, click, count, dragBy, evalJs, fill, focus, open, press, reload, snap, text, theme, viewport, wait } from './support/ab';
import { apiFetch } from './support/fixture';
import { SCROLLBAR, scrollbarOf } from './support/scrollbar';

interface ApiNote {
  id: number;
  text: string;
  color: string;
  x: number;
  y: number;
  z: number;
  courseId: number | null;
  dueDate: string | null;
  pinned: boolean;
}

const MUT = { Origin: APP_URL, 'X-Faculdoug': '1', 'content-type': 'application/json' };

async function createNote(body: Partial<ApiNote> & { text: string; x: number; y: number }): Promise<ApiNote> {
  const res = await apiFetch('/api/notes', { method: 'POST', headers: MUT, body: JSON.stringify({ color: 'amarelo', ...body }) });
  if (res.status !== 200) throw new Error(`POST /api/notes respondeu ${res.status}`);
  return (await res.json()) as ApiNote;
}

async function notes(): Promise<ApiNote[]> {
  const res = await apiFetch('/api/notes', { headers: { 'X-Faculdoug': '1' } });
  return (await res.json()) as ApiNote[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Espera a condição sobre `GET /api/notes` (o PATCH é otimista e chega logo depois). */
async function until(pred: (list: ApiNote[]) => boolean, timeoutMs = 5000): Promise<ApiNote[]> {
  const start = Date.now();
  for (;;) {
    const list = await notes();
    if (pred(list)) return list;
    if (Date.now() - start > timeoutMs) throw new Error(`condição não atingida: ${JSON.stringify(list)}`);
    await sleep(150);
  }
}

const noteSel = (id: number) => `[data-note-id="${id}"]`;

async function openBoard() {
  await open('/app/anotacoes');
  await wait('[data-notes-page]');
}

describe('mural de anotações (F3.2)', () => {
  it('dragBy de (100,100) por (300,200) leva a (400,300), acima dos demais, e persiste depois do reload', async () => {
    await viewport(1440, 900);
    await theme('light');
    await createNote({ text: 'Outra anotação', x: 600, y: 200, color: 'azul' });
    const n = await createNote({ text: 'Arrastar esta', x: 100, y: 100 });
    await openBoard();
    await wait(noteSel(n.id));
    // Registra cada frame do post-it durante e depois do arraste: ao soltar, nenhum frame pode voltar a (100,100).
    await evalJs(`(() => {
      const el = document.querySelector('${noteSel(n.id)}');
      const log = [];
      window.__noteFrames = log;
      let n = 0;
      const tick = () => {
        log.push({ left: el.offsetLeft, top: el.offsetTop, dragging: el.dataset.dragging === 'true' });
        if (++n < 600) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return true;
    })()`);
    await dragBy(noteSel(n.id), 300, 200);
    const list = await until((l) => l.find((x) => x.id === n.id)!.x === 400);
    const frames = await evalJs<{ left: number; top: number; dragging: boolean }[]>('window.__noteFrames');
    const firstDrag = frames.findIndex((f) => f.dragging);
    expect(firstDrag).toBeGreaterThanOrEqual(0);
    const afterDrop = frames.slice(firstDrag).filter((f) => !f.dragging);
    expect(afterDrop.length).toBeGreaterThan(0);
    expect(afterDrop.filter((f) => f.left === 100 && f.top === 100)).toEqual([]);
    const moved = list.find((x) => x.id === n.id)!;
    expect({ x: moved.x, y: moved.y }).toEqual({ x: 400, y: 300 });
    expect(moved.z).toBeGreaterThan(Math.max(...list.filter((x) => x.id !== n.id).map((x) => x.z)));
    await reload();
    await wait(noteSel(n.id));
    const pos = await evalJs<{ left: number; top: number; z: string }>(
      `(() => { const el = document.querySelector('${noteSel(n.id)}'); return { left: el.offsetLeft, top: el.offsetTop, z: getComputedStyle(el).zIndex }; })()`,
    );
    expect({ left: pos.left, top: pos.top }).toEqual({ left: 400, top: 300 });
    expect(Number(pos.z)).toBe(moved.z);
  });

  it('se o PATCH do arraste falha, o post-it volta à posição salva e não fica preso onde foi solto', async () => {
    await viewport(1440, 900);
    const n = await createNote({ text: 'Arraste sem rede', x: 100, y: 100 });
    await openBoard();
    await wait(noteSel(n.id));
    await ab(['network', 'route', `${APP_URL}/api/notes/${n.id}`, '--abort']);
    try {
      await dragBy(noteSel(n.id), 300, 200);
      const start = Date.now();
      let pos = { left: -1, top: -1 };
      while (Date.now() - start < 5000) {
        pos = await evalJs<{ left: number; top: number }>(
          `(() => { const el = document.querySelector('${noteSel(n.id)}'); return { left: el.offsetLeft, top: el.offsetTop }; })()`,
        );
        if (pos.left === 100 && pos.top === 100) break;
        await sleep(150);
      }
      expect(pos).toEqual({ left: 100, top: 100 });
      await sleep(1000);
      const after = await evalJs<{ left: number; top: number }>(
        `(() => { const el = document.querySelector('${noteSel(n.id)}'); return { left: el.offsetLeft, top: el.offsetTop }; })()`,
      );
      expect(after).toEqual({ left: 100, top: 100 });
    } finally {
      await ab(['network', 'unroute']);
    }
    const saved = (await notes()).find((x) => x.id === n.id)!;
    expect({ x: saved.x, y: saved.y }).toEqual({ x: 100, y: 100 });
  });

  it('focus no post-it e Shift+ArrowRight movem 64 px e salvam; ArrowDown move 16 px', async () => {
    await viewport(1440, 900);
    const n = await createNote({ text: 'Mover pelo teclado', x: 100, y: 100 });
    await openBoard();
    await wait(noteSel(n.id));
    await focus(noteSel(n.id));
    await press('Shift+ArrowRight');
    await until((l) => l.find((x) => x.id === n.id)!.x === 164);
    await press('ArrowDown');
    const list = await until((l) => l.find((x) => x.id === n.id)!.y === 116);
    expect(list.find((x) => x.id === n.id)!.x).toBe(164);
    expect(await attr(noteSel(n.id), 'aria-label')).toBe('Mover pelo teclado');
  });

  it('"Nova anotação" cria um post-it amarelo; digitar e tirar o foco salva o texto; o limite é 2000', async () => {
    await viewport(1440, 900);
    await openBoard();
    await click('[data-new-note]');
    await wait('[data-note-editor]');
    expect(await attr('[data-note-editor]', 'maxlength')).toBe('2000');
    await fill('[data-note-editor]', 'Estudar árvores AVL');
    await evalJs('document.activeElement && document.activeElement.blur(), true');
    const list = await until((l) => l.some((x) => x.text === 'Estudar árvores AVL'));
    const created = list.find((x) => x.text === 'Estudar árvores AVL')!;
    expect(created.color).toBe('amarelo');
    expect(list).toHaveLength(1);
    // Criado no centro da área visível do mural.
    const view = await evalJs<{ w: number; h: number; l: number; t: number }>(
      "(() => { const b = document.querySelector('[data-note-board-scroll]'); return { w: b.clientWidth, h: b.clientHeight, l: b.scrollLeft, t: b.scrollTop }; })()",
    );
    expect(created.x).toBe(Math.round(view.l + view.w / 2 - 110));
    expect(created.y).toBe(Math.round(view.t + view.h / 2 - 100));
    expect(await text(noteSel(created.id))).toContain('Estudar árvores AVL');
  });

  it('menu: recolorir, fixar, e excluir pede confirmação', async () => {
    await viewport(1440, 900);
    const n = await createNote({ text: 'Usar o menu', x: 100, y: 100 });
    await openBoard();
    await wait(noteSel(n.id));

    await click(`[data-note-menu="${n.id}"]`);
    await wait('[data-note-color-option="rosa"]');
    await click('[data-note-color-option="rosa"]');
    await until((l) => l[0]!.color === 'rosa');
    expect(await attr(noteSel(n.id), 'data-note-color')).toBe('rosa');

    await click(`[data-note-menu="${n.id}"]`);
    await wait('[data-note-action="pin"]');
    await click('[data-note-action="pin"]');
    await until((l) => l[0]!.pinned);

    await click(`[data-note-menu="${n.id}"]`);
    await wait('[data-note-action="delete"]');
    await click('[data-note-action="delete"]');
    await wait('[role="alertdialog"]');
    expect(await count('[role="alertdialog"]')).toBe(1);
    expect(await notes()).toHaveLength(1);
    await click('[data-note-delete-cancel]');
    await wait(300);
    expect(await notes()).toHaveLength(1);

    await click(`[data-note-menu="${n.id}"]`);
    await wait('[data-note-action="delete"]');
    await click('[data-note-action="delete"]');
    await wait('[data-note-delete-confirm]');
    await click('[data-note-delete-confirm]');
    await until((l) => l.length === 0);
    await wait(300);
    expect(await count(noteSel(n.id))).toBe(0);
  });

  it('em 390 px a barra inferior tem 5 itens, com Anotações, e o mural vira coluna com os fixados primeiro', async () => {
    await viewport(390, 844);
    const a = await createNote({ text: 'Fixada antiga', x: 0, y: 0, pinned: true });
    await sleep(1100);
    const b = await createNote({ text: 'Solta recente', x: 300, y: 0 });
    await sleep(1100);
    const c = await createNote({ text: 'Fixada recente', x: 600, y: 0, pinned: true });
    await openBoard();
    await wait('[data-note-list]');
    const labels = await evalJs<string[]>(
      "[...document.querySelectorAll('[data-shell-bottom-nav] [data-bottom-item]')].map(e => e.textContent.trim())",
    );
    expect(labels).toEqual(['Início', 'Cadeiras', 'Calendário', 'Anotações', 'Mais']);
    expect(await count('[data-note-board]')).toBe(0);
    const order = await evalJs<string[]>("[...document.querySelectorAll('[data-note-list] [data-note-id]')].map(e => e.getAttribute('data-note-id'))");
    expect(order).toEqual([c.id, a.id, b.id].map(String));
  });

  it('screenshots do mural nos dois temas e em 390 px, e axe', async () => {
    await viewport(1440, 900);
    const colors = ['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego'] as const;
    const texts = [
      'Estudar árvores AVL para a prova',
      'Levar o pendrive com o relatório',
      'Revisar a lista 4 de Cálculo',
      'Marcar horário de monitoria',
      'Ler o capítulo 3 do livro',
      'Separar fontes para o seminário',
    ];
    for (const [i, color] of colors.entries()) {
      await createNote({
        text: texts[i]!,
        color,
        x: 40 + (i % 3) * 280,
        y: 40 + Math.floor(i / 3) * 260,
        pinned: i === 0,
        courseId: i === 1 ? 104 : null,
        dueDate: i === 2 ? '2026-12-05' : null,
      });
    }
    await openBoard();
    await wait('[data-note-board] [data-note-id]');
    await snap('anotacoes', { settleMs: 600 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-note-board] [data-note-id]');
      await axe({ skipContrast: true });
      // barra de rolagem do mural e da página seguem o tema (regra global de globals.css)
      expect(await scrollbarOf('[data-note-board-scroll]')).toBe(SCROLLBAR[t]);
      expect(await scrollbarOf('html')).toBe(SCROLLBAR[t]);
    }
    await viewport(390, 844);
    await openBoard();
    await wait('[data-note-list] [data-note-id]');
    await snap('anotacoes-390', { settleMs: 600 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-note-list] [data-note-id]');
      await axe({ skipContrast: true });
    }
  });
});

describe('anotações em outras telas (F3.3)', () => {
  it('nota com data 05/12 aparece no Calendário, com ícone e na lista do dia', async () => {
    await viewport(1440, 900);
    await theme('light');
    const now = new Date();
    const year = now.getMonth() === 11 && now.getDate() > 5 ? now.getFullYear() + 1 : now.getFullYear();
    const date = `${year}-12-05`;
    const n = await createNote({ text: 'Entregar maquete', x: 100, y: 100, dueDate: date });
    await open('/app/calendario');
    await wait('[data-calendar-day]');
    for (let i = 0; i < 13; i++) {
      const month = await evalJs<string>("document.querySelector('[data-calendar-month]').getAttribute('data-calendar-month')");
      if (month === date.slice(0, 7)) break;
      await click('[data-calendar-next]');
      await wait(300);
    }
    await wait(`[data-calendar-day="${date}"][data-note-count="1"]`);
    expect(await count(`[data-calendar-day="${date}"] [data-calendar-note-icon]`)).toBe(1);
    expect(await count('[data-calendar-note-icon]')).toBe(1);
    await click(`[data-calendar-day="${date}"]`);
    await wait(`[data-day-note="${n.id}"]`);
    expect(await text(`[data-day-note="${n.id}"]`)).toContain('Entregar maquete');
  });

  it('a partir da Fase 5, o Detalhe da cadeira não tem seção de anotações (§13.4 item 11)', async () => {
    await viewport(1440, 900);
    await createNote({ text: 'Perguntar sobre a prova', x: 100, y: 100, courseId: 104 });
    await open('/app/cadeiras/m104');
    await wait('[data-course-detail="m104"]');
    expect(await count('[data-section="anotacoes"]')).toBe(0);
    expect(await evalJs<string>('document.body.innerText')).not.toContain('Perguntar sobre a prova');
  });

  it('a partir da F5.9, a nota fixada fica só no mural, fora do Início (§13.4 item 12)', async () => {
    await viewport(1440, 900);
    const pinned = await createNote({ text: 'Fixada no mural', x: 100, y: 100, pinned: true });
    await open('/app');
    await wait('[data-home-course]');
    expect(await count('[data-pinned-note]')).toBe(0);
    expect(await evalJs<string>('document.body.innerText')).not.toContain('Fixada no mural');
    await open('/app/anotacoes');
    await wait(`[data-note-id="${pinned.id}"]`);
  });
});
