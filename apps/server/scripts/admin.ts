// `pnpm --filter @faculdoug/server admin <comando>` (design §9.1 da change add-multi-user-sessions): contas de
// administrador, só pela linha de comando. A senha e o código TOTP são lidos sem eco e nunca vão para log.
// Comandos: create <usuário>, reset-totp <usuário>, reset-password <usuário>, delete <usuário>, list.
// Com --key-stdin, a chave mestra vem da entrada padrão e os prompts usam /dev/tty.
import { openSync } from 'node:fs';
import tty from 'node:tty';
import { fileURLToPath } from 'node:url';
import { createAdmin, generateTotpSecret, resetAdminPassword, resetAdminTotp } from '../src/admin/accounts';
import { matchTotp } from '../src/admin/totp';
import { readMasterKeyForCli } from '../src/master-key';
import { deleteAdmin, findAdminByUsername, listAdmins } from '../src/registry/admins';
import { openRegistry } from '../src/registry/db';

const USERNAME = /^[a-z][a-z0-9_-]{2,31}$/;
const MIN_PASSWORD = 12;

type Input = NodeJS.ReadStream & { setRawMode(mode: boolean): unknown; isTTY?: boolean };
type Output = NodeJS.WritableStream;

function fail(message: string, code = 1): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

/** Lê uma linha sem eco: `\r`/`\n` termina, `\u007f`/`\b` apaga, Ctrl+C sai com 130. */
export function askHidden(input: Input, output: Output, prompt: string): Promise<string> {
  output.write(prompt);
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve) => {
    let value = '';
    const finish = () => {
      input.removeListener('data', onData);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
    };
    const onData = (chunk: Buffer | string) => {
      for (const ch of typeof chunk === 'string' ? chunk : chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          finish();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          finish();
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else value += ch;
      }
    };
    input.on('data', onData);
  });
}

async function askNewPassword(input: Input, output: Output): Promise<string> {
  const first = await askHidden(input, output, 'Senha nova: ');
  if (first.length < MIN_PASSWORD) fail(`A senha precisa de pelo menos ${MIN_PASSWORD} caracteres.`);
  const second = await askHidden(input, output, 'Repita a senha: ');
  if (second !== first) fail('As senhas não conferem.');
  return first;
}

/** Gera o segredo, mostra a URI e só devolve o segredo depois de um código atual válido. */
async function confirmTotp(input: Input, output: Output, username: string): Promise<string> {
  const secret = generateTotpSecret();
  output.write(`otpauth://totp/faculdoug:${username}?secret=${secret}&issuer=faculdoug&algorithm=SHA1&digits=6&period=30\n`);
  const code = await askHidden(input, output, 'Código do aplicativo autenticador: ');
  if (matchTotp(secret, code.trim(), Date.now()) === null) fail('Código inválido.');
  return secret;
}

async function main(argv: string[]): Promise<void> {
  const [command, username] = argv.filter((a) => !a.startsWith('--'));
  const dataDir = process.env.FACULDOUG_DATA_DIR;
  if (!dataDir) fail('FACULDOUG_DATA_DIR ausente');
  const keyStdin = argv.includes('--key-stdin');
  const masterKey = await readMasterKeyForCli(argv, process.env);
  let input: Input;
  let output: Output;
  try {
    input = (keyStdin ? new tty.ReadStream(openSync('/dev/tty', 'r')) : process.stdin);
    output = keyStdin ? new tty.WriteStream(openSync('/dev/tty', 'w')) : process.stderr;
  } catch {
    fail('Rode num terminal.');
  }
  const registry = await openRegistry(dataDir);
  try {
    const needUser = () => {
      if (!username || !USERNAME.test(username)) fail('Usuário inválido: use de 3 a 32 caracteres, começando por letra minúscula.');
      return username;
    };
    const needTty = () => {
      if (!input.isTTY) fail('Rode num terminal.');
    };
    const needExisting = async (u: string) => {
      if ((await findAdminByUsername(registry, u)) === null) fail('Admin inexistente.');
    };
    switch (command) {
      case 'create': {
        const u = needUser();
        needTty();
        if ((await findAdminByUsername(registry, u)) !== null) fail('Admin já existe.');
        const password = await askNewPassword(input, output);
        const totpSecret = await confirmTotp(input, output, u);
        await createAdmin(registry, masterKey, { username: u, password, totpSecret }, Math.floor(Date.now() / 1000));
        output.write('Admin criado.\n');
        break;
      }
      case 'reset-totp': {
        const u = needUser();
        needTty();
        await needExisting(u);
        await resetAdminTotp(registry, masterKey, u, await confirmTotp(input, output, u));
        output.write('TOTP trocado.\n');
        break;
      }
      case 'reset-password': {
        const u = needUser();
        needTty();
        await needExisting(u);
        await resetAdminPassword(registry, u, await askNewPassword(input, output));
        output.write('Senha trocada.\n');
        break;
      }
      case 'delete': {
        const u = needUser();
        if (!(await deleteAdmin(registry, u))) fail('Admin inexistente.');
        output.write('Admin apagado.\n');
        break;
      }
      case 'list': {
        for (const a of await listAdmins(registry)) {
          const last = a.lastLoginAt === null ? '-' : new Date(a.lastLoginAt * 1000).toISOString();
          process.stdout.write(`${a.username} ${new Date(a.createdAt * 1000).toISOString()} ${last}\n`);
        }
        break;
      }
      default:
        fail('Uso: admin create|reset-totp|reset-password|delete <usuário> | admin list [--key-stdin]');
    }
  } finally {
    registry.close();
    if (keyStdin) input.destroy();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main(process.argv.slice(2));
  process.exit(0);
}
