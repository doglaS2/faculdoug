// F5.3/F5.4: nenhum dado de exemplo dos designs aparece nas telas portadas (design.md §13.4 item 1).
import { describe, expect, it } from 'vitest';
import { evalJs, open, theme, viewport, wait } from './support/ab';

const SCREENS: [path: string, ready: string][] = [
  ['/app', '[data-upcoming]'],
  ['/app/cadeiras', '[data-tab-panel="atual"] [data-course-card]'],
  ['/app/calendario', '[data-calendar-day]'],
  ['/app/horas', '[data-hour-group]'],
  ['/app/anotacoes', '[data-notes-board]'],
];

// Textos de exemplo dos arquivos de docs/designs (aluna "Ana" e cadeiras de exemplo).
const EXAMPLES = [/\bAna\b/, /Computação Gráfica/i, /Engenharia de Requisitos/i];

describe('port dos designs sem dado de exemplo', () => {
  it('com o mock, nenhuma tela portada mostra "Ana" nem cadeira de exemplo dos designs', async () => {
    await viewport(1440, 900);
    await theme('light');
    for (const [path, ready] of SCREENS) {
      await open(path);
      await wait(ready);
      await wait(500);
      const body = await evalJs<string>('document.body.innerText');
      for (const re of EXAMPLES) expect(body, `${path} contém ${re}`).not.toMatch(re);
    }
  });
});
