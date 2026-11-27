import { AuthError, MoodleAjaxError, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { withThrottle } from '../http/throttle';
import type { HttpClient, HttpResponse } from '../http/types';
import type { SubmissionFormResponse, SubmitForGradingFormResponse } from '../api-types';
import { getSubmissionForm, getSubmitForGradingForm, submitFile, submitForGrading, type SubmissionFile, type SubmitFileOptions } from './submission';
import type { AssignView, MoodleSession } from './types';

export const MOODLE_DEFAULT_BASE_URL = 'https://moodle.unipampa.edu.br/moodle';

const SESSION_ERRORS = new Set(['servicerequireslogin', 'invalidsesskey', 'requireloginerror']);

export interface MoodleClientOptions {
  baseUrl?: string;
  userAgent?: string;
  /** Cliente HTTP próprio desta fonte. Padrão: fetch-client (20 s) com throttle de 400 ms. */
  http?: HttpClient;
}

export class MoodleClient {
  readonly baseUrl: string;
  readonly http: HttpClient;
  private session: MoodleSession | null = null;
  private credential: { username: string; password: string } | null = null;

  constructor({ baseUrl = MOODLE_DEFAULT_BASE_URL, userAgent = 'faculdoug', http }: MoodleClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.http = http ?? withThrottle(createFetchHttpClient({ userAgent }), { minIntervalMs: 400 });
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
    const sesskey = /"sesskey":"([^"]+)"/.exec(html)?.[1];
    const userId = /"userId":(\d+)/.exec(html)?.[1] ?? /data-userid="(\d+)"/.exec(html)?.[1];
    if (!sesskey || !userId) {
      const onLoginPage = new URL(res.url).pathname.endsWith('/login/index.php');
      if (onLoginPage && (html.includes('id="loginerrormessage"') || html.includes('alert-danger'))) {
        throw new AuthError('invalid_credentials');
      }
      throw new AuthError('login_unexpected');
    }
    this.session = { sesskey, userId: Number(userId) };
    this.credential = { username, password };
    return this.session;
  }

  async ajax<T>(methodname: string, args: Record<string, unknown>): Promise<T> {
    if (!this.session) throw new SessionExpired();
    const res = await this.http.send({
      method: 'POST',
      url: this.url(`/lib/ajax/service.php?sesskey=${encodeURIComponent(this.session.sesskey)}&info=${methodname}`),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ index: 0, methodname, args }]),
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.text());
    } catch {
      throw new SessionExpired();
    }
    const first = Array.isArray(parsed) ? (parsed[0] as AjaxResult<T> | undefined) : undefined;
    if (!first) throw new SessionExpired();
    if (first.error) {
      const code = first.exception?.errorcode ?? 'unknown';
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
    return res;
  }

  /** Em `SessionExpired`, faz login uma única vez com a credencial em memória e repete `fn` uma vez. */
  async withSession<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof SessionExpired) || !this.credential) throw err;
      await this.login(this.credential.username, this.credential.password);
      return fn();
    }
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
    this.credential = null;
  }
}

interface AjaxResult<T> {
  error: boolean;
  data?: T;
  exception?: { errorcode?: string };
}
