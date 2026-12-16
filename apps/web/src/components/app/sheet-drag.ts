// Arrastar para fechar as bandejas do celular (a folha "Mais" e todo `HtmlDialog` em modo bandeja).
//
// O arrasto começa só na alça e nos elementos marcados com `data-sheet-drag` (o cabeçalho), que têm
// `touch-action: none` em globals.css; o conteúdo que rola não é zona de arrasto, então os dois gestos não
// brigam. O painel segue o dedo pela propriedade `translate`, que se compõe com o `transform` das animações
// de abrir e fechar sem ser sobrescrita por elas. Solto além de 30 % da altura, ou com velocidade para baixo,
// o painel sai pela borda e a bandeja fecha; senão volta com uma mola leve. Com movimento reduzido, volta e
// sai sem transição.

import { useEffect, useRef, type RefObject } from 'react';
import { SHEET_MOVE_EVENT } from './blur-frame';

/** Fração da altura do painel a partir da qual soltar fecha. */
export const DISMISS_FRACTION = 0.3;
/** Velocidade para baixo (px/ms) que fecha mesmo com pouco deslocamento. */
export const DISMISS_VELOCITY = 0.5;
/** Deslocamento mínimo (px) para a velocidade contar e para o gesto virar arrasto. */
export const DRAG_SLOP = 6;

/** Decide se o gesto, ao soltar, fecha a bandeja. */
export function shouldDismiss(dy: number, height: number, velocity: number): boolean {
  if (dy <= 0) return false;
  if (dy >= height * DISMISS_FRACTION) return true;
  return velocity >= DISMISS_VELOCITY && dy >= DRAG_SLOP * 2;
}

/** Velocidade (px/ms) entre a primeira e a última amostra dos últimos 100 ms. */
export function releaseVelocity(samples: readonly (readonly [time: number, y: number])[]): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const first = samples.find(([t]) => last[0] - t <= 100) ?? last;
  const dt = last[0] - first[0];
  return dt > 0 ? (last[1] - first[1]) / dt : 0;
}


const SNAP_BACK = 'translate 380ms cubic-bezier(0.22, 1.25, 0.36, 1)';
const SLIDE_OUT = 'translate 200ms cubic-bezier(0.4, 0, 1, 1)';

/** O que o gesto usa da janela (a real no app, uma falsa nos testes). */
export interface SheetDragWindow {
  matchMedia(query: string): { matches: boolean };
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
  requestAnimationFrame(cb: () => void): number;
  cancelAnimationFrame(id: number): void;
  performance: { now(): number };
}

/**
 * Liga o arrasto no painel `el` e devolve a limpeza. `onDismiss` pede para fechar a bandeja; quem usa decide
 * (um rascunho pode pedir confirmação). Se, depois do pedido, o painel continuar montado e aberto (o Radix
 * marca `data-state="closed"` quando fecha), ele volta ao lugar: arrastar nunca some com a bandeja sem ela
 * fechar de verdade. `media` limita o gesto a uma largura de tela; `getOverlay` esmaece o fundo junto.
 */
