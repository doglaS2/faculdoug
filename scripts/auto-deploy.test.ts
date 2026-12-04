// D1.1 (change add-vps-auto-deploy, design §2 e §7): o ciclo de atualização automática da VPS, com dependências falsas.
// Nenhum teste chama o GitHub, o git, o pnpm ou o systemctl reais; o único subprocesso real é o carregamento com node.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { Deps, State } from '../deploy/vps/auto-deploy.ts';
import {
  readStateFile,
  repoFromRemote,
  resolveConfig,
  runOnce,
  writeStateFile,
} from '../deploy/vps/auto-deploy.ts';

const HEAD = 'a'.repeat(40);
const TARGET = 'b'.repeat(40);
const OTHER = 'c'.repeat(40);
const HEALTH_URL = 'http://127.0.0.1:4317/api/health';
const API = `https://api.github.com/repos/dono/faculdoug/commits/${TARGET}/check-runs?per_page=100`;
const START = Date.parse('2026-12-04T12:00:00.000Z');
const SECRET_BODY = 'corpo-secreto-da-api';

type Run = { name: string; status: string; conclusion: string | null };
const GREEN: Run[] = [
  { name: 'checks', status: 'completed', conclusion: 'success' },
  { name: 'source-branch', status: 'completed', conclusion: 'skipped' },
];

type Options = {
  head?: string;
  target?: string;
  state?: State | null;
  porcelain?: string;
  ancestor?: boolean;
  remote?: string;
  api?: { status: number; body: unknown } | 'network';
  /** Falha o comando `run` cuja linha é `line` na ocorrência `nth` (1 = primeira); sem `nth`, falha sempre. */
  fail?: { line: string; nth?: number }[];
  /** Resposta da saúde, recebendo quantos restarts já rodaram. */
  health?: (restarts: number) => { status: number; body: unknown };
};

function harness(opts: Options = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const written: State[] = [];
  const timeouts = new Map<string, number | undefined>();
  const healthHeaders: Record<string, string>[] = [];
  const apiHeaders: Record<string, string>[] = [];
  let clock = START;
  const counts = new Map<string, number>();
  const target = opts.target ?? TARGET;
  const deps: Deps = {
    git: (args) => {
      const line = args.join(' ');
      calls.push(`git ${line}`);
      if (line === 'fetch --quiet origin main') return '';
      if (line === 'rev-parse origin/main') return target;
      if (line === 'rev-parse HEAD') return opts.head ?? HEAD;
      if (line === 'status --porcelain') return opts.porcelain ?? '';
      if (line === `merge-base --is-ancestor HEAD ${target}`) {
        if (opts.ancestor === false) throw new Error('Command failed: git merge-base');
        return '';
      }
      if (line === 'remote get-url origin') return opts.remote ?? 'https://github.com/dono/faculdoug.git';
      throw new Error(`git inesperado: ${line}`);
    },
    run: (cmd, args, timeoutMs) => {
      const line = [cmd, ...args].join(' ');
      calls.push(`run ${line}`);
      timeouts.set(line, timeoutMs);
      const nth = (counts.get(line) ?? 0) + 1;
      counts.set(line, nth);
      if (opts.fail?.some((f) => f.line === line && (f.nth === undefined || f.nth === nth))) {
        throw new Error(`Command failed: ${line}`);
      }
    },
    fetchJson: async (url, headers) => {
      calls.push(`api ${url}`);
      apiHeaders.push(headers);
      const api = opts.api ?? { status: 200, body: { total_count: 2, check_runs: GREEN } };
      if (api === 'network') throw new TypeError('fetch failed');
      return api;
    },
    health: async (url, headers) => {
      calls.push(`health ${url}`);
      healthHeaders.push(headers);
      const restarts = calls.filter((c) => c === 'run sudo systemctl restart faculdoug').length;
      return (opts.health ?? (() => ({ status: 200, body: { ok: true, app: 'faculdoug', version: '1' } })))(
        restarts,
      );
    },
    readState: () => opts.state ?? null,
    writeState: (state) => {
      calls.push(`state ${state.inProgress ? 'inProgress' : 'done'}`);
      written.push(structuredClone(state));
    },
    log: (line) => logs.push(line),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  };
  const runs = () => calls.filter((c) => c.startsWith('run '));
  return {
    deps,
    calls,
    logs,
    written,
    timeouts,
    healthHeaders,
    apiHeaders,
    runs,
    elapsed: () => clock - START,
  };
}

