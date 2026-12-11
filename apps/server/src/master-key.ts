// Chave mestra do servidor (design §4.2 da change add-multi-user-sessions). Fica fora do diretório de dados, num
// arquivo entregue pelo systemd, e nunca vai para log. Toda chave de cofre é derivada dela por HKDF-SHA256.
import { hkdfSync } from 'node:crypto';
import { readFileSync } from 'node:fs';

const HEX_KEY = /^[0-9a-f]{64}$/i;
const SALT = Buffer.from('faculdoug-vault-v1');

function parseKey(raw: string): Buffer {
  const hex = raw.trim();
  if (!HEX_KEY.test(hex)) throw new Error('chave mestra inválida');
  return Buffer.from(hex, 'hex');
}

/** Lê o arquivo da chave mestra: 64 caracteres hexadecimais, com espaço ou quebra de linha nas pontas. */
export function loadMasterKey(path: string): Buffer {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new Error('chave mestra ausente');
  }
  return parseKey(raw);
}

/** HKDF-SHA256 da chave mestra; salt `faculdoug-vault-v1`; info = contexto; 32 bytes. */
export function deriveKey(master: Buffer, context: string): Buffer {
  return Buffer.from(hkdfSync('sha256', master, SALT, Buffer.from(context, 'utf8'), 32));
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}

/** CLI: com `--key-stdin` em argv, lê a chave da entrada padrão inteira; senão `loadMasterKey(env.FACULDOUG_MASTER_KEY_FILE)`. */
export async function readMasterKeyForCli(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<Buffer> {
  if (argv.includes('--key-stdin')) return parseKey(await readStdin());
  const file = env.FACULDOUG_MASTER_KEY_FILE;
  if (!file) throw new Error('FACULDOUG_MASTER_KEY_FILE ausente');
  return loadMasterKey(file);
}
