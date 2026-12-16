import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BLUR_FRAME_FALLBACK_MS,
  SHEET_MOVE_EVENT,
  startBlurFrame,
  STRIP_SIDES,
  stripRects,
  type BlurFrameWindow,
  type BoxRect,
  type StripSide,
} from './blur-frame';

/** Estilo inline mínimo: propriedades por nome CSS e as atribuições diretas (left, display…). */
class FakeStyle {
  props = new Map<string, string>();
  left = '';
  top = '';
  width = '';
  height = '';
  display = 'none';
  setProperty(name: string, value: string) {
    this.props.set(name, value);
  }
  getPropertyValue(name: string) {
    return this.props.get(name) ?? '';
  }
  removeProperty(name: string) {
    this.props.delete(name);
    return '';
  }
}

class FakeElement {
  style = new FakeStyle();
  attrs = new Map<string, string>();
  listeners = new Map<string, Set<(e: Event) => void>>();
  rect: BoxRect = { left: 490, top: 60, right: 950, bottom: 740 };
  computed: Record<string, string> = {};
  addEventListener(type: string, fn: (e: Event) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: Event) => void) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type: string, target: unknown = this) {
    for (const fn of this.listeners.get(type) ?? []) fn({ type, target } as unknown as Event);
  }
  listenerCount() {
    return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
  }
  getBoundingClientRect() {
    return this.rect;
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string) {
    this.attrs.delete(name);
  }
}

let observers: FakeResizeObserver[] = [];
class FakeResizeObserver {
  observed: unknown[] = [];
  disconnected = false;
  constructor(public cb: () => void) {
    observers.push(this);
  }
  observe(el: unknown) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
}

interface Setup {
  overlay: FakeElement;
  content: FakeElement;
  strips: Record<StripSide, FakeElement>;
  win: BlurFrameWindow & { resizeListeners: Set<() => void> };
  stop: () => void;
}

function setup({ filter = 'blur(8px)', animation = 'popupSpring', width = 1440, height = 800, inlineFilter = '' } = {}): Setup {
  const overlay = new FakeElement();
  overlay.computed = { backdropFilter: filter };
  if (inlineFilter) overlay.style.setProperty('backdrop-filter', inlineFilter);
  const content = new FakeElement();
  content.computed = { animationName: animation };
  const strips = Object.fromEntries(STRIP_SIDES.map((s) => [s, new FakeElement()])) as Record<StripSide, FakeElement>;
  const resizeListeners = new Set<() => void>();
  const win = {
    innerWidth: width,
    innerHeight: height,
    getComputedStyle: (el: Element) => {
      const c = (el as unknown as FakeElement).computed;
      return { ...c, getPropertyValue: (p: string) => c[p] ?? '' } as unknown as CSSStyleDeclaration;
    },
    addEventListener: (_: 'resize', fn: () => void) => resizeListeners.add(fn),
    removeEventListener: (_: 'resize', fn: () => void) => resizeListeners.delete(fn),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
    ResizeObserver: FakeResizeObserver as unknown as typeof ResizeObserver,
    resizeListeners,
  };
  const stop = startBlurFrame(
    {
      overlay: overlay as unknown as HTMLElement,
      content: content as unknown as HTMLElement,
      strips: strips as unknown as Record<StripSide, HTMLElement>,
    },
    win,
  );
  return { overlay, content, strips, win, stop };
}

const px = (v: string) => Number(v.replace('px', ''));

/** Caixas visíveis das faixas, para conferir a sobreposição com o painel. */
function visibleStrips(strips: Record<StripSide, FakeElement>) {
  return STRIP_SIDES.filter((s) => strips[s].style.display === 'block').map((s) => {
    const st = strips[s].style;
    return { side: s, left: px(st.left), top: px(st.top), right: px(st.left) + px(st.width), bottom: px(st.top) + px(st.height) };
  });
}

