// `pnpm dev`: servidor em modo development (libera a origem do Vite em :5173).
import { existsSync } from 'node:fs';
import { loadConfig, REPO_ROOT } from './config';
import { startServer } from './main';

const config = loadConfig({ ...process.env, NODE_ENV: 'development' });
if (!existsSync(`${config.webDist}/index.html`)) config.webDist = `${REPO_ROOT}apps/web/e2e/fixtures/blank`;
const result = await startServer({ config });
if (typeof result === 'number') process.exit(result);
