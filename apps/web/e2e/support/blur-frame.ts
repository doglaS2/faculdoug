// Moldura de desfoque dos pop-ups com painel rolável (blur-frame.ts): estado lido no navegador.
import { ab, evalJs, wait } from './ab';

export interface BlurFrameState {
  /** `backdrop-filter` computado do fundo (`.popup-backdrop`). */
  overlayFilter: string;
  overlayMode: string | null;
  /** Faixas visíveis, na ordem do DOM. */
  strips: { side: string; filter: string; left: number; top: number; right: number; bottom: number }[];
  panel: { left: number; top: number; right: number; bottom: number };
  /** Faixas cuja caixa cruza a do painel (deve ficar vazio). */
  crossing: string[];
  stripCount: number;
}

export async function blurFrameState(panelSel: string): Promise<BlurFrameState> {
  return evalJs<BlurFrameState>(`(() => {
    const panel = document.querySelector(${JSON.stringify(panelSel)});
    const overlay = panel.parentElement;
    const box = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const p = box(panel.getBoundingClientRect());
    const cs = getComputedStyle(overlay);
    const strips = [...document.querySelectorAll('[data-blur-strip]')]
      .filter((s) => getComputedStyle(s).display !== 'none')
      .map((s) => ({ side: s.getAttribute('data-blur-strip'), filter: getComputedStyle(s).backdropFilter, ...box(s.getBoundingClientRect()) }));
    const crossing = strips
      .filter((s) => s.left < p.right && p.left < s.right && s.top < p.bottom && p.top < s.bottom)
      .map((s) => s.side);
    return {
      overlayFilter: cs.backdropFilter,
      overlayMode: overlay.getAttribute('data-blur-frame'),
      strips,
      panel: p,
      crossing,
      stripCount: document.querySelectorAll('[data-blur-strip]').length,
    };
  })()`);
}

/** Espera a troca do fundo pelas faixas (fim da animação de abertura ou o fallback de 1 s). */
export async function waitBlurFrame(panelSel: string): Promise<BlurFrameState> {
  for (let i = 0; i < 30; i++) {
    const state = await blurFrameState(panelSel);
    if (state.overlayMode === 'strips') return state;
    await wait(100);
  }
  return blurFrameState(panelSel);
}

/** Clique de mouse num ponto da tela (fora do painel, sobre uma faixa). */
export async function clickAt(x: number, y: number): Promise<void> {
  await ab(['mouse', 'move', String(Math.round(x)), String(Math.round(y))]);
  await ab(['mouse', 'down']);
  await ab(['mouse', 'up']);
}
