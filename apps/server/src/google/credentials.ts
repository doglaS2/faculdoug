// Entradas Google no chaveiro do sistema (design §5.1, §5.6 da change add-google-workspace-integration):
// `faculdoug`/`google-client` com {clientId, clientSecret} e `faculdoug`/`google-token` com
// {refreshToken, scopes, email, sub}. No modo `file` (change add-vps-hosting), as mesmas entradas ficam no cofre
// cifrado `<dataDir>/credentials/<nome>.enc`. Mesma política do MVP §7.3: sem chaveiro (ou com o cofre ilegível), o
// modo é `memory`. Nada disso vai para arquivo em texto puro, SQLite, log ou variável de ambiente.
import { Entry } from '@napi-rs/keyring';
import type { Config } from '../config';
import type { KeyringEntry } from '../credentials';

export type GoogleEntryName = 'google-client' | 'google-token';
export type GoogleEntryFactory = (name: GoogleEntryName) => KeyringEntry;

export const defaultGoogleEntryFactory: GoogleEntryFactory = (name) => new Entry('faculdoug', name);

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

/**
 * Um valor JSON numa entrada do chaveiro, com cópia em memória. Se o chaveiro falhar ao ler ou gravar,
 * passa a `memory`. `clear()` relança a falha real de apagar sempre que o chaveiro já respondeu.
 */
class KeyringSlot<T> {
  private memory: T | null = null;
  private entry: KeyringEntry | null = null;
  private ok: boolean;
  private readOk = false;

  constructor(
    private readonly mode: Config['credentials'],
    private readonly make: () => KeyringEntry,
    parse: (raw: unknown) => T | null,
  ) {
    // `file` (cofre em arquivo, change add-vps-hosting) segue os mesmos caminhos do chaveiro.
    this.ok = mode !== 'memory';
    if (!this.ok) return;
    try {
      this.entry = make();
      const raw = this.entry.getPassword();
      if (raw) this.memory = parseJson(raw, parse);
      this.readOk = true;
    } catch {
      this.ok = false;
      this.entry = null;
    }
  }

  get available(): boolean {
    return this.ok;
  }

  load(): T | null {
    return this.memory;
  }

  save(value: T): void {
    this.memory = value;
    if (!this.ok || !this.entry) return;
    try {
      this.entry.setPassword(JSON.stringify(value));
    } catch {
      this.ok = false;
      this.entry = null;
    }
  }

  clear(): void {
    this.memory = null;
    if (this.mode === 'memory') return;
    if (this.readOk) {
      (this.entry ?? this.make()).deletePassword();
      return;
    }
    try {
      this.make().deletePassword();
    } catch {
      // chaveiro nunca disponível: nada foi gravado nele
    }
  }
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

export class GoogleCredentialStore {
  readonly client: KeyringSlot<GoogleClientSecret>;
  readonly token: KeyringSlot<GoogleTokenRecord>;

  constructor(mode: Config['credentials'], factory: GoogleEntryFactory = defaultGoogleEntryFactory) {
    this.client = new KeyringSlot(mode, () => factory('google-client'), parseClient);
    this.token = new KeyringSlot(mode, () => factory('google-token'), parseToken);
  }

  get keyring(): 'available' | 'unavailable' {
    return this.client.available && this.token.available ? 'available' : 'unavailable';
  }
}

/**
 * Lê o JSON do cliente OAuth "App para computador" (design §5.1): exige `installed` (rejeita `web`),
 * `client_id` terminando em `.apps.googleusercontent.com` e `client_secret` não vazio.
 */
export function parseClientJson(json: string): GoogleClientSecret | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  const installed = (v as { installed?: { client_id?: unknown; client_secret?: unknown } } | null)?.installed;
  if (!installed || typeof installed !== 'object') return null;
  const { client_id, client_secret } = installed;
  if (typeof client_id !== 'string' || !client_id.endsWith('.apps.googleusercontent.com') || client_id.length <= '.apps.googleusercontent.com'.length) return null;
  if (typeof client_secret !== 'string' || client_secret === '') return null;
  return { clientId: client_id, clientSecret: client_secret };
}