const cycle = (h: ReturnType<typeof harness>) => runOnce(h.deps, { healthUrl: HEALTH_URL });

const DEPLOY = [
  `run git merge --ff-only ${TARGET}`,
  'run pnpm install --frozen-lockfile',
  'run pnpm build',
  'run sudo systemctl restart faculdoug',
];
const ROLLBACK = [
  `run git reset --hard ${HEAD}`,
  'run pnpm install --frozen-lockfile',
  'run pnpm build',
  'run sudo systemctl restart faculdoug',
];
const checksOf = (calls: string[]) => calls.filter((c) => c.startsWith('api '));

describe('runOnce: VM em dia', () => {
  it('só busca e lê os commits, sem log e com código 0', async () => {
    const h = harness({ target: HEAD });
    expect(await cycle(h)).toBe(0);
    expect(h.calls).toEqual([
      'git fetch --quiet origin main',
      'git rev-parse origin/main',
      'git rev-parse HEAD',
    ]);
    expect(h.logs).toEqual([]);
    expect(h.written).toEqual([]);
  });
});

describe('runOnce: commit que já falhou', () => {
  it('não consulta a API, loga a falha registrada e sai com código 1', async () => {
    const at = '2026-12-04T11:00:00.000Z';
    const h = harness({ state: { failedSha: TARGET, step: 'build', at, inProgress: null } });
    expect(await cycle(h)).toBe(1);
    expect(checksOf(h.calls)).toEqual([]);
    expect(h.runs()).toEqual([]);
    expect(h.logs).toEqual([`o commit bbbbbbb falhou em build em ${at}, nada foi feito`]);
    expect(h.written).toEqual([]);
  });

  it('com a main num commit novo, outro failedSha não impede a implantação', async () => {
    const h = harness({ state: { failedSha: OTHER, step: 'build', at: 'x', inProgress: null } });
    expect(await cycle(h)).toBe(0);
    expect(h.runs()).toEqual(DEPLOY);
  });
});

describe('runOnce: implantação interrompida', () => {
  const interrupted: State = {
    failedSha: null,
    step: null,
    at: 'x',
    inProgress: { target: TARGET, prev: HEAD },
  };

  it('volta para inProgress.prev antes de qualquer fetch, grava failedSha com o passo interrupted e sai com 1', async () => {
    const h = harness({ state: interrupted });
    expect(await cycle(h)).toBe(1);
    expect(h.calls.filter((c) => c.startsWith('git '))).toEqual([]);
    expect(h.runs()).toEqual(ROLLBACK);
    expect(h.calls.at(-2)).toBe(`health ${HEALTH_URL}`);
    expect(h.written.at(-1)).toEqual({
      failedSha: TARGET,
      step: 'interrupted',
      at: new Date(START).toISOString(),
      inProgress: null,
    });
    expect(h.logs).toEqual([
      'implantação de bbbbbbb interrompida, voltando para aaaaaaa',
      'voltei para aaaaaaa',
    ]);
  });

  it('com a volta falhando: log "A VOLTA FALHOU", failedSha com o passo interrupted e código 1', async () => {
    const h = harness({ state: interrupted, fail: [{ line: 'pnpm build' }] });
    expect(await cycle(h)).toBe(1);
    expect(h.runs()).toEqual(ROLLBACK.slice(0, 3));
    expect(h.written.at(-1)).toMatchObject({ failedSha: TARGET, step: 'interrupted', inProgress: null });
    expect(h.logs.at(-1)).toBe('A VOLTA FALHOU em build: o app pode estar fora do ar');
  });

  it('inProgress que sobrou de uma volta interrompida: o ciclo repete a volta para o mesmo prev', async () => {
    // A volta do primeiro ciclo morre no meio: o writeState final nunca acontece, e o inProgress continua no disco.
    let disk: State | null = interrupted;
    const first = harness({ state: interrupted, fail: [{ line: 'pnpm build' }] });
    first.deps.writeState = () => {
      throw new Error('morto pelo systemd');
    };
    await expect(cycle(first)).rejects.toThrow('morto pelo systemd');
    const second = harness({ state: disk });
    second.deps.writeState = (s) => {
      disk = s;
    };
    expect(await cycle(second)).toBe(1);
    expect(second.runs()).toEqual(ROLLBACK);
    expect(disk).toMatchObject({ failedSha: TARGET, step: 'interrupted', inProgress: null });
  });
});

