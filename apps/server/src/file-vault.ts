// Cofre em arquivo (design §4.3 da change add-multi-user-sessions): um por aluno em `users/<id>/vault/` e um global em
// `vault/`. Cada entrada é `<dir>/<nome>.enc` com `v1:` + base64(iv || tag || texto cifrado), AES-256-GCM, AAD = nome
// da entrada. A chave (32 bytes) chega pronta, derivada da chave mestra, e nunca vai para log.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, fstatSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { KeyringEntry } from './credentials';

const PREFIX = 'v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const NAME = /^[a-z][a-z-]*$/;

/** Erro do cofre com mensagem fixa: nunca traz a chave, o caminho dela nem o conteúdo. */
class VaultError extends Error {
  override readonly name = 'VaultError';
}

const isNotFound = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code === 'ENOENT';

/** Sobrescreve o arquivo com bytes aleatórios, faz fsync e apaga. Devolve `false` se não existia. */
export function secureDelete(path: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, 'r+');
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
  try {
    const size = fstatSync(fd).size;
    if (size > 0) writeSync(fd, randomBytes(size), 0, size, 0);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  unlinkSync(path);
  return true;
}

/** `secureDelete` em cada arquivo regular sob `dir` (recursivo) e depois `rmSync(dir, { recursive: true, force: true })`. Diretório ausente não é erro. */
export function secureDeleteTree(dir: string): void {
  let entries: ReturnType<typeof readdirSync<{ withFileTypes: true }>>;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) secureDeleteTree(path);
    else if (entry.isFile()) secureDelete(path);
  }
  rmSync(dir, { recursive: true, force: true });
}

/** Cifra um texto curto com a chave e o nome como AAD; devolve `v1:` + base64(iv‖tag‖ct). */
export function sealString(key: Buffer, name: string, plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(name, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

/** Inverso de `sealString`; lança `VaultError('cofre ilegível')` se o formato, a chave ou o nome não baterem. */
export function openString(key: Buffer, name: string, sealed: string): string {
  if (!sealed.startsWith(PREFIX)) throw new VaultError('cofre ilegível');
  const bytes = Buffer.from(sealed.slice(PREFIX.length), 'base64');
  if (bytes.length < IV_BYTES + TAG_BYTES) throw new VaultError('cofre ilegível');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(name, 'utf8'));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    throw new VaultError('cofre ilegível');
  }
}

export function createVault({ dir, key }: { dir: string; key: Buffer }): (name: string) => KeyringEntry {
  if (key.length !== KEY_BYTES) throw new VaultError('chave do cofre inválida');
  return (name) => {
    if (!NAME.test(name)) throw new VaultError('nome de entrada inválido');
    const file = join(dir, `${name}.enc`);

    return {
      getPassword() {
        let raw: string;
        try {
          raw = readFileSync(file, 'utf8');
        } catch (err) {
          if (isNotFound(err)) return null;
          throw new VaultError('falha ao ler o cofre');
        }
        return openString(key, name, raw);
      },

      setPassword(value: string) {
        const content = sealString(key, name, value);
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        chmodSync(dir, 0o700);
        const tmp = `${file}.tmp`;
        // Um .tmp que sobrou manteria o modo antigo: sai antes, e o novo nasce 0600.
        rmSync(tmp, { force: true });
        const fd = openSync(tmp, 'wx', 0o600);
        try {
          writeSync(fd, content);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        renameSync(tmp, file);
      },

      deletePassword() {
        try {
          unlinkSync(file);
          return true;
        } catch (err) {
          if (isNotFound(err)) return false;
          throw new VaultError('falha ao apagar do cofre');
        }
      },
    };
  };
}
