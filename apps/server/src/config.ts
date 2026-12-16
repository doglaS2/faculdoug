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
  /** `PERGAMUM_BASE_URL`: raiz do Pergamum, sempre com barra final (design §4.1 da change add-library). */
  pergamumBaseUrl: string;
  nodeEnv: 'production' | 'development';
  manualSyncMinIntervalMs: number;
  webDist: string;
  whatsapp: 'real' | 'fake';
  /** `GOOGLE_BASE_URL`: vazio usa os endpoints reais; definido, todo endpoint Google vira `${base}/<serviço>/...` (só testes e E2E). */
  googleBaseUrl: string;
  /** Intervalo do agendador Google (design §5.7 da change add-google-workspace-integration). */
  googleSyncIntervalMs: number;
  /** Intervalo do agendador do cardápio do RU (design §4 da change add-ru-menu). */
  ruMenuSyncIntervalMs: number;
  /** `FACULDOUG_PUBLIC_ORIGIN`: origem `https://` publicada pelo `tailscale serve`, normalizada (design §2 da change add-vps-hosting). */
  publicOrigin: string | null;
  /** `MOODLE_PROXY_URL`: proxy HTTP usado só pelo cliente Moodle (design §4 da change add-vps-hosting). */
  moodleProxyUrl: string | null;
  /** `FACULDOUG_MASTER_KEY_FILE`: arquivo da chave mestra (design §4.1 da change add-multi-user-sessions). Lido só por `startServer`. */
  masterKeyFile: string | null;
  /** `FACULDOUG_DEPLOY_STATE`: caminho do `state.json` do auto-deploy (design §1 da change add-server-status). */
  deployStateFile: string | null;
  /** `FACULDOUG_SYSTEMD_UNIT`: nome da unidade systemd do próprio app, validado. */
  systemdUnit: string | null;
  /** `FACULDOUG_SERVER_WATCH=off` desliga o vigia dos avisos do servidor (só o E2E usa). */
  serverWatch: boolean;
  /**
   * `FACULDOUG_TRUSTED_PROXY_HOPS`: quantos proxies na frente do app escrevem `X-Forwarded-For` (0 a 3; padrão 0, que
   * ignora o cabeçalho). Design §4.1 da change harden-pentest-findings.
   */
  trustedProxyHops: number;
  /**
   * `FACULDOUG_VAPID_KEY_FILE`: PEM EC P-256 da chave VAPID, entregue pelo systemd (design §4.2 da change
   * add-push-notifications). Sem ele, o push fica desligado. Lido só por `startServer`.
   */
  vapidKeyFile: string | null;
  /** `FACULDOUG_PUSH_TEST_ORIGIN`: origem do serviço de push fictício, só `http://127.0.0.1:<porta>` (só E2E e testes). */
  pushTestOrigin: string | null;
}

