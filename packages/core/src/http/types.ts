export interface HttpRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  url: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams | FormData | Uint8Array<ArrayBuffer>;
  timeoutMs?: number;
  /**
   * `'follow'` (padrão) segue os redirects como sempre; `'error'` lança `HttpTransportError('unexpected_redirect')`
   * em qualquer status de redirect com `location`, sem segui-lo (download da foto, improve-chat-people §2).
   */
  redirect?: 'follow' | 'error';
}

export interface HttpResponse {
  status: number;
  url: string;
  headers: Record<string, string>;
  bytes: Uint8Array;
  text(encoding?: 'utf-8' | 'iso-8859-1'): string;
}

export interface HttpClient {
  send(req: HttpRequest): Promise<HttpResponse>;
  clearCookies(): Promise<void>;
  /** Cookies do jar no formato compacto da seção 2.2, como string JSON. */
  exportCookies(): Promise<string>;
  /** Substitui o jar pelo de `serialized`. JSON inválido lança `SessionExpired`. */
  importCookies(serialized: string): Promise<void>;
}

/** Erro de transporte (rede ou timeout). Erros HTTP (4xx/5xx) não lançam: chegam como resposta. */
export class HttpTransportError extends Error {
  constructor(
    readonly kind: 'network' | 'timeout' | 'too_many_redirects' | 'unexpected_redirect',
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'HttpTransportError';
  }
}

export function userAgentFor(version: string): string {
  return `faculdoug/${version} (+aplicação local de aluno)`;
}