export function attachSheetDrag(
  el: HTMLElement,
  { onDismiss, media, getOverlay }: { onDismiss: () => void; media?: string; getOverlay?: () => HTMLElement | null },
  win: SheetDragWindow,
): () => void {
  const reducedQuery = win.matchMedia('(prefers-reduced-motion: reduce)');
  let start: { id: number; x: number; y: number } | null = null;
  let dragging = false;
  let dy = 0;
  let samples: [number, number][] = [];
  let raf = 0;
  let timers: number[] = [];

  const emitMove = () => el.dispatchEvent(new Event(SHEET_MOVE_EVENT));
  // Durante a transição de volta ou de saída, a moldura de desfoque acompanha o painel quadro a quadro.
  const followFor = (ms: number) => {
    const until = win.performance.now() + ms;
    win.cancelAnimationFrame(raf);
    const tick = () => {
      emitMove();
      if (win.performance.now() < until) raf = win.requestAnimationFrame(tick);
    };
    raf = win.requestAnimationFrame(tick);
  };
  const setOffset = (px: number, transition: string) => {
    el.style.transition = transition;
    el.style.translate = px > 0 ? `0 ${px}px` : '';
    const o = getOverlay?.() ?? null;
    if (o) {
      o.style.transition = transition ? transition.replace('translate', 'opacity') : '';
      const fade = Math.min(1, px / Math.max(1, el.offsetHeight));
      o.style.opacity = px > 0 ? String(1 - fade * 0.7) : '';
    }
  };
  const snapBack = () => {
    const reduced = reducedQuery.matches;
    setOffset(0, reduced ? '' : SNAP_BACK);
    delete el.dataset.sheetDismissed;
    if (!reduced) followFor(400);
    else emitMove();
  };
  const stillOpen = () => el.isConnected && el.dataset.state !== 'closed';

  const onDown = (e: PointerEvent) => {
    if (start || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const region = (e.target as Element | null)?.closest('[data-sheet-drag]');
    if (!region || !el.contains(region)) return;
    if (media && !win.matchMedia(media).matches) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    samples = [[e.timeStamp, e.clientY]];
  };
  const onMove = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const ddy = e.clientY - start.y;
    if (!dragging) {
      const ddx = e.clientX - start.x;
      if (Math.abs(ddy) < DRAG_SLOP && Math.abs(ddx) < DRAG_SLOP) return;
      if (ddy <= 0 || Math.abs(ddx) > Math.abs(ddy)) {
        start = null;
        return;
      }
      dragging = true;
      el.setPointerCapture(e.pointerId);
      el.dataset.sheetDragging = '';
    }
    dy = Math.max(0, ddy);
    samples.push([e.timeStamp, e.clientY]);
    if (samples.length > 8) samples = samples.slice(-8);
    setOffset(dy, '');
    emitMove();
  };
  const finish = (e: PointerEvent, cancelled: boolean) => {
    if (!start || e.pointerId !== start.id) return;
    const wasDragging = dragging;
    start = null;
    dragging = false;
    delete el.dataset.sheetDragging;
    if (!wasDragging) return;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    const height = el.offsetHeight;
    if (!cancelled && shouldDismiss(dy, height, releaseVelocity(samples))) {
      const reduced = reducedQuery.matches;
      // Sem a animação de saída: o painel já saiu pela borda, e o Radix desmonta na hora.
      el.dataset.sheetDismissed = '';
      setOffset(height + 32, reduced ? '' : SLIDE_OUT);
      if (!reduced) followFor(220);
      const close = () => {
        onDismiss();
        // Quem usa pode não fechar (rascunho que pede confirmação): o painel volta para o lugar.
        timers.push(win.setTimeout(() => stillOpen() && snapBack(), 80));
      };
      if (reduced) close();
      else timers.push(win.setTimeout(close, 200));
    } else {
      snapBack();
    }
    dy = 0;
  };
  const onUp = (e: PointerEvent) => finish(e, false);
  const onCancel = (e: PointerEvent) => finish(e, true);

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onCancel);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onCancel);
    win.cancelAnimationFrame(raf);
    for (const t of timers) win.clearTimeout(t);
    timers = [];
  };
}

/** `attachSheetDrag` no painel `node` (vem de um ref de callback: o painel do Radix monta depois do portal). */
export function useSheetDrag({
  node,
  overlayRef,
  onDismiss,
  media,
  enabled = true,
}: {
  node: HTMLElement | null;
  overlayRef?: RefObject<HTMLElement | null>;
  onDismiss: () => void;
  media?: string;
  enabled?: boolean;
}): void {
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!node || !enabled) return;
    return attachSheetDrag(
      node,
      { onDismiss: () => dismissRef.current(), media, getOverlay: () => overlayRef?.current ?? null },
      window,
    );
  }, [node, overlayRef, media, enabled]);
}
