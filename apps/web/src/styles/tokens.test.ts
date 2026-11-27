import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS, glassPanel, LIGHT_ONLY_CONTRAST_PAIRS, meshColors, NOTE_COLORS, paperColors, paperText, TOKEN_NAMES, tokens, type ThemeName } from './tokens';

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

/** Mistura alfa em sRGB do painel sobre a cor de fundo. */
function over(fg: readonly number[], alpha: number, bg: readonly number[]): number[] {
  return fg.map((c, i) => c * alpha + bg[i]! * (1 - alpha));
}

const themes: ThemeName[] = ['light', 'dark'];

describe('tokens de §13.4 item 2', () => {
  it('contrato de cálculo: accent claro #C2306F sobre branco ≈ 5.3:1', () => {
    expect(contrast(rgb('#C2306F'), rgb('#FFFFFF'))).toBeCloseTo(5.3, 1);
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

    for (const color of meshColors[theme]) {
      it(`${theme}: texto do painel de vidro sobre o mesh ${color} ≥ 4.5:1`, () => {
        const panel = glassPanel[theme];
        const composed = over(panel.rgb, panel.alpha, rgb(color));
        expect(contrast(rgb(panel.text), composed)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('cores de papel de §11 (claro / escuro), com texto #1B1B1F / #F3EEF8', () => {
    expect(NOTE_COLORS).toEqual(['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego']);
    expect(paperColors).toEqual({
      light: { amarelo: '#FFF1A8', rosa: '#FFC7DD', lilas: '#DCD2FF', verde: '#C9F0D9', azul: '#CDE6FF', pessego: '#FFD9C4' },
      dark: { amarelo: '#5C5121', rosa: '#5E2741', lilas: '#3B2F6B', verde: '#1F4A39', azul: '#1E3D5C', pessego: '#5E3626' },
    });
    expect(paperText).toEqual({ light: '#1B1B1F', dark: '#F3EEF8' });
  });

  for (const theme of themes) {
    for (const color of NOTE_COLORS) {
      it(`${theme}: texto do post-it sobre o papel ${color} ≥ 4.5:1`, () => {
        expect(contrast(rgb(paperText[theme]), rgb(paperColors[theme][color]))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('valores iguais aos de docs/designs/inicio/tokens.css (html.dark vira .dark)', () => {
    const design = readFileSync(new URL('../../../../docs/designs/inicio/tokens.css', import.meta.url), 'utf8');
    const block = (selector: string) => {
      const start = design.indexOf(`${selector} {`);
      if (start < 0) throw new Error(`bloco ${selector} não encontrado`);
      const body = design.slice(start, design.indexOf('}', start));
      return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1]!, x[2]!.trim().toUpperCase()]));
    };
    const upper = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toUpperCase()]));
    expect(upper(tokens.light)).toEqual(block(':root'));
    expect(upper(tokens.dark)).toEqual(block('html.dark'));
  });

  it('tokens.css é espelho idêntico de tokens.ts', () => {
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
      expect(Object.keys(vars).sort()).toEqual([...TOKEN_NAMES].sort());
      for (const name of TOKEN_NAMES) expect(vars[name]?.toUpperCase()).toBe(tokens[theme][name].toUpperCase());
    }
  });
});

describe('vidro próprio (design.md §13.4 item 4)', () => {
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  // Montado em partes para este arquivo não casar com a própria busca.
  const displacement = ['fe', 'Displacement', 'Map'].join('');
  const gs = ['Glass', 'Surface'].join('');
  const glassSurfaceImport = new RegExp(
    `import\\s*\\{[^}]*\\b${gs}\\b[^}]*\\}|import\\s+${gs}\\b|from\\s*['"][^'"]*${gs}[^'"]*['"]`,
  );

  it(`nenhum arquivo de apps/web/src nem de docs/designs contém ${displacement}`, () => {
    const files = [...walk(join(root, 'apps/web/src')), ...walk(join(root, 'docs/designs'))];
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((f) => readFileSync(f, 'utf8').includes(displacement))).toEqual([]);
  });

  it('nenhum arquivo de apps/web/src importa GlassSurface', () => {
    // o detector reconhece o import que os designs fazem
    expect(glassSurfaceImport.test(readFileSync(join(root, 'docs/designs/inicio/InicioScreen.tsx'), 'utf8'))).toBe(true);
    const files = walk(join(root, 'apps/web/src')).filter((f) => /\.(ts|tsx)$/.test(f));
    expect(files.filter((f) => glassSurfaceImport.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
