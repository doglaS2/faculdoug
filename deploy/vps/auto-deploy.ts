// Atualização automática da VPS (change add-vps-auto-deploy, design §2). O faculdoug-deploy.timer roda este arquivo a
// cada 5 minutos com /usr/bin/node puro, pelo type stripping do Node 24: só sintaxe apagável de TypeScript e só
// imports de node:*. O Node lê o arquivo inteiro antes de executar, então uma versão nova deste script vale no ciclo
// seguinte. Os passos de implantação reaproveitam os do update.sh e acrescentam a CI, a saúde e a volta automática.
import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

export type State = {
  failedSha: string | null;
  step: string | null;
  at: string;
  inProgress: { target: string; prev: string } | null;
};

export type HttpResult = { status: number; body: unknown };
type Headers = Record<string, string>;

/** Tudo o que o ciclo faz fora da memória. O ponto de entrada monta as reais; os testes passam falsas. */
export type Deps = {
  /** git com a saída capturada; lança se o comando falhar. */
  git: (args: string[]) => string;
  /** Comando de implantação com a saída indo para o journal; lança se falhar ou estourar o limite. */
  run: (cmd: string, args: string[], timeoutMs?: number) => void;
  /** GET com resposta JSON; lança em erro de rede. */
  fetchJson: (url: string, headers: Headers) => Promise<HttpResult>;
  /** Uma sonda de saúde; lança em erro de rede. */
  health: (url: string, headers: Headers) => Promise<HttpResult>;
  readState: () => State | null;
  writeState: (state: State) => void;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
};

export type Config = { dir: string; statePath: string; healthUrl: string };

const BUILD_LIMIT_MS = 10 * 60_000;
const HEALTH_LIMIT_MS = 90_000;
const HEALTH_INTERVAL_MS = 3_000;
const OK_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