function intersects(a: BoxRect, b: BoxRect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

beforeEach(() => {
  vi.useFakeTimers();
  observers = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('stripRects', () => {
  it('cobre a tela menos a caixa do painel, arredondando o painel para fora', () => {
    const r = stripRects({ left: 490.4, top: 59.6, right: 949.5, bottom: 740.2 }, 1440, 800);
    expect(r.top).toEqual({ left: 0, top: 0, width: 1440, height: 59 });
    expect(r.bottom).toEqual({ left: 0, top: 741, width: 1440, height: 59 });
    expect(r.left).toEqual({ left: 0, top: 59, width: 490, height: 682 });
    expect(r.right).toEqual({ left: 950, top: 59, width: 490, height: 682 });
  });

  it('nunca cruza a caixa do painel, com coordenadas fracionárias', () => {
    for (const card of [
      { left: 0.3, top: 0.7, right: 10.2, bottom: 20.9 },
      { left: 100.5, top: 33.33, right: 560.5, bottom: 767.77 },
      { left: 0, top: 120.25, right: 390, bottom: 844 },
    ]) {
      const rects = stripRects(card, 1440, 844);
      for (const s of STRIP_SIDES) {
        const { left, top, width, height } = rects[s];
        if (width <= 0 || height <= 0) continue;
        expect(intersects({ left, top, right: left + width, bottom: top + height }, card)).toBe(false);
      }
    }
  });

  it('no bottom sheet do celular sobra só a faixa de cima', () => {
    const r = stripRects({ left: 0, top: 120, right: 390, bottom: 844 }, 390, 844);
    const sizes = STRIP_SIDES.filter((s) => r[s].width > 0 && r[s].height > 0);
    expect(sizes).toEqual(['top']);
  });
});

describe('startBlurFrame', () => {
  it('abre sem desfoque enquanto o painel anima e no animationend liga as quatro faixas', () => {
    const { overlay, content, strips } = setup();
    expect(visibleStrips(strips)).toEqual([]);
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('none');
    expect(overlay.style.getPropertyValue('-webkit-backdrop-filter')).toBe('none');
    expect(overlay.attrs.get('data-blur-frame')).toBe('pending');

    content.dispatch('animationend');

    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('none');
    expect(overlay.style.getPropertyValue('-webkit-backdrop-filter')).toBe('none');
    expect(overlay.attrs.get('data-blur-frame')).toBe('strips');
    const visible = visibleStrips(strips);
    expect(visible.map((v) => v.side)).toEqual(['top', 'bottom', 'left', 'right']);
    for (const s of STRIP_SIDES) {
      expect(strips[s].style.getPropertyValue('backdrop-filter')).toBe('blur(8px)');
      expect(strips[s].style.getPropertyValue('-webkit-backdrop-filter')).toBe('blur(8px)');
    }
    for (const v of visible) expect(intersects(v, content.rect)).toBe(false);
  });

  it('acompanha o painel arrastado: a cada sheetmove as faixas vão para a caixa nova', () => {
    const { content, strips } = setup();
    content.dispatch('animationend');
    content.rect = { ...content.rect, top: content.rect.top + 120, bottom: content.rect.bottom + 120 };
    content.dispatch(SHEET_MOVE_EVENT);
    const visible = visibleStrips(strips);
    expect(visible.find((v) => v.side === 'top')?.bottom).toBe(content.rect.top);
    for (const v of visible) expect(intersects(v, content.rect)).toBe(false);
  });

  it('ignora o animationend que borbulha dos itens do painel', () => {
    const { overlay, content, strips } = setup();
    content.dispatch('animationend', { child: true });
    expect(visibleStrips(strips)).toEqual([]);
    expect(overlay.attrs.get('data-blur-frame')).toBe('pending');
  });

  it('troca na hora quando o painel não anima (prefers-reduced-motion)', () => {
    const { overlay, strips } = setup({ animation: 'none' });
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('none');
    expect(visibleStrips(strips)).toHaveLength(4);
  });

  it('troca pelo fallback quando o animationend não chega', () => {
    const { overlay, strips } = setup();
    vi.advanceTimersByTime(BLUR_FRAME_FALLBACK_MS - 1);
    expect(visibleStrips(strips)).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('none');
    expect(visibleStrips(strips)).toHaveLength(4);
  });

  it('acompanha o resize da janela e a mudança de tamanho do painel', () => {
    const { content, strips, win } = setup();
    content.dispatch('animationend');

    content.rect = { left: 300, top: 100, right: 760, bottom: 600 };
    win.innerWidth = 1024;
    for (const fn of win.resizeListeners) fn();
    expect(px(strips.right.style.left)).toBe(760);
    expect(px(strips.right.style.width)).toBe(264);
    for (const v of visibleStrips(strips)) expect(intersects(v, content.rect)).toBe(false);

    content.rect = { left: 300, top: 50, right: 760, bottom: 700 };
    expect(observers[0]!.observed).toEqual([content]);
    observers[0]!.cb();
    expect(px(strips.top.style.height)).toBe(50);
    expect(px(strips.bottom.style.top)).toBe(700);
    for (const v of visibleStrips(strips)) expect(intersects(v, content.rect)).toBe(false);
  });

  it('no bottom sheet mostra só a faixa de cima', () => {
    const { content, strips } = setup({ width: 390, height: 844 });
    content.rect = { left: 0, top: 120, right: 390, bottom: 844 };
    content.dispatch('animationend');
    expect(visibleStrips(strips).map((v) => v.side)).toEqual(['top']);
  });

  it('não faz nada quando o fundo não tem backdrop-filter', () => {
    const { overlay, content, strips, win } = setup({ filter: 'none' });
    content.dispatch('animationend');
    vi.advanceTimersByTime(BLUR_FRAME_FALLBACK_MS);
    expect(visibleStrips(strips)).toEqual([]);
    expect(overlay.style.props.size).toBe(0);
    expect(content.listenerCount()).toBe(0);
    expect(win.resizeListeners.size).toBe(0);
    expect(observers).toHaveLength(0);
  });

  it('limpa listeners, observer e timer no unmount e devolve o filtro inline do fundo', () => {
    const { overlay, content, strips, win, stop } = setup({ inlineFilter: 'blur(8px)' });
    content.dispatch('animationend');
    expect(content.listenerCount()).toBe(3);
    expect(win.resizeListeners.size).toBe(1);

    stop();

    expect(content.listenerCount()).toBe(0);
    expect(win.resizeListeners.size).toBe(0);
    expect(observers[0]!.disconnected).toBe(true);
    expect(overlay.attrs.has('data-blur-frame')).toBe(false);
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('blur(8px)');
    expect(overlay.style.getPropertyValue('-webkit-backdrop-filter')).toBe('');
    expect(visibleStrips(strips)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('devolve o filtro inline do fundo quando fecha antes do fim da animação', () => {
    const { overlay, strips, stop } = setup({ inlineFilter: 'blur(8px)' });
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('none');

    stop();

    expect(overlay.attrs.has('data-blur-frame')).toBe(false);
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('blur(8px)');
    expect(overlay.style.getPropertyValue('-webkit-backdrop-filter')).toBe('');
    expect(visibleStrips(strips)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancela o fallback pendente no unmount antes da troca', () => {
    const { overlay, strips, stop } = setup();
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(BLUR_FRAME_FALLBACK_MS);
    expect(visibleStrips(strips)).toEqual([]);
    expect(overlay.style.getPropertyValue('backdrop-filter')).toBe('');
  });
});
