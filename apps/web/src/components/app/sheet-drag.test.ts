import { describe, expect, it, vi } from 'vitest';
import {
  attachSheetDrag,
  DISMISS_FRACTION,
  DISMISS_VELOCITY,
  releaseVelocity,
  shouldDismiss,
  type SheetDragWindow,
} from './sheet-drag';

describe('shouldDismiss', () => {
  it('fecha ao soltar além de 30 % da altura, mesmo devagar', () => {
    expect(shouldDismiss(400 * DISMISS_FRACTION, 400, 0)).toBe(true);
    expect(shouldDismiss(400 * DISMISS_FRACTION - 1, 400, 0)).toBe(false);
  });

  it('fecha com velocidade para baixo, desde que o dedo tenha andado um pouco', () => {
    expect(shouldDismiss(30, 400, DISMISS_VELOCITY)).toBe(true);
    expect(shouldDismiss(8, 400, DISMISS_VELOCITY * 3)).toBe(false);
    expect(shouldDismiss(30, 400, DISMISS_VELOCITY - 0.01)).toBe(false);
  });

  it('nunca fecha sem deslocamento para baixo', () => {
    expect(shouldDismiss(0, 400, 5)).toBe(false);
    expect(shouldDismiss(-20, 400, 5)).toBe(false);
  });
});

describe('releaseVelocity', () => {
  it('usa só os últimos 100 ms', () => {
    expect(releaseVelocity([[0, 0], [500, 10], [550, 30], [600, 60]])).toBeCloseTo(0.5);
  });

  it('é zero com uma amostra só ou sem amostras', () => {
    expect(releaseVelocity([[10, 50]])).toBe(0);
    expect(releaseVelocity([])).toBe(0);
  });
});

/** Painel falso: só o que o gesto usa do elemento. */
class FakePanel {
  style = { transition: '', translate: '' };
  dataset: Record<string, string> = { state: 'open' };
  offsetHeight = 400;
  isConnected = true;
  listeners = new Map<string, (e: unknown) => void>();
  captured = new Set<number>();
  region = { inside: true };
  addEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.set(type, fn);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
  dispatchEvent() {
    return true;
  }
  contains() {
    return this.region.inside;
  }
  setPointerCapture(id: number) {
    this.captured.add(id);
  }
  hasPointerCapture(id: number) {
    return this.captured.has(id);
  }
  releasePointerCapture(id: number) {
    this.captured.delete(id);
  }
  pointer(type: string, y: number, { onHandle = true, t = 0 } = {}) {
    const target = { closest: (sel: string) => (sel === '[data-sheet-drag]' && onHandle ? {} : null) };
    this.listeners.get(type)?.({ pointerId: 1, pointerType: 'touch', button: 0, clientX: 100, clientY: y, timeStamp: t, target });
  }
  /** Arrasta da posição 100 até `100 + dy`, em passos de 10 px a cada 40 ms (devagar). */
  drag(dy: number, opts?: { onHandle?: boolean }) {
    this.pointer('pointerdown', 100, { ...opts, t: 0 });
    let t = 0;
    for (let y = 10; y <= dy; y += 10) this.pointer('pointermove', 100 + y, { ...opts, t: (t += 40) });
    this.pointer('pointerup', 100 + dy, { ...opts, t: t + 40 });
  }
}

function fakeWin(reduced = false) {
  let now = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  const win: SheetDragWindow = {
    matchMedia: (q: string) => ({ matches: q.includes('reduced-motion') ? reduced : true }),
    setTimeout: (fn, ms) => {
      timers.set(next, { at: now + ms, fn });
      return next++;
    },
    clearTimeout: (id) => void timers.delete(id),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    performance: { now: () => now },
  };
  // Avança de 10 em 10 ms, para os timers criados por outros timers rodarem na hora certa.
  const advance = (ms: number) => {
    for (const end = now + ms; now < end; ) {
      now += 10;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.fn();
        }
      }
    }
  };
  return { win, advance };
}

describe('attachSheetDrag', () => {
  it('pouco arrasto: não pede para fechar e o painel volta', () => {
    const panel = new FakePanel();
    const { win, advance } = fakeWin();
    const onDismiss = vi.fn();
    attachSheetDrag(panel as unknown as HTMLElement, { onDismiss }, win);
    panel.drag(40);
    advance(500);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(panel.style.translate).toBe('');
  });

  it('arrasto longo com quem usa fechando: pede para fechar uma vez e não volta', () => {
    const panel = new FakePanel();
    const { win, advance } = fakeWin();
    const onDismiss = vi.fn(() => {
      panel.dataset.state = 'closed';
    });
    attachSheetDrag(panel as unknown as HTMLElement, { onDismiss }, win);
    panel.drag(200);
    advance(500);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(panel.dataset.sheetDismissed).toBe('');
    expect(panel.style.translate).toBe('0 432px');
  });

  it('arrasto longo com rascunho (quem usa abre a confirmação e não fecha): o painel volta para o lugar', () => {
    const panel = new FakePanel();
    const { win, advance } = fakeWin();
    const onDismiss = vi.fn(); // o Composer com rascunho só abre "Descartar este e-mail?"
    attachSheetDrag(panel as unknown as HTMLElement, { onDismiss }, win);
    panel.drag(200);
    advance(500);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(panel.style.translate).toBe('');
    expect(panel.dataset.sheetDismissed).toBeUndefined();
  });

  it('com movimento reduzido também volta, sem transição', () => {
    const panel = new FakePanel();
    const { win, advance } = fakeWin(true);
    const onDismiss = vi.fn();
    attachSheetDrag(panel as unknown as HTMLElement, { onDismiss }, win);
    panel.drag(200);
    advance(200);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(panel.style.translate).toBe('');
    expect(panel.style.transition).toBe('');
  });

  it('gesto fora da alça e do cabeçalho (conteúdo que rola) não arrasta', () => {
    const panel = new FakePanel();
    const { win, advance } = fakeWin();
    const onDismiss = vi.fn();
    attachSheetDrag(panel as unknown as HTMLElement, { onDismiss }, win);
    panel.drag(200, { onHandle: false });
    advance(500);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(panel.style.translate).toBe('');
  });
});