describe('runOnce: inProgress no estado', () => {
  it('é gravado antes do merge --ff-only e removido no sucesso', async () => {
    const h = harness();
    expect(await cycle(h)).toBe(0);
    const merge = h.calls.indexOf(`run git merge --ff-only ${TARGET}`);
    expect(h.calls.indexOf('state inProgress')).toBe(merge - 1);
    expect(h.written[0]!.inProgress).toEqual({ target: TARGET, prev: HEAD });
    expect(h.written.at(-1)!.inProgress).toBeNull();
    expect(h.calls.at(-1)).toBe('state done');
  });

  it('é removido no fim da volta', async () => {
    const h = harness({ fail: [{ line: 'pnpm build', nth: 1 }] });
    expect(await cycle(h)).toBe(1);
    expect(h.written[0]!.inProgress).toEqual({ target: TARGET, prev: HEAD });
    expect(h.written.at(-1)!.inProgress).toBeNull();
    expect(h.calls.at(-1)).toBe('state done');
  });
});

describe('runOnce: nada é implantado', () => {
  it('árvore suja: código 1, nenhum comando de implantação', async () => {
    const h = harness({ porcelain: ' M apps/server/src/main.ts' });
    expect(await cycle(h)).toBe(1);
    expect(h.runs()).toEqual([]);
    expect(checksOf(h.calls)).toEqual([]);
    expect(h.logs).toEqual(['árvore com mudanças locais, nada foi implantado']);
  });

  it('main que não é fast-forward: código 1, nenhum comando de implantação', async () => {
    const h = harness({ ancestor: false });
    expect(await cycle(h)).toBe(1);
    expect(h.runs()).toEqual([]);
    expect(checksOf(h.calls)).toEqual([]);
    expect(h.logs).toEqual(['a main não avança a partir do commit atual, nada foi implantado']);
  });

  const zero = async (opts: Options, log: string) => {
    const h = harness(opts);
    expect(await cycle(h)).toBe(0);
    expect(h.runs()).toEqual([]);
    expect(h.written).toEqual([]);
    expect(h.logs).toEqual([log]);
    expect(h.logs.join('\n')).not.toContain(SECRET_BODY);
    return h;
  };
  const runs = (...list: Run[]) => ({
    api: { status: 200, body: { total_count: list.length, message: SECRET_BODY, check_runs: list } },
  });

  it('CI pendente sem o check run checks', async () => {
    await zero(
      runs({ name: 'source-branch', status: 'completed', conclusion: 'skipped' }),
      'esperando a CI de bbbbbbb',
    );
    await zero(runs(), 'esperando a CI de bbbbbbb');
  });

  it('CI pendente com um check run in_progress', async () => {
    await zero(
      runs(GREEN[0]!, { name: 'source-branch', status: 'in_progress', conclusion: null }),
      'esperando a CI de bbbbbbb',
    );
  });

  it.each(['failure', 'cancelled', 'timed_out'])('CI vermelha (%s)', async (conclusion) => {
    await zero(
      runs(GREEN[1]!, { name: 'checks', status: 'completed', conclusion }),
      'CI vermelha em bbbbbbb, nada foi implantado',
    );
  });

  it('CI vermelha vence pendente', async () => {
    await zero(
      runs(
        { name: 'checks', status: 'in_progress', conclusion: null },
        { name: 'outro', status: 'completed', conclusion: 'failure' },
      ),
      'CI vermelha em bbbbbbb, nada foi implantado',
    );
  });

  it('API com 403: código 0, sem o corpo da resposta no log', async () => {
    const h = await zero(
      { api: { status: 403, body: { message: SECRET_BODY } } },
      'API do GitHub indisponível (403), tento de novo no próximo ciclo',
    );
    expect(h.logs.join('\n')).not.toContain(SECRET_BODY);
  });

  it('API sem rede: código 0', async () => {
    await zero({ api: 'network' }, 'API do GitHub indisponível (rede), tento de novo no próximo ciclo');
  });

  it.each([
    null,
    SECRET_BODY,
    { check_runs: 'x' },
    { check_runs: [{ name: 'checks' }] },
    { check_runs: [null] },
  ])('API com corpo inválido (%j): código 0, sem o corpo no log', async (body) => {
    const h = await zero(
      { api: { status: 200, body } },
      'API do GitHub indisponível (resposta inválida), tento de novo no próximo ciclo',
    );
    expect(h.logs.join('\n')).not.toContain(SECRET_BODY);
  });

  it('remoto fora do GitHub encerra com erro, sem implantar', async () => {
    const h = harness({ remote: 'https://gitlab.com/dono/faculdoug.git' });
    await expect(cycle(h)).rejects.toThrow('o remoto origin não é do GitHub');
    expect(h.runs()).toEqual([]);
    expect(checksOf(h.calls)).toEqual([]);
  });
});

