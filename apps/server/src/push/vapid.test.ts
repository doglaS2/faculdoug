import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64UrlDecode } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadVapidKey, VAPID_KEY_ERROR } from './vapid';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-vapid-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function pem(name: string, kind: 'ec' | 'rsa', curve = 'prime256v1'): string {
  const { privateKey } =
    kind === 'ec'
      ? generateKeyPairSync('ec', { namedCurve: curve })
      : generateKeyPairSync('rsa', { modulusLength: 2048 });
  const file = join(dir, name);
  writeFileSync(file, privateKey.export({ type: kind === 'ec' ? 'sec1' : 'pkcs1', format: 'pem' }));
  return file;
}

describe('loadVapidKey', () => {
  it('lê o PEM EC P-256 do openssl e deriva a chave pública de 65 bytes', async () => {
    const keys = await loadVapidKey(pem('vapid.pem', 'ec'));
    const pub = base64UrlDecode(keys.publicKey);
    expect(pub).toHaveLength(65);
    expect(pub[0]).toBe(4);
  });

  it.each([
    ['outra curva', () => pem('p384.pem', 'ec', 'secp384r1')],
    ['RSA', () => pem('rsa.pem', 'rsa')],
    [
      'texto qualquer',
      () => {
        const f = join(dir, 'lixo.pem');
        writeFileSync(f, 'conteudo-que-nao-e-chave');
        return f;
      },
    ],
    ['arquivo ausente', () => join(dir, 'caminho-secreto', 'nao-existe.pem')],
  ])('%s: mensagem fixa, sem o caminho e sem o conteúdo', async (_, file) => {
    const path = file();
    const err = (await loadVapidKey(path).catch((e: unknown) => e)) as Error;
    expect(err.message).toBe(VAPID_KEY_ERROR);
    expect(err.message).not.toContain(dir);
    expect(err.message).not.toContain('caminho-secreto');
    expect(err.message).not.toContain('conteudo-que-nao-e-chave');
    expect(err.cause).toBeUndefined();
  });
});
