// Cofre de credenciais em arquivo (design §5 da change add-vps-hosting), para servidor sem chaveiro do sistema.
// Cada entrada é `<dir>/<nome>.enc` com `v1:` + base64(iv || tag || texto cifrado), AES-256-GCM, AAD = nome da entrada.
// A chave (32 bytes em 64 caracteres hexadecimais) vem de um arquivo fora do diretório de dados e nunca vai para log.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, fstatSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { KeyringEntry } from './credentials';

const PREFIX = 'v1:';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const NAME = /^[a-z][a-z-]*$/;

/** Erro do cofre com mensagem fixa: nunca traz a chave, o caminho dela nem o conteúdo. */
class VaultError extends Error {
  override readonly name = 'VaultError';
}

function readKey(keyFile: string): Buffer | VaultError {
  let raw: string;
  try {
    raw = readFileSync(keyFile, 'utf8').trim();
  } catch {
    return new VaultError('chave do cofre ausente');
  }
  return /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : new VaultError('chave do cofre inválida');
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

export function fileEntryFactory(opts: { dir: string; keyFile: string }): (name: string) => KeyringEntry {
  return (name) => {
    if (!NAME.test(name)) throw new VaultError('nome de entrada inválido');
    // A chave é lida a cada entrada criada; o erro só aparece ao ler ou gravar, para apagar funcionar sem ela.
    const key = readKey(opts.keyFile);
    const file = join(opts.dir, `${name}.enc`);
    const aad = Buffer.from(name, 'utf8');
    const requireKey = (): Buffer => {
      if (key instanceof VaultError) throw key;
      return key;
    };

    return {
      getPassword() {
        const k = requireKey();
        let raw: string;
        try {
          raw = readFileSync(file, 'utf8');
        } catch (err) {
          if (isNotFound(err)) return null;
          throw new VaultError('falha ao ler o cofre');
        }
        if (!raw.startsWith(PREFIX)) throw new VaultError('formato do cofre desconhecido');
        const bytes = Buffer.from(raw.slice(PREFIX.length), 'base64');
        if (bytes.length < IV_BYTES + TAG_BYTES) throw new VaultError('formato do cofre desconhecido');
        try {
          const decipher = createDecipheriv('aes-256-gcm', k, bytes.subarray(0, IV_BYTES));
          decipher.setAAD(aad);
          decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
          return Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8');
        } catch {
          throw new VaultError('falha ao decifrar o cofre');
        }
      },

      setPassword(value: string) {
        const k = requireKey();
        const iv = randomBytes(IV_BYTES);
        const cipher = createCipheriv('aes-256-gcm', k, iv);
        cipher.setAAD(aad);
        const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
        const content = PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
        mkdirSync(opts.dir, { recursive: true, mode: 0o700 });
        chmodSync(opts.dir, 0o700);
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
