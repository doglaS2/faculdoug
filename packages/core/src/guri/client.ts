import { AuthError, SessionExpired } from '../errors';
import { createFetchHttpClient } from '../http/fetch-client';
import { withThrottle } from '../http/throttle';
import { HttpTransportError, type HttpClient, type HttpRequest } from '../http/types';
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
  hasSession = false;

  constructor({ baseUrl = GURI_DEFAULT_BASE_URL, userAgent = 'faculdoug', http }: GuriClientOptions = {}) {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.http = http ?? withThrottle(createFetchHttpClient({ userAgent, timeoutMs: GURI_TIMEOUT_MS, redirects: 'same-origin' }), { minIntervalMs: 400 });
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
      this.hasSession = true;
      return;
    }
    if (body.toLowerCase().includes('captcha')) throw new AuthError('captcha_required');
    // GURI fora do ar (5xx ou resposta vazia) não é senha errada: não pausa a fonte, vira erro de rede.
    if (res.status >= 400 || body === '') throw new AuthError('login_unexpected');
    throw new AuthError('invalid_credentials');
  }

  /** Sessão expirada marca `hasSession = false` e lança `SessionExpired`. Nunca faz login. */
  private async withSessionCheck(request: () => HttpRequest): Promise<GuriPage> {
    const res = await this.http.send(request());
    if (res.status >= 500) throw new HttpTransportError('network', `guri_${res.status}`);
    const page = { url: res.url, html: res.text('iso-8859-1') };
    if (isGuriSessionExpired(page)) {
      this.hasSession = false;
      throw new SessionExpired();
    }
    return page;
  }

  /** GET de uma página do GURI. */
  page(path: string): Promise<GuriPage> {
    return this.withSessionCheck(() => ({ method: 'GET', url: this.url(path) }));
  }

  /**
   * POST AJAX de formulário multipart. O corpo vem da fábrica `form`.
   */
  postForm(path: string, form: () => FormData): Promise<GuriPage> {
    return this.withSessionCheck(() => ({ method: 'POST', url: this.url(path), headers: { 'X-Requested-With': 'XMLHttpRequest' }, body: form() }));
  }

  /**
   * GET numa URL absoluta. Só para URL já validada pelo chamador. `timeoutMs`
   * substitui o prazo padrão do cliente só nesta chamada.
   */
  pageAt(url: string, timeoutMs?: number): Promise<GuriPage> {
    return this.withSessionCheck(() => (timeoutMs === undefined ? { method: 'GET', url } : { method: 'GET', url, timeoutMs }));
  }

  /** Restaura os cookies salvos. A validade é conferida na primeira página. */
  async restore(serialized: string): Promise<void> {
    await this.http.importCookies(serialized);
    this.hasSession = true;
  }

  /** Encerra a sessão no GURI (melhor esforço) e limpa os cookies. */
  async logout(): Promise<void> {
    try {
      await this.http.send({ method: 'GET', url: this.url('/ptl/sistema/logout') });
    } catch {
      // rede fora: nada a fazer
    }
    this.hasSession = false;
    await this.http.clearCookies();
  }

  forget(): void {
    this.hasSession = false;
  }
}
