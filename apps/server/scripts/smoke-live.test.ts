// Testes e scripts de auditoria nunca renovam empréstimo de verdade (design §16.4 da change add-push-notifications).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('smoke-live.ts', () => {
  it('não tem o caminho da renovação do Pergamum', () => {
    const source = readFileSync(new URL('./smoke-live.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/renovacao/i);
    expect(source).not.toMatch(/\.renew\(/);
  });
});
