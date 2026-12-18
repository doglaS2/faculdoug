import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mailLookCss } from '../lib/mail-html';
import { tokens, type ThemeName } from './tokens';

const css = readFileSync(new URL('./globals.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** Corpo do primeiro bloco `selector {` de nível superior que declara `prop`. */
function declaration(selector: string, prop: string): string {
  let from = 0;
  for (;;) {
    const start = css.indexOf(`\n${selector} {`, from);
    if (start < 0) throw new Error(`${prop} não encontrado em ${selector}`);
    const body = css.slice(start, css.indexOf('}', start));
    const m = body.match(new RegExp(`${prop}:\\s*([^;]+);`));
    if (m) return m[1]!.trim();
    from = start + 1;
  }
}

function hexRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function parseRgba(value: string): { rgb: [number, number, number]; alpha: number } {
  const m = value.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  if (!m) throw new Error(`cor fora do formato rgb(r g b / a): ${value}`);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], alpha: Number(m[4]) };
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

const thumb: Record<ThemeName, string> = {
  light: declaration(':root', '--scrollbar-thumb'),
  dark: declaration('.dark', '--scrollbar-thumb'),
};

describe('barras de rolagem do app (globals.css)', () => {
  it('Firefox: na camada base, scrollbar-color no html e scrollbar-width fina em todo elemento', () => {
    const base = css.slice(css.indexOf('@layer base {'));
    const firefox = base.slice(base.indexOf('@supports not selector(::-webkit-scrollbar) {'));
    expect(firefox).toMatch(/^[^}]*\n {4}html \{\n {6}scrollbar-color: var\(--scrollbar-thumb\) var\(--scrollbar-track\);\n {4}\}/);
    expect(firefox).toMatch(/\n {4}\* \{\n {6}scrollbar-width: thin;\n {4}\}/);
  });

  it('Chromium e Safari: barra global estilizada na camada base, só com ponteiro fino, sem setas', () => {
    const base = css.slice(css.indexOf('@layer base {'));
    const webkit = base.slice(base.indexOf('@supports selector(::-webkit-scrollbar) {\n    @media (pointer: fine) {'));
    expect(webkit).toMatch(/\n {6}::-webkit-scrollbar \{\n {8}width: 12px;\n {8}height: 12px;/);
    expect(webkit).toMatch(/::-webkit-scrollbar-track:vertical \{\n {8}margin-block: 14px;/);
    expect(webkit).toMatch(/::-webkit-scrollbar-track:horizontal \{\n {8}margin-inline: 14px;/);
    expect(webkit).toMatch(/::-webkit-scrollbar-thumb \{[^}]*background: var\(--scrollbar-thumb\) padding-box;/);
    expect(webkit).toMatch(/::-webkit-scrollbar-button,\n {6}::-webkit-scrollbar-corner \{\n {8}display: none;/);
  });

  it('nenhuma regra fora da camada base declara scrollbar-color (desligaria a barra estilizada no Chromium)', () => {
    const outside = css.replace(/@layer base \{[\s\S]*?\n\}\n/, '');
    expect(outside).not.toMatch(/scrollbar-color/);
  });

  it('trilho transparente nos dois temas', () => {
    expect(declaration(':root', '--scrollbar-track')).toBe('transparent');
    expect(declaration('.dark', '--scrollbar-track')).toBe('transparent');
  });

  for (const theme of ['light', 'dark'] as const) {
    for (const bg of ['bg', 'surface'] as const) {
      it(`${theme}: thumb sobre ${bg} aparece sem gritar (entre 2:1 e 3.5:1)`, () => {
        const { rgb, alpha } = parseRgba(thumb[theme]);
        const under = hexRgb(tokens[theme][bg]);
        const blended = rgb.map((c, i) => c * alpha + under[i]! * (1 - alpha));
        const ratio = contrast(blended, under);
        expect(ratio).toBeGreaterThanOrEqual(2);
        expect(ratio).toBeLessThanOrEqual(3.5);
      });
    }
  }

  it('.no-scrollbar continua sem barra e fora de camada, vencendo a regra global', () => {
    const before = css.slice(0, css.indexOf('\n.no-scrollbar {'));
    // profundidade de chaves 0: a regra não está dentro de nenhum @layer nem @media
    expect(before.split('{').length - before.split('}').length).toBe(0);
    expect(declaration('.no-scrollbar', 'scrollbar-width')).toBe('none');
  });

  it('o iframe do e-mail usa os mesmos valores de thumb, por aparência', () => {
    expect(mailLookCss('light')).toContain(`scrollbar-color:${thumb.light} transparent`);
    expect(mailLookCss('original')).toContain(`scrollbar-color:${thumb.light} transparent`);
    expect(mailLookCss('dark')).toContain(`scrollbar-color:${thumb.dark} transparent`);
  });
});
