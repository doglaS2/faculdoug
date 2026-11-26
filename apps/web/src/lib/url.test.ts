import { describe, expect, it } from 'vitest';
import { isInternalPath, safeHttpUrl } from './url';

describe('safeHttpUrl', () => {
  it('aceita http e https', () => {
    expect(safeHttpUrl('https://moodle.unipampa.edu.br/moodle/mod/assign/view.php?id=1')).toBe(
      'https://moodle.unipampa.edu.br/moodle/mod/assign/view.php?id=1',
    );
    expect(safeHttpUrl('http://127.0.0.1:4400/moodle/x')).toBe('http://127.0.0.1:4400/moodle/x');
  });
  it('recusa outros esquemas, relativos, vazios e lixo', () => {
    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'vbscript:x', '/app', '//evil.example/x', '', null, undefined, 'não é url']) {
      expect(safeHttpUrl(bad)).toBeNull();
    }
  });
});

describe('isInternalPath', () => {
  it('só caminho do próprio app', () => {
    expect(isInternalPath('/app/cadeiras/m101')).toBe(true);
    for (const bad of ['//evil.example', '/\\evil.example', 'https://x', 'javascript:x', null]) expect(isInternalPath(bad)).toBe(false);
  });
});