/**
 * Lê a configuração do ambiente. Lança com uma mensagem fixa quando uma variável da VPS tem valor fora da regra, para o
 * processo não subir com configuração errada; a mensagem nunca inclui o valor recebido.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.FACULDOUG_PORT ?? 4317);
  const rawPergamum = env.PERGAMUM_BASE_URL || 'https://unipampa.pergamum.com.br/';
  const publicOrigin = parsePublicOrigin(env.FACULDOUG_PUBLIC_ORIGIN);
  const vapidKeyFile = env.FACULDOUG_VAPID_KEY_FILE || null;
  // O `sub` do JWT do VAPID é a origem pública (design D2).
  if (vapidKeyFile !== null && publicOrigin === null) throw new Error('FACULDOUG_VAPID_KEY_FILE exige FACULDOUG_PUBLIC_ORIGIN');
  return {
    port: Number.isInteger(port) && port > 0 ? port : 4317,
    dataDir: env.FACULDOUG_DATA_DIR || envPaths('faculdoug', { suffix: '' }).data,
    moodleBaseUrl: env.MOODLE_BASE_URL || 'https://moodle.unipampa.edu.br/moodle',
    guriBaseUrl: env.GURI_BASE_URL || 'https://guri.unipampa.edu.br/',
    pergamumBaseUrl: rawPergamum.endsWith('/') ? rawPergamum : `${rawPergamum}/`,
    nodeEnv: env.NODE_ENV === 'development' ? 'development' : 'production',
    manualSyncMinIntervalMs: Number(env.FACULDOUG_MANUAL_SYNC_MIN_INTERVAL_MS ?? 60000),
    webDist: env.FACULDOUG_WEB_DIST || `${REPO_ROOT}apps/web/dist`,
    whatsapp: env.FACULDOUG_WHATSAPP === 'fake' ? 'fake' : 'real',
    googleBaseUrl: env.GOOGLE_BASE_URL ?? '',
    googleSyncIntervalMs: positiveInt(env.FACULDOUG_GOOGLE_SYNC_INTERVAL_MS, 300000),
    ruMenuSyncIntervalMs: positiveInt(env.FACULDOUG_RU_MENU_SYNC_INTERVAL_MS, 21600000),
    publicOrigin,
    moodleProxyUrl: parseMoodleProxyUrl(env.MOODLE_PROXY_URL),
    masterKeyFile: env.FACULDOUG_MASTER_KEY_FILE || null,
    deployStateFile: env.FACULDOUG_DEPLOY_STATE || null,
    systemdUnit: parseSystemdUnit(env.FACULDOUG_SYSTEMD_UNIT),
    serverWatch: env.FACULDOUG_SERVER_WATCH !== 'off',
    trustedProxyHops: parseTrustedProxyHops(env.FACULDOUG_TRUSTED_PROXY_HOPS),
    vapidKeyFile,
    pushTestOrigin: parsePushTestOrigin(env.FACULDOUG_PUSH_TEST_ORIGIN),
  };
}

/** Só a origem: sem caminho além de `/`, sem `?`, `#` ou credenciais. */
function bareUrl(raw: string, protocol: 'https:' | 'http:'): URL | null {
  if (raw.includes('?') || raw.includes('#')) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== protocol || url.username !== '' || url.password !== '' || url.pathname !== '/') return null;
  return url;
}

function parsePublicOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  // O texto cru também é conferido: `new URL` normaliza `/.`, barra invertida e espaços embutidos.
  const url = bareUrl(raw, 'https:');
  if (url === null || !/^https:\/\/[^/\\\s?#@]+\/?$/i.test(raw)) throw new Error('FACULDOUG_PUBLIC_ORIGIN inválida');
  return url.origin;
}

function parseMoodleProxyUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  // A porta precisa vir escrita: `new URL` apaga a porta 80 explícita, então a checagem é no texto.
  if (bareUrl(raw, 'http:') === null || !/^http:\/\/[^/\\\s?#@]+:\d+\/?$/i.test(raw)) throw new Error('MOODLE_PROXY_URL inválida');
  return raw.replace(/\/$/, '');
}

/** Só loopback IPv4 com porta (design §5.2 da change add-push-notifications). */
function parsePushTestOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(raw);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 65535) throw new Error('FACULDOUG_PUSH_TEST_ORIGIN inválida');
  return `http://127.0.0.1:${Number(m[1])}`;
}

/** Vazio ou ausente dá 0; só `0` a `3` são aceitos. */
function parseTrustedProxyHops(raw: string | undefined): number {
  if (!raw) return 0;
  if (!/^[0-3]$/.test(raw)) throw new Error('FACULDOUG_TRUSTED_PROXY_HOPS inválida');
  return Number(raw);
}

/** Nome de unidade que nunca começa com `-`, para não virar opção do `systemctl`. */
function parseSystemdUnit(raw: string | undefined): string | null {
  if (!raw) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9@._-]*$/.test(raw)) throw new Error('FACULDOUG_SYSTEMD_UNIT inválida');
  return raw;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isInteger(n) && n > 0 ? n : fallback;
}

export function userAgent(): string {
  return `faculdoug/${APP_VERSION} (+aplicação local de aluno)`;
}
