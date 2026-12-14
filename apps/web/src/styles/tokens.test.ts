import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTRAST_PAIRS,
  GLASS_TOKEN_NAMES,
  glassTokens,
  LIGHT_ONLY_CONTRAST_PAIRS,
  NOTE_COLORS,
  paperColors,
  paperText,
  TOKEN_NAMES,
  tokens,
  type ThemeName,
} from './tokens';

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: readonly number[]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
}

function contrast(a: readonly number[], b: readonly number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const themes: ThemeName[] = ['light', 'dark'];
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

describe('tokens de cor e contraste WCAG AA (refactor-ui-mobile-theme)', () => {
  it('contrato de cálculo: primary claro #0131CD sobre branco ≈ 9.04:1', () => {
    expect(contrast(rgb('#0131CD'), rgb('#FFFFFF'))).toBeCloseTo(9.04, 1);
  });

  it('paleta clara ancora em #0131CD e #B9FC01 com superfícies limpas, sem roxo legado', () => {
    expect(tokens.light.primary).toBe('#0131CD');
    expect(tokens.light.accent).toBe('#B9FC01');
    expect(tokens.light['brand-rose']).toBe('#B9FC01');
    expect(tokens.light.danger).toBe('#BE123C');
    for (const value of Object.values(tokens.light)) {
      expect(value.toUpperCase()).not.toMatch(/#7C3AED|#8B5CF6|#6D28D9|#A78BFA|#EDE9FE/);
    }
  });

  it('paleta escura usa escada de luminosidade Klein Midnight Navy, sem #000000 nem roxo legado', () => {
    expect(luminance(rgb(tokens.dark.bg))).toBeLessThan(luminance(rgb(tokens.dark.surface)));
    expect(luminance(rgb(tokens.dark.surface))).toBeLessThan(luminance(rgb(tokens.dark['surface-2'])));
    expect(tokens.dark.bg.toUpperCase()).not.toBe('#000000');
    expect(tokens.dark.text.toUpperCase()).not.toBe('#FFFFFF');
    for (const value of Object.values(tokens.dark)) {
      expect(value.toUpperCase()).not.toMatch(/#7C3AED|#8B5CF6|#6D28D9|#A78BFA|#C4B5FD/);
    }
  });

  for (const theme of themes) {
    for (const [fg, bg] of CONTRAST_PAIRS) {
      it(`${theme}: ${fg} sobre ${bg} ≥ 4.5:1`, () => {
        expect(contrast(rgb(tokens[theme][fg]), rgb(tokens[theme][bg]))).toBeGreaterThanOrEqual(4.5);
      });
    }

    if (theme === 'light') {
      for (const [fg, bg] of LIGHT_ONLY_CONTRAST_PAIRS) {
        it(`light: ${fg} sobre ${bg} ≥ 4.5:1`, () => {
          expect(contrast(rgb(tokens.light[fg]), rgb(tokens.light[bg]))).toBeGreaterThanOrEqual(4.5);
        });
      }
    }
  }

  it('cores de papel dos post-its mantêm enum NOTE_COLORS e texto legível nos dois temas', () => {
    expect(NOTE_COLORS).toEqual(['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego']);
    expect(Object.keys(paperColors.light)).toEqual([...NOTE_COLORS]);
    expect(Object.keys(paperColors.dark)).toEqual([...NOTE_COLORS]);
    expect(paperText).toEqual({ light: '#06123B', dark: '#F4F7FF' });
  });

  for (const theme of themes) {
    for (const color of NOTE_COLORS) {
      it(`${theme}: texto do post-it sobre o papel ${color} ≥ 4.5:1`, () => {
        expect(contrast(rgb(paperText[theme]), rgb(paperColors[theme][color]))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('tokens.css é espelho idêntico de tokens.ts (15 TOKEN_NAMES + 14 GLASS_TOKEN_NAMES)', () => {
    const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
    const block = (selector: string) => {
      const start = css.indexOf(`${selector} {`);
      if (start < 0) throw new Error(`bloco ${selector} não encontrado`);
      const body = css.slice(start, css.indexOf('}', start));
      return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1]!, x[2]!.trim()]));
    };
    for (const [selector, theme] of [
      [':root', 'light'],
      ['.dark', 'dark'],
    ] as const) {
      const vars = block(selector);
      expect(Object.keys(vars).sort()).toEqual([...TOKEN_NAMES, ...GLASS_TOKEN_NAMES].sort());
      for (const name of TOKEN_NAMES) expect(vars[name]?.toUpperCase()).toBe(tokens[theme][name].toUpperCase());
      for (const name of GLASS_TOKEN_NAMES) expect(vars[name]).toBe(glassTokens[theme][name]);
    }
  });

  it('nenhuma cor roxa legada permanece nas folhas de estilo globais do app', () => {
    const legacy = /#7C3AED|#8B5CF6|#6D28D9|#5B21B6|#A78BFA|#EDE9FE|#F1ECFE|rgba\(\s*124,\s*58,\s*237/i;
    for (const file of ['tokens.css', 'globals.css', 'design-glass.css', 'design-screens.css', 'screen-fallback.css']) {
      const css = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(css, `${file} ainda contém cor roxa legada`).not.toMatch(legacy);
    }
  });
});

describe('licença do React Bits (design.md §4)', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  // Montado em partes para este arquivo não casar com a própria busca.
  const displacement = ['fe', 'Displacement', 'Map'].join('');
  const NOTICE =
    'Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md';
  const hasNotice = (text: string) => text.replace(/^﻿/, '').split(/\r?\n/)[0]!.includes(NOTICE);

  it(`todo arquivo de apps/web/src com ${displacement} começa com o aviso de licença`, () => {
    const files = walk(join(repoRoot, 'apps/web/src')).filter((f) => readFileSync(f, 'utf8').includes(displacement));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => !hasNotice(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('o detector recusa arquivo sem o aviso na primeira linha', () => {
    expect(hasNotice(`// outro comentário\n// ${NOTICE}\n<${displacement} />`)).toBe(false);
    expect(hasNotice(`// ${NOTICE}\n<${displacement} />`)).toBe(true);
  });

  it('LICENSE-react-bits.md existe em apps/web/src/components/app e é igual ao de docs/designs', () => {
    const read = (p: string) => readFileSync(join(repoRoot, p), 'utf8').replace(/\r\n/g, '\n');
    const app = read('apps/web/src/components/app/LICENSE-react-bits.md');
    expect(app).toBe(read('docs/designs/LICENSE-react-bits.md'));
    expect(app).toContain('Commons Clause');
  });
});

describe('guardas estruturais de apps/web/src', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });

  it('nenhum input de data nativo em apps/web/src', () => {
    // Montado em partes para este arquivo não casar com a própria busca.
    const needle = ['type="', 'date"'].join('');
    const hits = walk(join(repoRoot, 'apps/web/src')).filter((f) => readFileSync(f, 'utf8').includes(needle));
    expect(hits).toEqual([]);
  });

  it('nenhuma transição genérica "all" em apps/web/src', () => {
    // Montado em partes para este arquivo não casar com a própria busca.
    const tw = ['transition', '-all'].join('');
    const cssRe = new RegExp(['transition:\\s*', 'all\\b'].join(''), 'i');
    const hits = walk(join(repoRoot, 'apps/web/src')).filter((f) => {
      const text = readFileSync(f, 'utf8');
      return text.includes(tw) || cssRe.test(text);
    });
    expect(hits).toEqual([]);
  });

  it('CloudBackdrop, Fios e Aurora usam as novas paletas (sem roxo legado) e liberam contexto WebGL', () => {
    const appShader = readFileSync(join(repoRoot, 'apps/web/src/components/app/CloudBackdrop.tsx'), 'utf8');
    const landingFios = readFileSync(join(repoRoot, 'apps/web/src/routes/landing/components/Fios.tsx'), 'utf8');
    const landingAurora = readFileSync(join(repoRoot, 'apps/web/src/routes/landing/components/reactbits/Aurora.jsx'), 'utf8');
    for (const src of [appShader, landingFios, landingAurora]) {
      expect(src).not.toContain('vec3(0.25,0.16,0.48)');
      expect(src).not.toContain('vec3(0.26, 0.17, 0.48)');
      expect(src).not.toContain('vec3(0.49, 0.31, 0.88)');
      expect(src).not.toContain('rgba(124, 58, 237');
      expect(src).toContain('WEBGL_lose_context');
    }
  });
});

describe('aviso de licença em design-glass.css e design-screens.css (design.md §4, auditoria da F5)', () => {
  const NOTICE =
    'Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md';
  // Os dois arquivos têm regras .meta-glass-* e svg-glass-ok derivadas do GlassSurface.
  it.each(['design-glass.css', 'design-screens.css'])('a primeira linha de %s traz o aviso do React Bits', (file) => {
    const css = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
    expect(css).toContain('.meta-glass-control');
    expect(css.replace(/^﻿/, '').split(/\r?\n/)[0]).toContain(NOTICE);
  });
});
