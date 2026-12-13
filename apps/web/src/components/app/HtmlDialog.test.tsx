import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { HtmlDialog } from './HtmlDialog';

// O vitest da raiz não resolve o alias `@/` do Vite.
vi.mock('@/lib/utils', () => ({ cn: (...parts: unknown[]) => parts.filter(Boolean).join(' ') }));

type AnyElement = ReactElement<{ children?: ReactNode; style?: unknown; [key: string]: unknown }>;

/** Elementos da árvore devolvida por `HtmlDialog` (sem renderizar: o Portal do Radix não roda no servidor). */
function elements(node: ReactNode): AnyElement[] {
  const out: AnyElement[] = [];
  const visit = (n: ReactNode) => {
    if (Array.isArray(n)) return n.forEach(visit);
    if (!isValidElement(n)) return;
    const el = n as AnyElement;
    out.push(el);
    visit(el.props.children);
  };
  visit(node);
  return out;
}

const typeName = (el: AnyElement) => {
  const t = el.type as { displayName?: string; name?: string } | string;
  return typeof t === 'string' ? t : (t.displayName ?? t.name ?? '');
};

/** Chama `HtmlDialog` dentro de um render no servidor (os hooks precisam dele) e devolve a árvore. */
function renderTree(props: Parameters<typeof HtmlDialog>[0]): ReactNode {
  let out: ReactNode = null;
  function Capture() {
    out = HtmlDialog(props);
    return null;
  }
  renderToStaticMarkup(<Capture />);
  return out;
}

const base = {
  open: true,
  onOpenChange: () => {},
  backdropClassName: 'popup-backdrop fixed inset-0',
  backdropStyle: { background: 'rgba(8, 8, 16, 0.42)' },
  panelClassName: 'popup-card',
  children: <p>conteúdo</p>,
};

/** A árvore sem funções nem refs, para comparar duas renderizações. */
function shape(node: ReactNode): unknown {
  return elements(node).map((el) => ({
    type: typeName(el),
    props: Object.fromEntries(
      Object.entries(el.props).filter(([k, v]) => k !== 'children' && typeof v !== 'function' && k !== 'ref'),
    ),
  }));
}

describe('HtmlDialog', () => {
  it('com blurFrame desligado (padrão) não põe faixas e mantém o fundo como antes', () => {
    const tree = renderTree(base);
    expect(elements(tree).some((el) => typeName(el) === 'BlurFrameStrips')).toBe(false);
    expect(shape(renderTree({ ...base, blurFrame: false }))).toEqual(shape(tree));
    const overlay = elements(tree).find((el) => el.props.className === 'popup-backdrop fixed inset-0 items-end p-0 sm:items-center sm:p-4');
    expect(overlay?.props.style).toEqual(base.backdropStyle);
  });

  it('com blurFrame põe as faixas dentro do fundo, antes do painel', () => {
    const tree = renderTree({ ...base, blurFrame: true });
    const all = elements(tree);
    const stripsAt = all.findIndex((el) => typeName(el) === 'BlurFrameStrips');
    const panelAt = all.findIndex((el) => typeof el.props.className === 'string' && el.props.className.startsWith('popup-card'));
    expect(stripsAt).toBeGreaterThan(-1);
    expect(stripsAt).toBeLessThan(panelAt);

    // Antes do efeito (no servidor), as quatro faixas existem ocultas e não pegam clique.
    const html = renderToStaticMarkup(all[stripsAt]);
    const strips = html.match(/<div[^>]*data-blur-strip="[a-z]+"[^>]*>/g) ?? [];
    expect(strips.map((s) => /data-blur-strip="([a-z]+)"/.exec(s)?.[1])).toEqual(['top', 'bottom', 'left', 'right']);
    for (const s of strips) {
      expect(s).toContain('aria-hidden="true"');
      expect(s).toContain('position:fixed');
      expect(s).toContain('display:none');
      expect(s).toContain('pointer-events:none');
    }
  });
});