describe('runOnce: CI verde e implantação', () => {
  it('consulta a API do commit novo, sem token, com os headers do design', async () => {
    const h = harness();
    await cycle(h);
    expect(checksOf(h.calls)).toEqual([`api ${API}`]);
    expect(h.apiHeaders).toEqual([
      { Accept: 'application/vnd.github+json', 'User-Agent': 'faculdoug-auto-deploy' },
    ]);
  });

  it('CI verde com source-branch skipped (e neutral) implanta', async () => {
    const h = harness({
      api: {
        status: 200,
        body: { check_runs: [...GREEN, { name: 'outro', status: 'completed', conclusion: 'neutral' }] },
      },
    });
    expect(await cycle(h)).toBe(0);
    expect(h.runs()).toEqual(DEPLOY);
  });

  it('sucesso: a ordem exata dos comandos, saúde com X-Faculdoug: 1 e estado sem failedSha', async () => {
    const h = harness({ state: { failedSha: OTHER, step: 'health', at: 'x', inProgress: null } });
    expect(await cycle(h)).toBe(0);
    expect(h.calls).toEqual([
      'git fetch --quiet origin main',
      'git rev-parse origin/main',
      'git rev-parse HEAD',
      'git status --porcelain',
      `git merge-base --is-ancestor HEAD ${TARGET}`,
      'git remote get-url origin',
      `api ${API}`,
      'state inProgress',
      ...DEPLOY,
      `health ${HEALTH_URL}`,
      'state done',
    ]);
    expect(h.healthHeaders).toEqual([{ 'X-Faculdoug': '1' }]);
    // O inProgress entra sem apagar a falha anterior, que só sai quando a implantação termina bem.
    expect(h.written[0]).toEqual({
      failedSha: OTHER,
      step: 'health',
      at: new Date(START).toISOString(),
      inProgress: { target: TARGET, prev: HEAD },
    });
    expect(h.written.at(-1)).toEqual({
      failedSha: null,
      step: null,
      at: new Date(START).toISOString(),
      inProgress: null,
    });
    expect(h.logs).toEqual(['implantado bbbbbbb']);
  });

  it('install e build com limite de 10 min', async () => {
    const h = harness();
    await cycle(h);
    expect(h.timeouts.get('pnpm install --frozen-lockfile')).toBe(600_000);
    expect(h.timeouts.get('pnpm build')).toBe(600_000);
  });
});

