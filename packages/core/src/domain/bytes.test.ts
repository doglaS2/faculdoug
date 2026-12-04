// S1.1 (change add-server-status, design §5): formatBytes saiu de apps/web/src/lib/submission.ts com a faixa de GB.
import { describe, expect, it } from 'vitest';
import { formatBytes } from './bytes';

describe('formatBytes', () => {
  it('os casos atuais de submission.test.ts: bytes, KB e MB', () => {
    expect(formatBytes(512)).toBe('512 bytes');
    expect(formatBytes(204800)).toBe('200 KB');
    expect(formatBytes(10485760)).toBe('10 MB');
    expect(formatBytes(1536 * 1024)).toBe('1,5 MB');
  });

  it('limites das faixas', () => {
    expect(formatBytes(0)).toBe('0 bytes');
    expect(formatBytes(1023)).toBe('1023 bytes');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1024 * 1024)).toBe('1 MB');
    expect(formatBytes(1023 * 1024 * 1024)).toBe('1023 MB');
  });

  it('GB com uma casa e vírgula a partir de 1024 MB', () => {
    const GB = 1024 ** 3;
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1 GB');
    expect(formatBytes(Math.round(5.1 * GB))).toBe('5,1 GB');
    expect(formatBytes(Math.round(29.04 * GB))).toBe('29 GB');
    expect(formatBytes(Math.round(1.25 * GB))).toBe('1,3 GB');
  });

  it('valor que arredonda para 1024 MB vira 1 GB', () => {
    expect(formatBytes(Math.round(1023.96 * 1024 * 1024))).toBe('1 GB');
    expect(formatBytes(Math.round(1023.94 * 1024 * 1024))).toBe('1023,9 MB');
  });
});
