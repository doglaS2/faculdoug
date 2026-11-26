import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import envPaths from 'env-paths';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export const APP_VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string })
  .version;

export interface Config {
  port: number;
  dataDir: string;
  moodleBaseUrl: string;
  guriBaseUrl: string;
  credentials: 'keyring' | 'memory';
  nodeEnv: 'production' | 'development';
  manualSyncMinIntervalMs: number;
  webDist: string;
  whatsapp: 'real' | 'fake';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.FACULDOUG_PORT ?? 4317);
  return {
    port: Number.isInteger(port) && port > 0 ? port : 4317,
    dataDir: env.FACULDOUG_DATA_DIR || envPaths('faculdoug', { suffix: '' }).data,
    moodleBaseUrl: env.MOODLE_BASE_URL || 'https://moodle.unipampa.edu.br/moodle',
    guriBaseUrl: env.GURI_BASE_URL || 'https://guri.unipampa.edu.br/',
    credentials: env.FACULDOUG_CREDENTIALS === 'memory' ? 'memory' : 'keyring',
    nodeEnv: env.NODE_ENV === 'development' ? 'development' : 'production',
    manualSyncMinIntervalMs: Number(env.FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS ?? 60000),
    webDist: env.FACULDOUG_WEB_DIST || `${REPO_ROOT}apps/web/dist`,
    whatsapp: env.FACULDOUG_WHATSAPP === 'fake' ? 'fake' : 'real',
  };
}

export function userAgent(): string {
  return `faculdoug/${APP_VERSION} (+aplicação local de aluno)`;
}
