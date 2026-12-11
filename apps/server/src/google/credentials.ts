// Entradas Google nos cofres cifrados (design §4.6 e §6.3 da change add-multi-user-sessions): o cliente OAuth Web do
// servidor fica no cofre global, `<dataDir>/vault/google-client.enc`, com {clientId, clientSecret}; o token de cada
// aluno fica no cofre dele, `<dataDir>/users/<id>/vault/google-token.enc`, com {refreshToken, scopes, email, sub}.
// Nada disso vai para arquivo em texto puro, SQLite, log ou variável de ambiente.
import type { KeyringEntry } from '../credentials';

export interface GoogleClientSecret {
  clientId: string;
  clientSecret: string;
}

export interface GoogleTokenRecord {
  refreshToken: string;
  scopes: string[];
  email: string;
  sub: string;
}

function parseJson<T>(raw: string, parse: (v: unknown) => T | null): T | null {
  try {
    return parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v !== '';

function parseClient(v: unknown): GoogleClientSecret | null {
  const o = v as Partial<GoogleClientSecret> | null;
  return o && isStr(o.clientId) && isStr(o.clientSecret) ? { clientId: o.clientId, clientSecret: o.clientSecret } : null;
}

function parseToken(v: unknown): GoogleTokenRecord | null {
  const o = v as Partial<GoogleTokenRecord> | null;
  return o && isStr(o.refreshToken) && Array.isArray(o.scopes) && o.scopes.every(isStr) && isStr(o.email) && isStr(o.sub)
    ? { refreshToken: o.refreshToken, scopes: [...o.scopes], email: o.email, sub: o.sub }
    : null;
}

/** Um valor JSON numa entrada do cofre, com cópia em memória. Leitura ilegível vira `null`; gravar e apagar deixam o erro subir. */
export class JsonSlot<T> {
  private memory: T | null = null;
  constructor(
    private readonly entry: KeyringEntry,
    parse: (raw: unknown) => T | null,
  ) {
    try {
      const raw = entry.getPassword();
      this.memory = raw ? parseJson(raw, parse) : null;
    } catch {
      this.memory = null;
    }
  }
  load(): T | null {
    return this.memory;
  }
  save(value: T): void {
    this.entry.setPassword(JSON.stringify(value));
    this.memory = value;
  }
  clear(): void {
    this.memory = null;
    this.entry.deletePassword();
  }
}

export const clientSlot = (entry: KeyringEntry) => new JsonSlot(entry, parseClient);
export const tokenSlot = (entry: KeyringEntry) => new JsonSlot(entry, parseToken);

const CALLBACK_PATH = '/api/google/callback';

/**
 * Lê o JSON do cliente OAuth Web (design §4.6): exige `web` (rejeita `installed`), `client_id` terminando em
 * `.apps.googleusercontent.com`, `client_secret` não vazio e `redirect_uris` com o retorno do servidor: com
 * `publicOrigin`, `${publicOrigin}/api/google/callback`; sem ele, pelo menos um item terminado em `/api/google/callback`.
 */
export function parseClientJson(json: string, publicOrigin: string | null): GoogleClientSecret | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  const web = (v as { web?: { client_id?: unknown; client_secret?: unknown; redirect_uris?: unknown } } | null)?.web;
  if (!web || typeof web !== 'object') return null;
  const { client_id, client_secret, redirect_uris } = web;
  if (typeof client_id !== 'string' || !client_id.endsWith('.apps.googleusercontent.com') || client_id.length <= '.apps.googleusercontent.com'.length) return null;
  if (typeof client_secret !== 'string' || client_secret === '') return null;
  if (!Array.isArray(redirect_uris) || !redirect_uris.every((u) => typeof u === 'string')) return null;
  const uris = redirect_uris as string[];
  const ok = publicOrigin !== null ? uris.includes(`${publicOrigin}${CALLBACK_PATH}`) : uris.some((u) => u.endsWith(CALLBACK_PATH));
  return ok ? { clientId: client_id, clientSecret: client_secret } : null;
}
