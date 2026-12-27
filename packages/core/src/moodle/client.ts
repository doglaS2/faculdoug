import { AuthError, MoodleAjaxError, MoodleCourseDenied, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { withThrottle } from '../http/throttle';
import { HttpTransportError, type HttpClient, type HttpResponse } from '../http/types';
import type { SubmissionFormResponse, SubmitForGradingFormResponse } from '../api-types';
import { getSubmissionForm, getSubmitForGradingForm, submitFile, submitForGrading, type SubmissionFile, type SubmitFileOptions } from './submission';
import type { AssignView, MoodleSession } from './types';

export const MOODLE_DEFAULT_BASE_URL = 'https://moodle.unipampa.edu.br/moodle';

const SESSION_ERRORS = new Set(['servicerequireslogin', 'invalidsesskey', 'requireloginerror']);

/** Quantas requisições recentes o cliente guarda para diagnosticar uma sessão perdida. */
const TRAIL_SIZE = 6;

/**
 * Uma requisição recente ao Moodle, para o log de sessão perdida. Guarda só o caminho, o `info` do AJAX (nome do
 * método), o status, o caminho onde o redirect terminou e o código de erro do Moodle na página: nunca query, sesskey,
 * cookie nem corpo.
 */
export interface MoodleRequestTrace {
  /** Segundos Unix do fim da requisição. */
  at: number;
  target: string;
  status: number;
  /** Caminho final quando o redirect levou a outro lugar; `null` quando terminou no próprio alvo. */
  landed: string | null;
  /** `errorcode` da resposta AJAX, ou código de erro da página HTML (`/error/moodle/<código>`, `errorbox`); `null` sem erro. */
  moodleError: string | null;
}

const cap = (value: string): string => value.slice(0, 120);

function moodleErrorIn(res: HttpResponse): string | null {
  const type = res.headers['content-type'] ?? '';
  if (type.includes('json')) {
    try {
      const code: unknown = (JSON.parse(res.text()) as AjaxResult<unknown>[] | null)?.[0]?.exception?.errorcode;
      return typeof code === 'string' ? cap(code) : null;
    } catch {
      return null;
    }
  }
  if (!type.includes('text/html')) return null;
  const html = res.text();
  const code = /\/error\/moodle\/([a-z0-9_]{1,40})/.exec(html)?.[1];
  if (code) return code;
  return html.includes('errorbox') ? 'errorbox' : null;
}

function traceOf(url: string, res: HttpResponse): MoodleRequestTrace {
  const req = new URL(url);
  const info = req.searchParams.get('info');
  const landed = new URL(res.url).pathname;
  return {
    at: Math.floor(Date.now() / 1000),
    target: cap(info ? `${req.pathname}#${info}` : req.pathname),
    status: res.status,
    landed: landed === req.pathname ? null : cap(landed),
    moodleError: moodleErrorIn(res),
  };
}

export interface MoodleClientOptions {
  baseUrl?: string;
  userAgent?: string;
  /** Cliente HTTP próprio desta fonte. Padrão: fetch-client (20 s) com throttle de 400 ms. */
  http?: HttpClient;
}

/** Sessão a partir do HTML de uma página logada (dashboard ou /my/). `null` se faltar sesskey ou userId. */
export function parseMoodleSession(html: string): MoodleSession | null {
  const sesskey = /"sesskey":"([^"]+)"/.exec(html)?.[1];
  const userId = /"userId":(\d+)/.exec(html)?.[1] ?? /data-userid="(\d+)"/.exec(html)?.[1];
  return sesskey && userId ? { sesskey, userId: Number(userId) } : null;
}

export class MoodleClient {
  readonly baseUrl: string;
  readonly http: HttpClient;
  private session: MoodleSession | null = null;
  private requests = 0;
  private trail: MoodleRequestTrace[] = [];

  constructor({ baseUrl = MOODLE_DEFAULT_BASE_URL, userAgent = 'faculdoug', http }: MoodleClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    const base = http ?? withThrottle(createFetchHttpClient({ userAgent, redirects: 'same-origin' }), { minIntervalMs: 400 });
    // Toda chamada passa por `http.send` (login, restore, ajax, page, logout e entrega): conta 1 por chamada,
    // com o redirecionamento seguido dentro dela (add-task-board §4.3).
    this.http = {
      send: async (req) => {
        this.requests++;
        const res = await base.send(req);
        this.trail.push(traceOf(req.url, res));
        if (this.trail.length > TRAIL_SIZE) this.trail.shift();
        return res;
      },
      clearCookies: () => base.clearCookies(),
      exportCookies: () => base.exportCookies(),
      importCookies: (serialized) => base.importCookies(serialized),
    };
  }

  /** As últimas requisições deste cliente, da mais antiga para a mais nova (ver `MoodleRequestTrace`). */
  get recentRequests(): MoodleRequestTrace[] {
    return [...this.trail];
  }

  /** Requisições lógicas feitas por este cliente desde a criação. */
  get requestCount(): number {
    return this.requests;
  }

  get currentSession(): MoodleSession | null {
    return this.session;
  }