const short = (sha: string) => sha.slice(0, 7);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** `owner/repo` do remoto origin, nas formas SSH e HTTPS do GitHub (design §2). */
export function repoFromRemote(remote: string): string {
  const m =
    /^git@github\.com:([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?$/.exec(remote) ??
    /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(remote);
  if (!m) throw new Error('o remoto origin não é do GitHub');
  return `${m[1]}/${m[2]}`;
}

/** Variáveis de ambiente com os defaults do design §2. */
export function resolveConfig(env: Record<string, string | undefined>): Config {
  const stateDir = env.STATE_DIRECTORY;
  const statePath = env.FACULDOUG_DEPLOY_STATE || (stateDir ? `${stateDir}/state.json` : '');
  if (!statePath)
    throw new Error('defina FACULDOUG_DEPLOY_STATE ou rode pela unidade faculdoug-deploy (StateDirectory)');
  return {
    dir: env.FACULDOUG_DEPLOY_DIR || '/opt/faculdoug',
    statePath,
    healthUrl: env.FACULDOUG_HEALTH_URL || 'http://127.0.0.1:4317/api/health',
  };
}

function parseState(raw: unknown): State | null {
  if (!isRecord(raw)) return null;
  const { failedSha = null, step = null, at, inProgress = null } = raw;
  if (failedSha !== null && !(typeof failedSha === 'string' && SHA.test(failedSha))) return null;
  if (step !== null && typeof step !== 'string') return null;
  if (typeof at !== 'string') return null;
  if (inProgress === null) return { failedSha, step, at, inProgress };
  if (!isRecord(inProgress)) return null;
  const { target, prev } = inProgress;
  if (typeof target !== 'string' || !SHA.test(target) || typeof prev !== 'string' || !SHA.test(prev))
    return null;
  return { failedSha, step, at, inProgress: { target, prev } };
}

/** Estado do design §2.3; ausente ou ilegível vale como vazio. */
export function readStateFile(path: string): State | null {
  try {
    return parseState(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
}

type StateFs = {
  writeFileSync: (file: string, data: string, options: { mode: number }) => void;
  renameSync: (from: string, to: string) => void;
};

/**
 * Grava num temporário da mesma pasta e troca com rename, para o arquivo nunca ficar pela metade. Modo 0644: o app lê o
 * estado como outro usuário (change add-server-status, design §6); o rename mantém o modo do temporário.
 */
export function writeStateFile(
  path: string,
  state: State,
  fs: StateFs = { writeFileSync, renameSync },
): void {
  const temp = `${path}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(state)}\n`, { mode: 0o644 });
  fs.renameSync(temp, path);
}

type Ci = 'green' | 'pending' | 'red' | { error: string };

function checkRuns(body: unknown): { name: string; status: string; conclusion: string | null }[] | null {
  if (!isRecord(body) || !Array.isArray(body.check_runs)) return null;
  const runs = body.check_runs as unknown[];
  const valid = runs.every(
    (r) =>
      isRecord(r) &&
      typeof r.name === 'string' &&
      typeof r.status === 'string' &&
      (r.conclusion === null || typeof r.conclusion === 'string'),
  );
  return valid ? (runs as { name: string; status: string; conclusion: string | null }[]) : null;
}

/** Classificação da CI do design §2.1 item 6. O corpo da resposta nunca sai daqui. */
async function ciOf(deps: Deps, repo: string, sha: string): Promise<Ci> {
  let res: HttpResult;
  try {
    res = await deps.fetchJson(
      `https://api.github.com/repos/${repo}/commits/${sha}/check-runs?per_page=100`,
      {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'faculdoug-auto-deploy',
      },
    );
  } catch {
    return { error: 'rede' };
  }
  if (res.status !== 200) return { error: String(res.status) };
  const runs = checkRuns(res.body);
  if (!runs) return { error: 'resposta inválida' };
  if (runs.some((r) => r.status === 'completed' && !OK_CONCLUSIONS.has(r.conclusion ?? ''))) return 'red';
  if (!runs.some((r) => r.name === 'checks') || runs.some((r) => r.status !== 'completed')) return 'pending';
  return 'green';
}

/** Saúde do design §2.2: 200 com `ok: true`, a cada 3 s, por até 90 s. */
async function healthy(deps: Deps, url: string): Promise<boolean> {
  const deadline = deps.now() + HEALTH_LIMIT_MS;
  for (;;) {
    try {
      const res = await deps.health(url, { 'X-Faculdoug': '1' });
      if (res.status === 200 && isRecord(res.body) && res.body.ok === true) return true;
    } catch {
      // Sem resposta ainda: o app pode estar subindo.
    }
    if (deps.now() >= deadline) return false;
    await deps.sleep(HEALTH_INTERVAL_MS);
  }
}

/**
 * Um passo de git seguido de install, build, restart e saúde, parando no primeiro erro. Devolve o passo que falhou,
 * ou null. A saída dos comandos já foi para o journal; o erro em si não acrescenta nada.
 */
async function sequence(
  deps: Deps,
  healthUrl: string,
  first: string,
  gitArgs: string[],
): Promise<string | null> {
  const steps: [string, () => void][] = [
    [first, () => deps.run('git', gitArgs)],
    ['install', () => deps.run('pnpm', ['install', '--frozen-lockfile'], BUILD_LIMIT_MS)],
    ['build', () => deps.run('pnpm', ['build'], BUILD_LIMIT_MS)],
    ['restart', () => deps.run('sudo', ['systemctl', 'restart', 'faculdoug'])],
  ];
  for (const [name, step] of steps) {
    try {
      step();
    } catch {
      return name;
    }
  }
  return (await healthy(deps, healthUrl)) ? null : 'health';
}

/** Volta automática do design §2.1 item 8: grava o commit que falhou, com a volta ok ou não, e sai com 1. */
async function rollBack(
  deps: Deps,
  healthUrl: string,
  prev: string,
  failedSha: string,
  step: string,
): Promise<number> {
  const failed = await sequence(deps, healthUrl, 'reset', ['reset', '--hard', prev]);
  deps.writeState({ failedSha, step, at: new Date(deps.now()).toISOString(), inProgress: null });
  deps.log(
    failed === null
      ? `voltei para ${short(prev)}`
      : `A VOLTA FALHOU em ${failed}: o app pode estar fora do ar`,
  );
  return 1;
}

/** Um ciclo do design §2.1, itens 0 a 8. Devolve o código de saída. */
export async function runOnce(deps: Deps, { healthUrl }: Pick<Config, 'healthUrl'>): Promise<number> {
  const state = deps.readState();

  if (state?.inProgress) {
    const { target, prev } = state.inProgress;
    deps.log(`implantação de ${short(target)} interrompida, voltando para ${short(prev)}`);
    return rollBack(deps, healthUrl, prev, target, 'interrupted');
  }

  deps.git(['fetch', '--quiet', 'origin', 'main']);
  const target = deps.git(['rev-parse', 'origin/main']);
  const head = deps.git(['rev-parse', 'HEAD']);
  if (target === head) return 0;

  if (state?.failedSha === target) {
    deps.log(`o commit ${short(target)} falhou em ${state.step} em ${state.at}, nada foi feito`);
    return 1;
  }
  if (deps.git(['status', '--porcelain']) !== '') {
    deps.log('árvore com mudanças locais, nada foi implantado');
    return 1;
  }
  try {
    deps.git(['merge-base', '--is-ancestor', 'HEAD', target]);
  } catch {
    deps.log('a main não avança a partir do commit atual, nada foi implantado');
    return 1;
  }

  const ci = await ciOf(deps, repoFromRemote(deps.git(['remote', 'get-url', 'origin'])), target);
  if (ci === 'red') {
    deps.log(`CI vermelha em ${short(target)}, nada foi implantado`);
    return 0;
  }
  if (ci === 'pending') {
    deps.log(`esperando a CI de ${short(target)}`);
    return 0;
  }
  if (ci !== 'green') {
    deps.log(`API do GitHub indisponível (${ci.error}), tento de novo no próximo ciclo`);
    return 0;
  }

  const at = () => new Date(deps.now()).toISOString();
  deps.writeState({
    failedSha: state?.failedSha ?? null,
    step: state?.step ?? null,
    at: at(),
    inProgress: { target, prev: head },
  });
  const failed = await sequence(deps, healthUrl, 'merge', ['merge', '--ff-only', target]);
  if (failed === null) {
    deps.writeState({ failedSha: null, step: null, at: at(), inProgress: null });
    deps.log(`implantado ${short(target)}`);
    return 0;
  }
  deps.log(`falhou em ${failed} no ${short(target)}, voltando para ${short(head)}`);
  return rollBack(deps, healthUrl, head, target, failed);
}

async function request(url: string, headers: Headers, timeoutMs: number): Promise<HttpResult> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Corpo que não é JSON vale como inválido.
  }
  return { status: res.status, body };
}

const BUILD_NODE_OPTIONS = '--max-old-space-size=1536';

function realDeps({ dir, statePath }: Config): Deps {
  return {
    git: (args) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim(),
    run: (cmd, args, timeoutMs) => {
      // A VM tem 887 MB de RAM e o heap padrão do Node (~490 MB) não basta para o vite build: em 2026-12-18 ele estourou
      // e o deploy voltou. Com 1536 MB o build usa o swap quando precisa. NODE_OPTIONS vale só para os filhos.
      const env = { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || BUILD_NODE_OPTIONS };
      execFileSync(cmd, args, { cwd: dir, stdio: 'inherit', timeout: timeoutMs, env });
    },
    fetchJson: (url, headers) => request(url, headers, 30_000),
    health: (url, headers) => request(url, headers, HEALTH_INTERVAL_MS),
    readState: () => readStateFile(statePath),
    writeState: (state) => writeStateFile(statePath, state),
    log: (line) => console.log(line),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
  };
}

if (import.meta.main) {
  try {
    const config = resolveConfig(process.env);
    process.exitCode = await runOnce(realDeps(config), config);
  } catch (err) {
    // Só a mensagem: sem stack, sem ambiente.
    console.log(`falha inesperada: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
