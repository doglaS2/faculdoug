// Helper E2E: dirige o agent-browser (Chromium headless) dentro do WSL no Windows, ou nativo
// no Linux (design.md §10.1). Sem Playwright no repositório.
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const isWin = process.platform === 'win32';

export const APP_URL = 'http://127.0.0.1:4317';
export const MOCK_URL = 'http://127.0.0.1:4400';
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

let resolved: Promise<string> | undefined;

function lastLine(out: string): string {
  return (
    out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .at(-1) ?? ''
  );
}

/** Caminho absoluto do agent-browser (resolvido uma vez por execução). */
export function resolveAgentBrowser(): Promise<string> {
  resolved ??= (async () => {
    const { stdout } = isWin
      ? await run('wsl.exe', ['-e', 'bash', '-lc', 'command -v agent-browser'])
      : await run('bash', ['-lc', 'command -v agent-browser']);
    const path = lastLine(stdout);
    if (!path) throw new Error('agent-browser não encontrado');
    return path;
  })();
  return resolved;
}

/** Executa o binário com os argumentos em array, sem montar string de shell. */
export async function execAgentBrowser(args: string[], timeoutMs = 90000): Promise<{ stdout: string; code: number }> {
  const bin = await resolveAgentBrowser();
  const [cmd, cmdArgs] = isWin ? ['wsl.exe', ['-e', 'bash', '-lc', '"$0" "$@"', bin, ...args]] : [bin, args];
  try {
    const { stdout } = await run(cmd, cmdArgs, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
    return { stdout, code: 0 };
  } catch (err) {
    const e = err as { stdout?: string; code?: number };
    return { stdout: e.stdout ?? '', code: typeof e.code === 'number' ? e.code : 1 };
  }
}

function sessionName(): string {
  const testPath = expectState().testPath ?? 'spec';
  return `e2e-${basename(testPath).replace(/\.spec\.ts$/, '')}`;
}

function expectState(): { testPath?: string } {
  const g = globalThis as { expect?: { getState(): { testPath?: string } } };
  return g.expect?.getState() ?? {};
}

/** `agent-browser --json --session e2e-<spec> …args`; lança erro se `success` for `false`. */
export async function ab(args: string[]): Promise<unknown> {
  const { stdout } = await execAgentBrowser(['--json', '--session', sessionName(), ...args]);
  let parsed: { success?: boolean; data?: unknown; error?: string | null };
  try {
    parsed = JSON.parse(lastLine(stdout)) as typeof parsed;
  } catch {
    throw new Error(`agent-browser ${args[0] ?? ''}: saída inesperada: ${stdout.slice(0, 500)}`);
  }
  if (!parsed.success) throw new Error(`agent-browser ${args.join(' ')}: ${parsed.error ?? 'falhou'}`);
  return parsed.data;
}

const data = async <T>(args: string[]) => (await ab(args)) as T;

/** Converte `C:\…` para `/mnt/c/…` no Windows; no Linux, passa sem conversão. */
export async function toBrowserPath(path: string): Promise<string> {
  if (!isWin) return path;
  const { stdout } = await run('wsl.exe', ['-e', 'wslpath', '-a', path]);
  return lastLine(stdout);
}

export const open = (path: string) => ab(['open', `${APP_URL}${path}`]);
export const click = (sel: string) => ab(['click', sel]);
export const fill = (sel: string, value: string) => ab(['fill', sel, value]);
export const press = (key: string) => ab(['press', key]);
export const focus = (sel: string) => ab(['focus', sel]);
export const drag = (src: string, dst: string) => ab(['drag', src, dst]);
export const reload = () => ab(['reload']);
/** Espera um seletor aparecer (ou um tempo em ms). */
export const wait = (selOrMs: string | number) => ab(['wait', String(selOrMs)]);
export const close = () => ab(['close']);
export async function upload(sel: string, ...files: string[]) {
  return ab(['upload', sel, ...(await Promise.all(files.map(toBrowserPath)))]);
}
export const text = async (sel: string) => (await data<{ text: string }>(['get', 'text', sel])).text;
export const count = async (sel: string) => (await data<{ count: number }>(['get', 'count', sel])).count;
export const attr = async (sel: string, name: string) =>
  (await data<{ value: string | null }>(['get', 'attr', sel, name])).value;
export const styles = async (sel: string) =>
  (await data<{ elements: { styles: Record<string, string | null> }[] }>(['get', 'styles', sel])).elements;
export const evalJs = async <T = unknown>(js: string) => (await data<{ result: T }>(['eval', js])).result;
export const theme = (t: 'light' | 'dark') => ab(['set', 'media', t]);
export const reducedMotion = () => ab(['set', 'media', 'light', 'reduced-motion']);
export const viewport = (w: number, h: number) => ab(['set', 'viewport', String(w), String(h)]);
/** Violação esperada: a CSP do srcdoc do leitor de e-mail bloqueia imagem remota antes de "Mostrar imagens". */
export const MAIL_SRCDOC_IMAGE_BLOCK = 'violates the following Content Security Policy directive: "img-src data: cid:".';
/** Limpa o console da sessão; as violações de CSP contam a partir daqui. */
export const watchCsp = () => ab(['console', '--clear']);
/** Violações de CSP no console da sessão desde o último watchCsp(), sem a violação esperada do leitor de e-mail. */
export async function cspViolations(): Promise<string[]> {
  const { messages } = await data<{ messages: { text: string; type: string }[] }>(['console']);
  return messages.map((m) => m.text).filter((t) => t.includes('Content Security Policy') && !t.includes(MAIL_SRCDOC_IMAGE_BLOCK));
}

export async function opacityOf(sel: string): Promise<number> {
  return Number(await evalJs<string>(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).opacity`));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function dragBy(sel: string, dx: number, dy: number): Promise<void> {
  const { box } = await data<{ box: { x: number; y: number; width: number; height: number } }>(['get', 'box', sel]);
  // O agent-browser só aceita coordenada inteira em `mouse move`; a caixa de um elemento girado é fracionária.
  const cx = Math.round(box.x + box.width / 2);
  const cy = Math.round(box.y + box.height / 2);
  await ab(['mouse', 'move', String(cx), String(cy)]);
  await ab(['mouse', 'down']);
  for (let i = 1; i <= 10; i++) {
    await ab(['mouse', 'move', String(cx + (dx * i) / 10), String(cy + (dy * i) / 10)]);
  }
  await ab(['mouse', 'up']);
  await sleep(300);
}

const SETTLE_PROBE =
  'JSON.stringify([scrollY, ...(window.ScrollTrigger ? ScrollTrigger.getAll().map(t => (t.animation ? t.animation.progress() : t.progress).toFixed(3)) : [])])';

export async function scrollTo(y: number): Promise<void> {
  await evalJs(`window.__lenis ? window.__lenis.scrollTo(${y}, { immediate: true }) : window.scrollTo(0, ${y})`);
  await evalJs('window.ScrollTrigger && window.ScrollTrigger.update()');
  const hasTrigger = await evalJs<boolean>('!!window.ScrollTrigger');
  const start = Date.now();
  let last = '';
  let same = 0;
  while (Date.now() - start < 5000) {
    const v = await evalJs<string>(SETTLE_PROBE);
    same = v === last ? same + 1 : 1;
    last = v;
    if (same >= 3 && (!hasTrigger || Date.now() - start >= 1000)) return;
    await sleep(100);
  }
  throw new Error('scroll não assentou');
}

export async function scrollSection(name: 'swarm' | 'preview', fraction: number): Promise<void> {
  const factor = name === 'swarm' ? 3 : 1.5;
  const y = await evalJs<number>(
    `(() => { const el = document.querySelector('[data-scroll-section="${name}"]'); const top = (el.closest('.pin-spacer') ?? el).getBoundingClientRect().top + scrollY; return top + ${fraction} * ${factor} * innerHeight; })()`,
  );
  await scrollTo(y);
}

function phaseDir(): string {
  const phase = process.env.FACULDOUG_PHASE;
  if (!phase) throw new Error('FACULDOUG_PHASE não definido');
  return join(REPO_ROOT, '.e2e-screenshots', `fase-${phase}`);
}

/**
 * Salva `.e2e-screenshots/fase-<n>/<name>-{light,dark}.png` (fora do git). Devolve os caminhos gravados.
 * `settleMs` espera animações de entrada (ex.: SplitText do login) antes de cada captura.
 */
export async function snap(name: string, { settleMs = 0 }: { settleMs?: number } = {}): Promise<string[]> {
  const dir = phaseDir();
  mkdirSync(dir, { recursive: true });
  const saved: string[] = [];
  for (const t of ['light', 'dark'] as const) {
    await theme(t);
    await reload();
    await evalJs('document.fonts.ready.then(() => true)');
    if (settleMs > 0) await sleep(settleMs);
    const file = join(dir, `${name}-${t}.png`);
    await ab(['screenshot', await toBrowserPath(file)]);
    saved.push(file);
  }
  return saved;
}

/**
 * axe sem violações serious/critical (design.md §10.1). Com `skipContrast`, a regra `color-contrast` fica desligada:
 * só nas rotas portadas dos designs (§13.4 "Contraste"). Com `include`, o axe roda só dentro do seletor (ex.: as
 * partes novas de uma tela portada, que rodam com contraste ligado).
 */
export async function axe(opts: { skipContrast?: boolean; include?: string } = {}): Promise<void> {
  await evalJs(
    `window.axe ? true : new Promise((res, rej) => { const s = document.createElement('script'); s.src = '${APP_URL}/__axe.js'; s.onload = () => res(true); s.onerror = () => rej(new Error('axe não carregou')); document.head.appendChild(s); })`,
  );
  const ids = await evalJs<string[]>(
    `axe.run(${[opts.include ? `{ include: [${JSON.stringify(opts.include)}] }` : null, opts.skipContrast ? "{ rules: { 'color-contrast': { enabled: false } } }" : null].filter(Boolean).join(', ')}).then(r => r.violations.filter(v => ['serious','critical'].includes(v.impact)).map(v => v.id + ' em ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')))`,
  );
  if (ids.length > 0) throw new Error(`axe: violações serious/critical: ${ids.join(', ')}`);
}

export async function record(path: string, fn: () => Promise<void>): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  await ab(['record', 'start', await toBrowserPath(path)]);
  try {
    await fn();
  } finally {
    await ab(['record', 'stop']);
  }
}

/** Screenshot da página como está (sem trocar tema nem recarregar), em `.e2e-screenshots/fase-<n>/<file>`. */
export async function shot(file: string): Promise<string> {
  const dir = phaseDir();
  mkdirSync(dir, { recursive: true });
  const path = join(dir, file);
  await evalJs('document.fonts.ready.then(() => true)');
  await ab(['screenshot', await toBrowserPath(path)]);
  return path;
}

/** Diretório dos artefatos da fase (screenshots e vídeo). */
export const phaseArtifactsDir = (): string => phaseDir();
