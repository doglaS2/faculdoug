import { AuthError, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { withThrottle } from '../http/throttle';
import type { HttpClient } from '../http/types';
import type { GuriPage } from './types';

export const GURI_DEFAULT_BASE_URL = 'https://guri.unipampa.edu.br/';
export const GURI_TIMEOUT_MS = 45000;

export interface GuriClientOptions {
  baseUrl?: string;
  userAgent?: string;
  /** Cliente HTTP próprio desta fonte. Padrão: fetch-client (45 s) com throttle de 400 ms. */
  http?: HttpClient;
}

/**
 * Sessão expirada: URL final em `/ptl/sistema/mensagemNaoLogado` ou HTML com o input `senha`.
 * Nunca pelo `<title>`: o painel e a página de não logado também se chamam "GURI - Login".
 */
export function isGuriSessionExpired(page: GuriPage): boolean {
  return page.url.includes('/ptl/sistema/mensagemNaoLogado') || /name=(['"])senha\1/.test(page.html);
}

export class GuriClient {
  readonly baseUrl: string;
  readonly http: HttpClient;
  private credential: { username: string; password: string } | null = null;

  constructor({ baseUrl = GURI_DEFAULT_BASE_URL, userAgent = 'faculdoug', http }: GuriClientOptions = {}) {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.http = http ?? withThrottle(createFetchHttpClient({ userAgent, timeoutMs: GURI_TIMEOUT_MS }), { minIntervalMs: 400 });
  }

  url(path: string): string {
    return this.baseUrl + path.replace(/^\/+/, '');
  }

  async login(username: string, password: string): Promise<void> {
    await this.http.clearCookies();
    await this.http.send({ method: 'GET', url: this.url('/') });
    const res = await this.http.send({
      method: 'POST',
      url: this.url('/ptl/sistema/login'),
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body: new URLSearchParams({ login: username, senha: password, captcha: '' }),
    });
    const body = res.text('iso-8859-1').trim();
    if (body.startsWith('Location:')) {
      const target = new URL(body.slice('Location:'.length).trim(), res.url).toString();
      await this.http.send({ method: 'GET', url: target });
      this.credential = { username, password };
      return;
    }
    if (body.toLowerCase().includes('captcha')) throw new AuthError('captcha_required');
    // GURI fora do ar (5xx ou resposta vazia) não é senha errada: não pausa a fonte, vira erro de rede.
    if (res.status >= 400 || body === '') throw new AuthError('login_unexpected');
    throw new AuthError('invalid_credentials');
  }

  private async fetchPage(path: string): Promise<GuriPage> {
    const res = await this.http.send({ method: 'GET', url: this.url(path) });
    return { url: res.url, html: res.text('iso-8859-1') };
  }

  /** GET de uma página; sessão expirada faz re-login uma vez e repete a chamada uma vez. */
  async page(path: string): Promise<GuriPage> {
    const first = await this.fetchPage(path);
    if (!isGuriSessionExpired(first)) return first;
    if (!this.credential) throw new SessionExpired();
    await this.login(this.credential.username, this.credential.password);
    const second = await this.fetchPage(path);
    if (isGuriSessionExpired(second)) throw new SessionExpired();
    return second;
  }

  /** Há login feito nesta instância? O cookie `PHPSESSID` é reaproveitado entre sincronizações. */
  get loggedIn(): boolean {
    return this.credential !== null;
  }

  forget(): void {
    this.credential = null;
  }
}