  url(path: string): string {
    return `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  async login(username: string, password: string): Promise<MoodleSession> {
    this.session = null;
    await this.http.clearCookies();
    const page = await this.http.send({ method: 'GET', url: this.url('/login/index.php') });
    const logintoken = /name="logintoken" value="([^"]*)"/.exec(page.text())?.[1];
    if (logintoken === undefined) throw new AuthError('login_unexpected');

    const res = await this.http.send({
      method: 'POST',
      url: this.url('/login/index.php'),
      body: new URLSearchParams({ username, password, logintoken, anchor: '' }),
    });
    const html = res.text();
    const session = parseMoodleSession(html);
    if (!session) {
      const onLoginPage = new URL(res.url).pathname.endsWith('/login/index.php');
      if (onLoginPage && (html.includes('id="loginerrormessage"') || html.includes('alert-danger'))) {
        throw new AuthError('invalid_credentials');
      }
      throw new AuthError('login_unexpected');
    }
    this.session = session;
    return this.session;
  }

  /** Recupera a sessão só com os cookies: GET /my/. */
  async restore(): Promise<MoodleSession> {
    this.session = null;
    const res = await this.http.send({ method: 'GET', url: this.url('/my/') });
    if (new URL(res.url).pathname.endsWith('/login/index.php')) throw new SessionExpired();
    if (res.status >= 400) throw new HttpTransportError('network', `moodle_restore_${res.status}`);
    const session = parseMoodleSession(res.text());
    if (!session) throw new SessionExpired();
    this.session = session;
    return session;
  }

  async ajax<T>(methodname: string, args: Record<string, unknown>): Promise<T> {
    if (!this.session) throw new SessionExpired();
    const res = await this.http.send({
      method: 'POST',
      url: this.url(`/lib/ajax/service.php?sesskey=${encodeURIComponent(this.session.sesskey)}&info=${methodname}`),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ index: 0, methodname, args }]),
    });
    if (res.status >= 500) throw new HttpTransportError('network', `moodle_ajax_${res.status}`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.text());
    } catch {
      throw new HttpTransportError('network', 'moodle_ajax_not_json');
    }
    const first = Array.isArray(parsed) ? (parsed[0] as AjaxResult<T> | undefined) : undefined;
    if (!first) throw new HttpTransportError('network', 'moodle_ajax_empty');
    if (first.error) {
      const code = first.exception?.errorcode ?? 'unknown';
      // Com `courseid`, `requireloginerror` vem do `require_login` da cadeira: a sessão segue viva.
      if (code === 'requireloginerror' && typeof args.courseid === 'number') throw new MoodleCourseDenied(args.courseid);
      if (SESSION_ERRORS.has(code)) throw new SessionExpired();
      throw new MoodleAjaxError(code);
    }
    return first.data as T;
  }

  /** GET de uma página HTML do Moodle. Volta à tela de login = `SessionExpired`. */
  async page(path: string): Promise<HttpResponse> {
    if (!this.session) throw new SessionExpired();
    const res = await this.http.send({ method: 'GET', url: this.url(path) });
    if (new URL(res.url).pathname.endsWith('/login/index.php')) throw new SessionExpired();
    if (res.status >= 500) throw new HttpTransportError('network', `moodle_page_${res.status}`);
    return res;
  }

  /** Em `SessionExpired`, restaura a sessão pelos cookies uma vez e repete `fn` uma vez. Nunca faz login. */
  async withSession<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof SessionExpired)) throw err;
      await this.restore();
      return fn();
    }
  }

  /** Encerra a sessão no Moodle (melhor esforço) e limpa os cookies. */
  async logout(): Promise<void> {
    try {
      if (!this.session) await this.restore();
      if (this.session) {
        await this.http.send({ method: 'GET', url: this.url(`/login/logout.php?sesskey=${encodeURIComponent(this.session.sesskey)}`) });
      }
    } catch {
      // sessão já inexistente ou rede fora: nada a encerrar
    }
    this.session = null;
    await this.http.clearCookies();
  }

  /** Formulário de entrega e página de status, só leitura (design.md §12). */
  getSubmissionForm(cmid: number): Promise<SubmissionFormResponse> {
    return getSubmissionForm(this, cmid);
  }

  /** Passos 1 a 5 de §12: valida, remove quando preciso, envia, salva e confere na releitura. */
  submitFile(cmid: number, file: SubmissionFile, opts: SubmitFileOptions): Promise<AssignView> {
    return submitFile(this, cmid, file, opts);
  }

  /** Passo 6 de §12: declaração do formulário de confirmação, só leitura. */
  getSubmitForGradingForm(cmid: number): Promise<SubmitForGradingFormResponse> {
    return getSubmitForGradingForm(this, cmid);
  }

  /** Passo 7 de §12: envio para avaliação. */
  submitForGrading(cmid: number, opts: { acceptStatement: boolean }): Promise<AssignView> {
    return submitForGrading(this, cmid, opts);
  }

  forget(): void {
    this.session = null;
  }
}

interface AjaxResult<T> {
  error: boolean;
  data?: T;
  exception?: { errorcode?: string };
}
