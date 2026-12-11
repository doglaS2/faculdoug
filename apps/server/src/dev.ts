// `pnpm dev`: servidor em modo development (libera a origem do Vite em :5173).
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, REPO_ROOT } from './config';
import { startServer } from './main';

// Design §13.3 da change add-multi-user-sessions: sem chave mestra definida, uma chave temporária só de desenvolvimento.
if (!process.env.FACULDOUG_MASTER_KEY_FILE) {
  const keyFile = join(tmpdir(), 'faculdoug-dev-master.key');
  if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  process.env.FACULDOUG_MASTER_KEY_FILE = keyFile;
}
const config = loadConfig({ ...process.env, NODE_ENV: 'development' });
if (!existsSync(`${config.webDist}/index.html`)) config.webDist = `${REPO_ROOT}apps/web/e2e/fixtures/blank`;
const result = await startServer({ config });
if (typeof result === 'number') process.exit(result);
