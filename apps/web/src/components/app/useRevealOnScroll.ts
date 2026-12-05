import { useEffect, type RefObject } from 'react';

/**
 * Revelações de entrada dos `.html` (`.reveal-item` ganha `.is-visible` quando entra na tela, por
 * IntersectionObserver com limiar 0.08; design.md §8.3 e §13.4 item 11). Com movimento reduzido, o CSS do
 * `.html` já mostra o conteúdo direto. `deps` refaz a observação quando novos itens aparecem.
 */
export function useRevealOnScroll(root: RefObject<HTMLElement | null>, deps: unknown[]) {
  useEffect(() => {
    const els = root.current
      ? Array.from(root.current.querySelectorAll<HTMLElement>('.reveal-item:not(.is-visible)'))
      : [];
    if (!('IntersectionObserver' in window)) {
      for (const el of els) el.classList.add('is-visible');
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.boundingClientRect.height > 0) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0 },
    );
    for (const el of els) io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
