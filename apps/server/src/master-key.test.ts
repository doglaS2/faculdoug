import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deriveKey, loadMasterKey } from './master-key';

const HEX = 'a1'.repeat(32);

describe('chave mestra', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'faculdoug-master-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('aceita 64 hexadecimais com \\n no fim', () => {
    const file = join(dir, 'master.key');
    writeFileSync(file, `${HEX}\n`);
    expect(loadMasterKey(file).equals(Buffer.from(HEX, 'hex'))).toBe(true);
  });

  it('arquivo ausente lança chave mestra ausente', () => {
    expect(() => loadMasterKey(join(dir, 'nada.key'))).toThrow('chave mestra ausente');
  });

  it('conteúdo com 63 caracteres lança chave mestra inválida', () => {
    const file = join(dir, 'master.key');
    writeFileSync(file, HEX.slice(1));
    expect(() => loadMasterKey(file)).toThrow('chave mestra inválida');
  });

  it('deriveKey é determinístico e separa contextos', () => {
    const master = Buffer.from(HEX, 'hex');
    const a = deriveKey(master, 'user:a');
    expect(a).toHaveLength(32);
    expect(deriveKey(master, 'user:a').equals(a)).toBe(true);
    expect(deriveKey(master, 'user:b').equals(a)).toBe(false);
  });
});
