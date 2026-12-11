import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, matchTotp, totpCode } from './totp';

// Apêndice B da RFC 6238, SHA1, segredo ASCII "12345678901234567890", 6 últimos dígitos.
const SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
const VECTORS: [number, string][] = [
  [59, '287082'],
  [1111111109, '081804'],
  [1111111111, '050471'],
  [1234567890, '005924'],
  [2000000000, '279037'],
  [20000000000, '353130'],
];

describe('TOTP', () => {
  it.each(VECTORS)('vetor da RFC 6238 em t=%i', (t, code) => {
    expect(totpCode(SECRET, t * 1000)).toBe(code);
  });

  it('base32 ida e volta', () => {
    expect(SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    for (const len of [1, 5, 10, 20, 33]) {
      const b = randomBytes(len);
      expect(base32Decode(base32Encode(b)).equals(b)).toBe(true);
    }
  });

  it('matchTotp aceita t-1, t e t+1 e devolve o passo', () => {
    const now = 1111111111 * 1000;
    const t = Math.floor(now / 30000);
    expect(matchTotp(SECRET, totpCode(SECRET, now), now)).toBe(t);
    expect(matchTotp(SECRET, totpCode(SECRET, now - 30000), now)).toBe(t - 1);
    expect(matchTotp(SECRET, totpCode(SECRET, now + 30000), now)).toBe(t + 1);
    expect(matchTotp(SECRET, totpCode(SECRET, now + 60000), now)).toBeNull();
    expect(matchTotp(SECRET, 'abc', now)).toBeNull();
  });
});
