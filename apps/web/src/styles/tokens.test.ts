import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS, glassPanel, meshColors, NOTE_COLORS, paperColors, paperText, TOKEN_NAMES, tokens, type ThemeName } from './tokens';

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

describe('tokens de §8.3', () => {
  it('contrato de cálculo: accent claro #C2306F sobre branco ≈ 5.3:1', () => {
    expect(contrast(rgb('#C2306F'), rgb('#FFFFFF'))).toBeCloseTo(5.3, 1);
  });

  for (const theme of themes) {
    for (const [fg, bg] of CONTRAST_PAIRS) {
      it(`${theme}: ${fg} sobre ${bg} ≥ 4.5:1`, () => {
        expect(contrast(rgb(tokens[theme][fg]), rgb(tokens[theme][bg]))).toBeGreaterThanOrEqual(4.5);
      });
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
