// Troca de tema com a onda circular dos designs (docs/designs/<tela>/<tela>.html: `waveSwitch`), via View
// Transitions, com a duração de cada .html (420, 460 ou 540 ms). Sem suporte no navegador ou com movimento reduzido,
// aplica sem animação (design.md §13.4 item 3).
import type { MouseEvent } from 'react';

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
};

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

  void transition.finished.finally(() => {
    document.documentElement.classList.remove('theme-switching');
  });
}