describe('runOnce: volta automática', () => {
  it.each([
    ['install', 'pnpm install --frozen-lockfile', 2],
    ['build', 'pnpm build', 3],
    ['restart', 'sudo systemctl restart faculdoug', 4],
  ])('falha no %s: volta para prev, grava failedSha com o passo e sai com 1', async (step, line, ran) => {
    const h = harness({ fail: [{ line, nth: 1 }] });
    expect(await cycle(h)).toBe(1);
    expect(h.runs()).toEqual([...DEPLOY.slice(0, ran), ...ROLLBACK]);
    expect(h.calls.at(-2)).toBe(`health ${HEALTH_URL}`);
    expect(h.written.at(-1)).toEqual({
      failedSha: TARGET,
      step,
      at: new Date(START).toISOString(),
      inProgress: null,
    });
    expect(h.logs).toEqual([`falhou em ${step} no bbbbbbb, voltando para aaaaaaa`, 'voltei para aaaaaaa']);
  });

  it('falha no merge --ff-only: volta para prev com o passo merge', async () => {
    const h = harness({ fail: [{ line: `git merge --ff-only ${TARGET}` }] });
    expect(await cycle(h)).toBe(1);
    expect(h.runs()).toEqual([DEPLOY[0], ...ROLLBACK]);
    expect(h.written.at(-1)).toMatchObject({ failedSha: TARGET, step: 'merge' });
  });

  it('falha na saúde: volta para prev e grava failedSha com o passo health', async () => {
    const h = harness({
      health: (restarts) =>
        restarts === 1 ? { status: 503, body: null } : { status: 200, body: { ok: true } },
    });
    expect(await cycle(h)).toBe(1);
    expect(h.runs()).toEqual([...DEPLOY, ...ROLLBACK]);
    expect(h.written.at(-1)).toMatchObject({ failedSha: TARGET, step: 'health', inProgress: null });
    expect(h.logs).toEqual(['falhou em health no bbbbbbb, voltando para aaaaaaa', 'voltei para aaaaaaa']);
  });

  it.each([
    ['reset', `git reset --hard ${HEAD}`],
    ['build', 'pnpm build'],
  ])(
    'volta que também falha no %s: log "A VOLTA FALHOU", failedSha gravado e código 1',
    async (step, line) => {
      const h = harness({
        fail: [
          { line: 'pnpm build', nth: 1 },
          { line, nth: line === 'pnpm build' ? 2 : 1 },
        ],
      });
      expect(await cycle(h)).toBe(1);
      expect(h.logs.at(-1)).toBe(`A VOLTA FALHOU em ${step}: o app pode estar fora do ar`);
      expect(h.logs).not.toContain('voltei para aaaaaaa');
      expect(h.written.at(-1)).toMatchObject({ failedSha: TARGET, step: 'build', inProgress: null });
    },
  );

  it('volta com a saúde falhando: "A VOLTA FALHOU em health" e para', async () => {
    const h = harness({
      fail: [{ line: 'pnpm build', nth: 1 }],
      health: () => ({ status: 503, body: null }),
    });
    expect(await cycle(h)).toBe(1);
    expect(h.logs.at(-1)).toBe('A VOLTA FALHOU em health: o app pode estar fora do ar');
    expect(h.runs()).toEqual([...DEPLOY.slice(0, 3), ...ROLLBACK]);
  });
});

