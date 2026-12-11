import { join } from 'node:path';
import { Entry } from '@napi-rs/keyring';
import type { Config } from './config';
import { secureDelete } from './file-vault';

export interface UnipampaSessions {
  username: string;
  /** `HttpClient.exportCookies()` do Moodle, ou `null` sem sessão. */
  moodle: string | null;
  guri: string | null;
  /** Segundos Unix. */
  savedAt: number;
}

export interface KeyringEntry {
  getPassword(): string | null | undefined;
  setPassword(password: string): void;
  deletePassword(): boolean;
}

export type EntryFactory = () => KeyringEntry;

export const SESSIONS_ENTRY = 'unipampa-sessions';
export const LEGACY_PASSWORD_ENTRY = 'unipampa';
export const defaultEntryFactory: EntryFactory = () => new Entry('faculdoug', SESSIONS_ENTRY);

/**
 * Sessões no chaveiro do SO (`faculdoug`/`unipampa-sessions`) ou, no modo `file`, no cofre cifrado
 * `<dataDir>/credentials/unipampa-sessions.enc`, pelos mesmos caminhos. Se o chaveiro ou o cofre falhar
 * ao ler ou gravar, passa ao modo `memory`. A senha nunca é guardada.
 */
export class SessionStore {
  private memory: UnipampaSessions | null = null;
  private entry: KeyringEntry | null;
  private keyringOk: boolean;
  private readonly configured: Config['credentials'];
  private readonly factory: EntryFactory;
  /** A leitura inicial do chaveiro funcionou: o chaveiro existe e pode guardar sessões. */
  private readOk = false;

  constructor(mode: Config['credentials'], factory: EntryFactory = defaultEntryFactory) {
    this.configured = mode;
    this.factory = factory;
    this.keyringOk = mode !== 'memory';
    this.entry = null;
    if (this.keyringOk) {
      try {
        this.entry = factory();
        const raw = this.entry.getPassword();
        if (raw) this.memory = parseSessions(raw);
        this.readOk = true;
      } catch {
        this.fallBack();
      }
    }
  }

  get mode(): 'keyring' | 'memory' {
    return this.keyringOk ? 'keyring' : 'memory';
  }

  get keyring(): 'available' | 'unavailable' {
    return this.keyringOk ? 'available' : 'unavailable';
  }

  load(): UnipampaSessions | null {
    return this.memory;
  }

  save(s: UnipampaSessions): void {
    this.memory = { ...s };
    if (!this.keyringOk || !this.entry) return;
    try {
      this.entry.setPassword(JSON.stringify(s));
    } catch {
      this.fallBack();
    }
  }

  /**
   * Apaga da memória e do chaveiro. Entrada inexistente devolve `false` (não é erro).
   * Uma falha real ao apagar é relançada sempre que o chaveiro já respondeu (leitura inicial ok),
   * inclusive depois de `save()` cair para `memory`. Só quando a leitura inicial falhou (chaveiro
   * nunca disponível) o erro é ignorado, para não travar o logout.
   */
  clear(): void {
    this.memory = null;
    if (this.configured === 'memory') return;
    if (this.readOk) {
      (this.entry ?? this.factory()).deletePassword();
      return;
    }
    try {
      this.factory().deletePassword();
    } catch {
      // chaveiro nunca disponível: no próximo início a leitura também falha, e nada é carregado
    }
  }

  private fallBack(): void {
    this.keyringOk = false;
    this.entry = null;
  }
}

function parseSessions(raw: string): UnipampaSessions | null {
  try {
    const v = JSON.parse(raw) as Partial<UnipampaSessions> | null;
    if (!v || typeof v !== 'object') return null;
    return typeof v.username === 'string' &&
      (typeof v.moodle === 'string' || v.moodle === null) &&
      (typeof v.guri === 'string' || v.guri === null) &&
      typeof v.savedAt === 'number'
      ? { username: v.username, moodle: v.moodle, guri: v.guri, savedAt: v.savedAt }
      : null;
  } catch {
    return null;
  }
}

/**
 * Apaga a senha guardada por versões anteriores. Modo `keyring`: `deletePassword()` da entrada `faculdoug/unipampa`.
 * Modo `file`: `secureDelete(<dataDir>/credentials/unipampa.enc)`. Modo `memory`: nada. Devolve `true` se apagou algo.
 */
export function removeLegacyPassword(config: Pick<Config, 'credentials' | 'dataDir'>, opts: { touchKeyring: boolean }): boolean {
  if (config.credentials === 'memory') return false;
  if (config.credentials === 'file') {
    return secureDelete(join(config.dataDir, 'credentials', `${LEGACY_PASSWORD_ENTRY}.enc`));
  }
  if (!opts.touchKeyring) return false;
  try {
    return new Entry('faculdoug', LEGACY_PASSWORD_ENTRY).deletePassword();
  } catch {
    return false;
  }
}
