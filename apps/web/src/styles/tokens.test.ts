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
      expect(Object.keys(vars).sort()).toEqual([...TOKEN_NAMES, ...GLASS_TOKEN_NAMES].sort());
      for (const name of TOKEN_NAMES) expect(vars[name]?.toUpperCase()).toBe(tokens[theme][name].toUpperCase());
      for (const name of GLASS_TOKEN_NAMES) expect(vars[name]).toBe(glassTokens[theme][name]);
    }
  });
});

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const SCREENS = ['inicio', 'cadeiras', 'calendario', 'horas', 'anotacoes', 'notificacoes', 'configuracoes', 'cadeira-detalhe', 'grade'] as const;
const HTML_FILE: Record<string, string> = { 'cadeira-detalhe': 'cadeira-detalhe/cadeira_detalhe.html', grade: 'grade-curricular/grade_curricular.html' };
const squash = (v: string) => v.replace(/\s+/g, ' ').trim();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Variáveis do primeiro bloco `seletor { … }` com esse seletor exato, no início de uma linha. */
function varBlock(css: string, selector: string): Record<string, string> {
  const m = css.match(new RegExp(`(?:^|\\n)\\s*${escapeRe(selector)} \\{([^}]*)\\}`));
  if (!m) return {};
  return Object.fromEntries([...m[1]!.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((x) => [x[1]!, squash(x[2]!)]));
}

function htmlStyle(screen: string, file = HTML_FILE[screen] ?? `${screen}/${screen}.html`): string {
  const html = readFileSync(join(repoRoot, 'docs/designs', file), 'utf8').replace(/\r\n/g, '\n');
  // cadeira_detalhe.html e grade_curricular.html trocam o tema por atributo (html[data-theme="dark"])
  return html
    .match(/<style>([\s\S]*?)<\/style>/)![1]!
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll('html[data-theme="dark"]', 'html.dark');
}

/** Fonte do override de cada tela: o Início vem de inicio-v2 desde a emenda F5.9 (§13.4 item 12). */
const overrideStyle = (screen: string) => (screen === 'inicio' ? htmlStyle('inicio', 'inicio-v2/inicio.html') : htmlStyle(screen));

const isGlassVar = (name: string) => name.startsWith('glass-') || name.endsWith('-tint');

describe('vidro e tintas dos .html (design.md §13.4 item 2, F5.6)', () => {
  const screensCss = readFileSync(new URL('./design-screens.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const inicio = htmlStyle('inicio');

  it('as variáveis --glass-* e --*-tint globais são as de inicio.html, nos dois temas', () => {
    const pick = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([k]) => isGlassVar(k)));
    const light = pick(varBlock(inicio, ':root'));
    const dark = pick(varBlock(inicio, 'html.dark'));
    expect(Object.keys(light).sort()).toEqual([...GLASS_TOKEN_NAMES].sort());
    expect(glassTokens.light).toEqual(light);
    expect(glassTokens.dark).toEqual(dark);
  });

  for (const screen of SCREENS) {
    it(`${screen === 'inicio' ? 'inicio (inicio-v2/inicio.html)' : screen}: o valor efetivo (global mais override [data-screen]) de cada variável do .html é o dele, nos dois temas`, () => {
      const style = overrideStyle(screen);
      const htmlLight = varBlock(style, ':root');
      const htmlDark = { ...htmlLight, ...varBlock(style, 'html.dark') };
      const overLight = varBlock(screensCss, `[data-screen="${screen}"]`);
      const overDark = varBlock(screensCss, `.dark [data-screen="${screen}"]`);
      // todas as variáveis do .html: vidro e tintas, tokens base e as que só essa tela define
      const names = Object.keys(htmlDark);
      expect(names.filter(isGlassVar).length).toBeGreaterThan(0);
      const globalLight: Record<string, string> = { ...tokens.light, ...glassTokens.light };
      const globalDark: Record<string, string> = { ...tokens.dark, ...glassTokens.dark };
      for (const name of names) {
        // cascata: o override escuro vence o claro, que vence o global do tema
        const effLight = overLight[name] ?? globalLight[name];
        const effDark = overDark[name] ?? overLight[name] ?? globalDark[name];
        expect({ name, light: effLight }).toEqual({ name, light: htmlLight[name] });
        expect({ name, dark: effDark }).toEqual({ name, dark: htmlDark[name] });
      }
    });
  }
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

describe('fontes da emenda F5.9 (design.md §13.4 itens 5 e 9)', () => {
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

  it('o CloudBackdrop usa a linha colLight rosa-lilás do aprovador e mantém a do tema escuro', () => {
    const src = readFileSync(join(repoRoot, 'apps/web/src/components/app/CloudBackdrop.tsx'), 'utf8');
    expect(src).toContain('vec3 colLight = mix(vec3(0.97,0.94,0.99), vec3(0.91,0.66,0.88), cloud*0.7);');
    expect(src).toContain('vec3 colDark = mix(vec3(0.03,0.03,0.06), vec3(0.25,0.16,0.48), cloud*0.75);');
    expect(src).not.toContain('vec3(0.85,0.81,0.99)');
  });
});

describe('aviso de licença em design-glass.css e design-screens.css (design.md §4, auditoria da F5)', () => {
  const NOTICE =
    'Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md';
  // Os dois arquivos gerados têm regras .meta-glass-* e svg-glass-ok derivadas do GlassSurface.
  it.each(['design-glass.css', 'design-screens.css'])('a primeira linha de %s traz o aviso do React Bits', (file) => {
    const css = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
    expect(css).toContain('.meta-glass-control');
    expect(css.replace(/^﻿/, '').split(/\r?\n/)[0]).toContain(NOTICE);
  });
});
