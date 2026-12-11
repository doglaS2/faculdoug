// Troca de tema com onda circular via View Transitions, sem trava de transição em cliques rápidos.
// Sem suporte no navegador ou com movimento reduzido, aplica sem animação.
import type { MouseEvent } from 'react';

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
};

let activeTransitionId = 0;

export function triggerWaveThemeChange(
  event: MouseEvent<HTMLButtonElement>,
  apply: () => void,
  reducedMotion: boolean | null,
  duration = 420,
) {
  const doc = document as ViewTransitionDocument;
  if (reducedMotion || typeof doc.startViewTransition !== 'function') {
    apply();
    return;
  }

  const rect = event.currentTarget.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  const id = ++activeTransitionId;
  document.documentElement.classList.add('theme-switching');
  const transition = doc.startViewTransition(apply);

  transition.ready
    .then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
        { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => {});

  void transition.finished
    .catch(() => {})
    .finally(() => {
      if (id === activeTransitionId) {
        document.documentElement.classList.remove('theme-switching');
      }
    });
}
