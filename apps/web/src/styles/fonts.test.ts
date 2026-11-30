// Fontes locais (visual-system, cenário "Fontes locais"): nenhuma fonte vem da internet.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB = fileURLToPath(new URL('../..', import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(css|tsx?|html)$/.test(name) && !name.endsWith('.test.ts') ? [p] : [];
  });
}

describe('fontes locais', () => {
  it('nem apps/web/src nem index.html carregam fonte de um servidor remoto', () => {
    const remote = /fonts\.(googleapis|gstatic)\.com|@import\s+(url\()?["']?https?:|@font-face[^}]*url\(\s*["']?https?:/;
    const offenders = [...files(join(WEB, 'src')), join(WEB, 'index.html')].filter((f) => remote.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('as fontes vêm dos pacotes Fontsource instalados localmente', () => {
    const main = readFileSync(join(WEB, 'src', 'main.tsx'), 'utf8');
    expect(main).toMatch(/@fontsource/);
  });
});