describe('runOnce: saúde', () => {
  it('200 sem ok: true não conta', async () => {
    const h = harness({
      health: (r) => (r === 1 ? { status: 200, body: { ok: false } } : { status: 200, body: { ok: true } }),
    });
    expect(await cycle(h)).toBe(1);
    expect(h.written.at(-1)).toMatchObject({ step: 'health' });
  });

  it('erro de rede na sonda não conta e não derruba o ciclo', async () => {
    const h = harness();
    let probes = 0;
    h.deps.health = async () => {
      probes++;
      if (probes < 3) throw new TypeError('fetch failed');
      return { status: 200, body: { ok: true } };
    };
    expect(await cycle(h)).toBe(0);
    expect(probes).toBe(3);
    expect(h.elapsed()).toBe(6_000);
  });

  it('consulta a cada 3 s e desiste depois de 90 s, com relógio falso', async () => {
    const h = harness({
      health: (r) => (r === 1 ? { status: 503, body: null } : { status: 200, body: { ok: true } }),
    });
    const probes: number[] = [];
    const inner = h.deps.health;
    h.deps.health = async (url, headers) => {
      probes.push(h.elapsed());
      return inner(url, headers);
    };
    await cycle(h);
    const deploy = probes.slice(0, -1);
    expect(deploy[0]).toBe(0);
    expect(deploy.every((t, i) => i === 0 || t - deploy[i - 1]! === 3_000)).toBe(true);
    expect(deploy.at(-1)).toBe(90_000);
    expect(deploy).toHaveLength(31);
  });

  it('saúde que chega a tempo: implanta', async () => {
    let probes = 0;
    const h = harness({
      health: () => (++probes === 30 ? { status: 200, body: { ok: true } } : { status: 502, body: null }),
    });
    expect(await cycle(h)).toBe(0);
    expect(h.elapsed()).toBe(87_000);
  });
});

describe('repoFromRemote', () => {
  it.each([
    ['git@github.com:dono/faculdoug.git', 'dono/faculdoug'],
    ['git@github.com:dono/faculdoug', 'dono/faculdoug'],
    ['https://github.com/dono/faculdoug.git', 'dono/faculdoug'],
    ['https://github.com/dono/faculdoug', 'dono/faculdoug'],
    ['https://github.com/um-dono/repo.com.ponto.git', 'um-dono/repo.com.ponto'],
  ])('%s', (remote, repo) => {
    expect(repoFromRemote(remote)).toBe(repo);
  });

  it.each([
    'https://gitlab.com/dono/faculdoug.git',
    'git@gitlab.com:dono/faculdoug.git',
    'https://github.com.evil.example/dono/faculdoug.git',
    'gitXgithub.com:dono/faculdoug.git',
    'https://github.com/dono/faculdoug/extra',
    'https://github.com/dono',
    '/opt/faculdoug-mirror',
  ])('%s: erro', (remote) => {
    expect(() => repoFromRemote(remote)).toThrow('o remoto origin não é do GitHub');
  });
});

describe('resolveConfig', () => {
  it('defaults do design §2', () => {
    expect(resolveConfig({ STATE_DIRECTORY: '/var/lib/faculdoug-deploy' })).toEqual({
      dir: '/opt/faculdoug',
      statePath: '/var/lib/faculdoug-deploy/state.json',
      healthUrl: 'http://127.0.0.1:4317/api/health',
    });
  });

  it('as três variáveis mandam', () => {
    expect(
      resolveConfig({
        STATE_DIRECTORY: '/var/lib/x',
        FACULDOUG_DEPLOY_DIR: '/srv/f',
        FACULDOUG_DEPLOY_STATE: '/tmp/s.json',
        FACULDOUG_HEALTH_URL: 'http://127.0.0.1:9999/api/health',
      }),
    ).toEqual({ dir: '/srv/f', statePath: '/tmp/s.json', healthUrl: 'http://127.0.0.1:9999/api/health' });
  });

  it('sem STATE_DIRECTORY nem FACULDOUG_DEPLOY_STATE: erro', () => {
    expect(() => resolveConfig({})).toThrow('FACULDOUG_DEPLOY_STATE');
  });
});

