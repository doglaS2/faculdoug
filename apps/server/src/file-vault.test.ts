// Cofre em arquivo (design §4.3 da change add-multi-user-sessions). Tudo roda num diretório temporário, com chave
// aleatória gerada no teste.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVault, openString, sealString, secureDeleteTree } from './file-vault';

const POSIX = process.platform !== 'win32';
const SECRET = 'senha-teste-cofre';

let root: string;
let dir: string;
let key: Buffer;

const vault = (k = key) => createVault({ dir, key: k });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'faculdoug-vault-'));
  dir = join(root, 'vault');
  key = randomBytes(32);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('createVault', () => {
  it('ida e volta: o que foi gravado volta igual, inclusive depois de uma fábrica nova', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(vault()('unipampa').getPassword()).toBe(SECRET);
    vault()('unipampa').setPassword('outra');
    expect(vault()('unipampa').getPassword()).toBe('outra');
  });

  it('cada entrada é o arquivo <dir>/<nome>.enc no formato v1:, sem o texto puro', () => {
    for (const name of ['unipampa', 'google-client', 'google-token']) vault()(name).setPassword(`${SECRET}-${name}`);
    for (const name of ['unipampa', 'google-client', 'google-token']) {
      const raw = readFileSync(join(dir, `${name}.enc`), 'utf8');
      expect(raw.startsWith('v1:')).toBe(true);
      expect(raw).not.toContain(SECRET);
      // iv (12) + tag (16) + texto cifrado do mesmo tamanho do texto
      expect(Buffer.from(raw.slice(3), 'base64').length).toBe(12 + 16 + Buffer.byteLength(`${SECRET}-${name}`));
    }
    expect(existsSync(join(dir, 'unipampa.enc.tmp'))).toBe(false);
  });

  it('o mesmo texto gravado duas vezes gera arquivos diferentes (iv novo a cada gravação)', () => {
    vault()('unipampa').setPassword(SECRET);
    const a = readFileSync(join(dir, 'unipampa.enc'), 'utf8');
    vault()('unipampa').setPassword(SECRET);
    expect(readFileSync(join(dir, 'unipampa.enc'), 'utf8')).not.toBe(a);
  });

  it('arquivo inexistente devolve null', () => {
    expect(vault()('unipampa').getPassword()).toBeNull();
  });

  it('chave errada lança', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(() => vault(randomBytes(32))('unipampa').getPassword()).toThrow('cofre ilegível');
  });

  it('arquivo adulterado lança', () => {
    vault()('unipampa').setPassword(SECRET);
    const path = join(dir, 'unipampa.enc');
    const bytes = Buffer.from(readFileSync(path, 'utf8').slice(3), 'base64');
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
    writeFileSync(path, `v1:${bytes.toString('base64')}`);
    expect(() => vault()('unipampa').getPassword()).toThrow();
  });

  it('arquivo renomeado lança (o AAD é o nome da entrada)', () => {
    vault()('google-token').setPassword(SECRET);
    renameSync(join(dir, 'google-token.enc'), join(dir, 'google-client.enc'));
    expect(() => vault()('google-client').getPassword()).toThrow();
  });

  it('formato desconhecido lança', () => {
    vault()('unipampa').setPassword(SECRET);
    writeFileSync(join(dir, 'unipampa.enc'), 'v2:abc');
    expect(() => vault()('unipampa').getPassword()).toThrow();
    writeFileSync(join(dir, 'unipampa.enc'), 'v1:');
    expect(() => vault()('unipampa').getPassword()).toThrow();
  });

  it('chave de 16 bytes lança chave do cofre inválida', () => {
    expect(() => createVault({ dir, key: randomBytes(16) })).toThrow('chave do cofre inválida');
  });

  it('deletePassword apaga o arquivo e devolve true; arquivo inexistente devolve false', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(vault()('unipampa').deletePassword()).toBe(true);
    expect(existsSync(join(dir, 'unipampa.enc'))).toBe(false);
    expect(vault()('unipampa').deletePassword()).toBe(false);
  });

  it('recusa nome de entrada fora do formato', () => {
    expect(() => vault()('../fora')).toThrow();
  });

  it.skipIf(!POSIX)('no POSIX, o arquivo tem modo 0600 e o diretório 0700', () => {
    vault()('unipampa').setPassword(SECRET);
    expect(statSync(join(dir, 'unipampa.enc')).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });
});

describe('sealString/openString', () => {
  it('ida e volta', () => {
    const sealed = sealString(key, 'totp', SECRET);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain(SECRET);
    expect(openString(key, 'totp', sealed)).toBe(SECRET);
  });

  it('openString com outra chave lança cofre ilegível', () => {
    const sealed = sealString(key, 'totp', SECRET);
    expect(() => openString(randomBytes(32), 'totp', sealed)).toThrow('cofre ilegível');
    expect(() => openString(key, 'outro', sealed)).toThrow('cofre ilegível');
    expect(() => openString(key, 'totp', 'v2:abc')).toThrow('cofre ilegível');
  });
});

describe('secureDeleteTree', () => {
  it('apaga a árvore e não falha sem diretório', () => {
    mkdirSync(join(dir, 'sub', 'mais'), { recursive: true });
    writeFileSync(join(dir, 'a.enc'), 'x');
    writeFileSync(join(dir, 'sub', 'b.db'), 'y'.repeat(100));
    writeFileSync(join(dir, 'sub', 'mais', 'c'), '');
    secureDeleteTree(dir);
    expect(existsSync(dir)).toBe(false);
    expect(() => secureDeleteTree(dir)).not.toThrow();
  });
});
