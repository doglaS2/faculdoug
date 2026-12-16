// Moldura de desfoque dos pop-ups com painel rolável (emenda técnica ao design do Calendário e de Horas).
//
// O design do Calendário e de Horas põe
// `backdrop-filter: blur(8px)` no `.popup-backdrop` de tela cheia, e o painel rola dentro dele. O Chromium
// refaz esse desfoque a cada quadro em que a área que rola cruza a caixa do elemento com o filtro: o painel do
// dia rolava a 20 fps. Com o mesmo desfoque em quatro faixas fixas em volta do painel, nenhuma sobre ele, a
// rolagem vai a 60 fps e o visual não muda.
//
// O override é este arquivo (e o `HtmlDialog` que o liga): o `design-screens.css` gerado continua com a regra
// do design, mas o fundo perde o filtro já na montagem e as faixas recebem o mesmo valor computado dele no fim
// da animação de abertura do painel.
//
// Durante a subida o fundo fica só escurecido, sem desfoque. Qualquer quadro que muda pixels sob a caixa de um
// `backdrop-filter` faz o Chromium refazer o desfoque daquela caixa inteira, e a sombra e o conteúdo do painel
// que sobe cobrem a tela e as faixas: com o desfoque ligado, a subida de 0,24 s saía em 3 a 5 quadros.

/** Evento que a bandeja arrastada (sheet-drag.ts) dispara a cada quadro em que o painel se move. */
export const SHEET_MOVE_EVENT = 'sheetmove';

export type StripSide = 'top' | 'bottom' | 'left' | 'right';
export const STRIP_SIDES: readonly StripSide[] = ['top', 'bottom', 'left', 'right'];

export interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StripRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Faixas que cobrem a tela menos a caixa do painel. As bordas do painel são arredondadas para fora, então
 * nenhuma faixa cruza a caixa, nem com coordenadas fracionárias.
 */
export function stripRects(card: BoxRect, viewportWidth: number, viewportHeight: number): Record<StripSide, StripRect> {
  const left = Math.min(viewportWidth, Math.max(0, Math.floor(card.left)));
  const top = Math.min(viewportHeight, Math.max(0, Math.floor(card.top)));
  const right = Math.max(left, Math.min(viewportWidth, Math.ceil(card.right)));
  const bottom = Math.max(top, Math.min(viewportHeight, Math.ceil(card.bottom)));
  return {
    top: { left: 0, top: 0, width: viewportWidth, height: top },
    bottom: { left: 0, top: bottom, width: viewportWidth, height: viewportHeight - bottom },
    left: { left: 0, top, width: left, height: bottom - top },
    right: { left: right, top, width: viewportWidth - right, height: bottom - top },
  };
}

/** O que o controlador usa da janela (a real no app, uma falsa nos testes). */
export interface BlurFrameWindow {
  innerWidth: number;
  innerHeight: number;
  getComputedStyle(el: Element): CSSStyleDeclaration;
  addEventListener(type: 'resize', listener: () => void): void;
  removeEventListener(type: 'resize', listener: () => void): void;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
  ResizeObserver?: typeof ResizeObserver;
}

export interface BlurFrameElements {
  overlay: HTMLElement;
  content: HTMLElement;
  strips: Record<StripSide, HTMLElement>;
}

/** Fallback das faixas, caso o `animationend` do painel não chegue (animação de 0,24 s no design). */
export const BLUR_FRAME_FALLBACK_MS = 1000;

/**
 * Liga a moldura: lê o `backdrop-filter` computado do fundo e tira o filtro dele na hora; no fim da animação de
 * abertura do painel (ou no fallback) copia o filtro para as faixas e as posiciona, na mesma tarefa, para
 * nenhuma faixa ficar sobre o painel. Devolve a limpeza (listeners, observer, timer, filtro inline do fundo).
 */
export function startBlurFrame({ overlay, content, strips }: BlurFrameElements, win: BlurFrameWindow): () => void {
  const computed = win.getComputedStyle(overlay);
  const filter = computed.backdropFilter || computed.getPropertyValue('-webkit-backdrop-filter');
  if (!filter || filter === 'none') return () => {};

  let active = false;
  let timer: number | null = null;
  // O filtro do fundo pode vir inline (`backdropStyle`); a limpeza devolve o que havia.
  const previous = ['backdrop-filter', '-webkit-backdrop-filter'].map(
    (prop) => [prop, overlay.style.getPropertyValue(prop)] as const,
  );
  overlay.style.setProperty('backdrop-filter', 'none');
  overlay.style.setProperty('-webkit-backdrop-filter', 'none');
  overlay.setAttribute('data-blur-frame', 'pending');

  const layout = () => {
    if (!active) return;
    const rects = stripRects(content.getBoundingClientRect(), win.innerWidth, win.innerHeight);
    for (const side of STRIP_SIDES) {
      const r = rects[side];
      const style = strips[side].style;
      style.left = `${r.left}px`;
      style.top = `${r.top}px`;
      style.width = `${r.width}px`;
      style.height = `${r.height}px`;
      style.display = r.width > 0 && r.height > 0 ? 'block' : 'none';
    }
  };

  const activate = () => {
    if (active) return;
    active = true;
    if (timer !== null) {
      win.clearTimeout(timer);
      timer = null;
    }
    for (const side of STRIP_SIDES) {
      strips[side].style.setProperty('backdrop-filter', filter);
      strips[side].style.setProperty('-webkit-backdrop-filter', filter);
    }
    layout();
    overlay.setAttribute('data-blur-frame', 'strips');
  };

  // Os itens do painel também animam e o evento borbulha: só o do próprio painel conta.
  const onAnimationDone = (event: Event) => {
    if (event.target === content) activate();
  };

  content.addEventListener('animationend', onAnimationDone);
  content.addEventListener('animationcancel', onAnimationDone);
  // A bandeja arrastada (sheet-drag.ts) avisa a cada quadro em que se move: as faixas acompanham o painel.
  content.addEventListener(SHEET_MOVE_EVENT, layout);
  win.addEventListener('resize', layout);
  const observer = win.ResizeObserver ? new win.ResizeObserver(layout) : null;
  observer?.observe(content);

  const animation = win.getComputedStyle(content).animationName;
  if (!animation || animation === 'none') activate();
  else timer = win.setTimeout(activate, BLUR_FRAME_FALLBACK_MS);

  return () => {
    content.removeEventListener('animationend', onAnimationDone);
    content.removeEventListener('animationcancel', onAnimationDone);
    content.removeEventListener(SHEET_MOVE_EVENT, layout);
    win.removeEventListener('resize', layout);
    observer?.disconnect();
    if (timer !== null) win.clearTimeout(timer);
    for (const [prop, value] of previous) {
      if (value) overlay.style.setProperty(prop, value);
      else overlay.style.removeProperty(prop);
    }
    overlay.removeAttribute('data-blur-frame');
    for (const side of STRIP_SIDES) strips[side].style.display = 'none';
  };
}