describe('estado em arquivo', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = mkdtempSync(join(tmpdir(), 'faculdoug-deploy-'));
    dirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('ausente vale como vazio', () => {
    expect(readStateFile(join(tmp(), 'state.json'))).toBeNull();
  });

  it.each([
    '{',
    '[]',
    'null',
    '"x"',
    '{"failedSha":1}',
    `{"at":"x","inProgress":{"target":"--upload-pack=x","prev":"${HEAD}"}}`,
    '{"at":"x","failedSha":"--upload-pack=x"}',
  ])('ilegível (%s) vale como vazio', (text) => {
    const path = join(tmp(), 'state.json');
    writeFileSync(path, text);
    expect(readStateFile(path)).toBeNull();
  });

  it('lê o que gravou, num temporário da mesma pasta trocado com rename', () => {
    const dir = tmp();
    const path = join(dir, 'state.json');
    const state: State = {
      failedSha: TARGET,
      step: 'build',
      at: '2026-12-04T12:00:00.000Z',
      inProgress: { target: TARGET, prev: HEAD },
    };
    const ops: string[] = [];
    writeStateFile(path, state, {
      writeFileSync: (file, data) => {
        ops.push(`write ${file}`);
        writeFileSync(file, data);
      },
      renameSync: (from, to) => {
        ops.push(`rename ${from} ${to}`);
        expect(existsSync(to)).toBe(false);
        writeFileSync(to, readFileSync(from));
        rmSync(from);
      },
    });
    expect(ops).toHaveLength(2);
    const temp = ops[0]!.slice('write '.length);
    expect(temp.startsWith(join(dir, 'state.json.'))).toBe(true);
    expect(ops[1]).toBe(`rename ${temp} ${path}`);
    expect(readStateFile(path)).toEqual(state);
    expect(readdirSync(dir)).toEqual(['state.json']);
  });

  // S1.4 (change add-server-status, design §6): o app, que roda como outro usuário, lê o estado.
  it('cria o temporário com mode: 0o644', () => {
    const modes: number[] = [];
    writeStateFile(join(tmp(), 'state.json'), { failedSha: null, step: null, at: 'a', inProgress: null }, {
      writeFileSync: (file, data, options) => {
        modes.push(options.mode);
        writeFileSync(file, data);
      },
      renameSync,
    });
    expect(modes).toEqual([0o644]);
  });

  it('com o fs real, troca o arquivo inteiro', () => {
    const path = join(tmp(), 'state.json');
    writeStateFile(path, { failedSha: null, step: null, at: 'a', inProgress: null });
    writeStateFile(path, { failedSha: TARGET, step: 'health', at: 'b', inProgress: null });
    expect(readStateFile(path)).toEqual({ failedSha: TARGET, step: 'health', at: 'b', inProgress: null });
  });
});

describe('node puro', () => {
  it('carrega com /usr/bin/node sem tsx e, sem git na pasta, sai com erro e sem stack de sintaxe', () => {
    const dir = mkdtempSync(join(tmpdir(), 'faculdoug-deploy-nogit-'));
    try {
      const script = fileURLToPath(new URL('../deploy/vps/auto-deploy.ts', import.meta.url));
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        FACULDOUG_DEPLOY_DIR: dir,
        FACULDOUG_DEPLOY_STATE: join(dir, 'state.json'),
        GIT_CEILING_DIRECTORIES: dir,
      };
      delete env.NODE_OPTIONS;
      const r = spawnSync(process.execPath, [script], { cwd: dir, env, encoding: 'utf8', timeout: 30_000 });
      expect(r.status).not.toBe(0);
      expect(r.status).not.toBeNull();
      expect(r.stdout).toContain('falha inesperada:');
      expect(r.stdout + r.stderr).not.toMatch(
        /SyntaxError|ERR_UNSUPPORTED|ERR_UNKNOWN_FILE_EXTENSION|\n\s+at /,
      );
      expect(existsSync(join(dir, 'state.json'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
