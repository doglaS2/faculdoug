import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CloudBackdrop } from './CloudBackdrop';

// O vitest da raiz não resolve o alias `@/` do Vite; o tema não interessa aqui.
vi.mock('@/lib/theme', () => ({ useTheme: () => ({ resolved: 'dark' }) }));

describe('CloudBackdrop', () => {
  // O canvas fixo é redesenhado a cada quadro sob áreas roláveis e controles com backdrop-filter. Sem camada
  // composta própria, o Chromium deixava faixas do canvas sem pintar e o `--bg` da página aparecia por elas.
  it('põe #cloud-shader-canvas na própria camada composta com will-change: transform', () => {
    const html = renderToStaticMarkup(<CloudBackdrop />);
    const canvas = /<canvas[^>]*id="cloud-shader-canvas"[^>]*>/.exec(html)?.[0] ?? '';
    const classes = /class="([^"]*)"/.exec(canvas)?.[1]?.split(/\s+/) ?? [];
    expect(classes).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'will-change-transform']));
  });
});
