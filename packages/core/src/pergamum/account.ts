// Meu Pergamum, a conta do aluno (design §16.2 da change add-push-notifications): login com matrícula e senha,
// refresh rotativo, empréstimos e renovação. Separado do cliente público de acervo (client.ts). Nunca guarda nada:
// quem chama decide o que vai para o cofre (só o refresh token).
import { ParseError } from '../errors';
import type { HttpClient, HttpResponse } from '../http/types';

/** 400 ou 401 no login ou no refresh: a credencial ou o refresh token foram recusados. */
export class PergamumAuthError extends Error {
  constructor(readonly status: number) {
    super(`pergamum_auth_${status}`);
    this.name = 'PergamumAuthError';
  }
}

/** Qualquer outro status inesperado (5xx, 4xx fora do login) ou resposta de token sem os campos. */
export class PergamumApiError extends Error {
  constructor(readonly status: number) {
    super(`pergamum_api_${status}`);
    this.name = 'PergamumApiError';
  }
}

export interface PergamumTokens {
  accessToken: string;
  refreshToken: string;
}

export interface PergamumLoan {
  codExemplar: string;
  codBibliotecaExemplar: string;
  title: string;
  kind: string;
  library: string;
  /** `AAAA-MM-DD`. */
  dueDate: string;
  renewals: number;
  renewalsAllowed: number;
  reserved: boolean;
}

export interface PergamumLoanKey {
  codExemplar: string;
  codBibliotecaExemplar: string;
}

export interface PergamumRenewResult {
  codExemplar: string;
  ok: boolean;
  message: string;
}

export interface PergamumAccountClientOptions {
  /** HTTP próprio, sem cookie e com throttle (montado pelo servidor). */
  http: HttpClient;
  baseUrl: string;
}

const RENEW_MESSAGE_MAX = 200;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function json(res: HttpResponse): unknown {
  try {
    return JSON.parse(res.text());
  } catch {
    return undefined;
  }
}

/** Texto não vazio, ou número inteiro como texto. */
function code(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'number' && Number.isInteger(v)) return String(v);
  return null;
}

function count(v: unknown): number {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : 0;
}

function flag(v: unknown): boolean {
  return (
    v === true ||
    v === 1 ||
    (typeof v === 'string' && ['s', 'sim', 'true', '1'].includes(v.trim().toLowerCase()))
  );
}

/** `dd/MM/yyyy` válido no calendário para `yyyy-MM-dd`; senão `null`. */
function isoDate(v: unknown): string | null {
  const m = typeof v === 'string' ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.trim()) : null;
  if (!m) return null;
  const [, d, mo, y] = m as unknown as [string, string, string, string];
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  const iso = `${y}-${mo}-${d}`;
  return date.toISOString().slice(0, 10) === iso ? iso : null;
}

export class PergamumAccountClient {
  private readonly http: HttpClient;
  private readonly baseUrl: string;

  constructor(opts: PergamumAccountClientOptions) {
    this.http = opts.http;
    this.baseUrl = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;
  }

  login(username: string, password: string): Promise<PergamumTokens> {
    return this.token({ username, password });
  }

  refresh(refreshToken: string): Promise<PergamumTokens> {
    return this.token({ grant_type: 'refresh_token', scope: '', refresh_token: refreshToken });
  }

  async loans(accessToken: string): Promise<PergamumLoan[]> {
    const res = await this.http.send({
      method: 'GET',
      url: `${this.baseUrl}api/emprestimo/titulos-pendentes?showDetails=0`,
      headers: { accept: 'application/json', authorization: `Bearer ${accessToken}` },
      redirect: 'error',
    });
    if (res.status !== 200) throw new PergamumApiError(res.status);
    const body = json(res);
    if (!isObject(body) || !Array.isArray(body.titulos)) throw new ParseError('pergamum_loans');
    const allowed = count(body.numRenovacoesPermitidas);
    return (body.titulos as unknown[]).map((raw) => {
      if (!isObject(raw)) throw new ParseError('pergamum_loans');
      const codExemplar = code(raw.codExemplar);
      const codBibliotecaExemplar = code(raw.codBibliotecaExemplar);
      const dueDate = isoDate(raw.dataDevolucaoPrevista);
      if (codExemplar === null || codBibliotecaExemplar === null || dueDate === null)
        throw new ParseError('pergamum_loans');
      return {
        codExemplar,
        codBibliotecaExemplar,
        title: typeof raw.descricao === 'string' ? raw.descricao : '',
        kind: typeof raw.tipoObra === 'string' ? raw.tipoObra : '',
        library: typeof raw.descBiblioteca === 'string' ? raw.descBiblioteca : '',
        dueDate,
        renewals: count(raw.qtdeRenovacoes),
        renewalsAllowed: allowed,
        reserved: flag(raw.reservado),
      };
    });
  }

  /** Uma chamada de renovação com os itens. Só a rota de renovação, a pedido do aluno, chama isto. */
  async renew(accessToken: string, items: PergamumLoanKey[]): Promise<PergamumRenewResult[]> {
    const res = await this.http.send({
      method: 'POST',
      url: `${this.baseUrl}api/emprestimo/renovacao`,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(
        items.map(({ codExemplar, codBibliotecaExemplar }) => ({ codExemplar, codBibliotecaExemplar })),
      ),
      redirect: 'error',
    });
    if (res.status !== 200) throw new PergamumApiError(res.status);
    const body = json(res);
    if (!Array.isArray(body)) throw new ParseError('pergamum_renew');
    return (body as unknown[]).map((raw) => {
      if (!isObject(raw)) throw new ParseError('pergamum_renew');
      return {
        codExemplar: code(raw.exemplar) ?? '',
        ok: raw.sucesso === true,
        message:
          typeof raw.mensagem === 'string'
            ? Array.from(raw.mensagem).slice(0, RENEW_MESSAGE_MAX).join('')
            : '',
      };
    });
  }

  private async token(body: Record<string, string>): Promise<PergamumTokens> {
    const res = await this.http.send({
      method: 'POST',
      url: `${this.baseUrl}api/login`,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
    });
    if (res.status === 400 || res.status === 401) throw new PergamumAuthError(res.status);
    if (res.status !== 200) throw new PergamumApiError(res.status);
    const parsed = json(res);
    if (
      !isObject(parsed) ||
      typeof parsed.access_token !== 'string' ||
      typeof parsed.refresh_token !== 'string' ||
      !parsed.access_token ||
      !parsed.refresh_token
    ) {
      throw new PergamumApiError(res.status);
    }
    return { accessToken: parsed.access_token, refreshToken: parsed.refresh_token };
  }
}
