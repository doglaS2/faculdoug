// Sessões da Unipampa no cofre cifrado do aluno, `users/<id>/vault/unipampa-sessions.enc` (design §4.4 da change
// add-multi-user-sessions). A senha nunca é guardada.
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

export const SESSIONS_ENTRY = 'unipampa-sessions';

/** Sessões numa entrada do cofre, com cópia em memória. Cofre ilegível vira `null`; gravar e apagar deixam o erro subir. */
export class SessionStore {
  private memory: UnipampaSessions | null = null;
  constructor(private readonly entry: KeyringEntry) {
    try {
      const raw = entry.getPassword();
      this.memory = raw ? parseSessions(raw) : null;
    } catch {
      this.memory = null; // cofre ilegível: o aluno entra de novo
    }
  }
  load(): UnipampaSessions | null {
    return this.memory;
  }
  save(s: UnipampaSessions): void {
    this.entry.setPassword(JSON.stringify(s));
    this.memory = s;
  }
  clear(): void {
    this.memory = null;
    this.entry.deletePassword();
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

/** Refresh token do Meu Pergamum (design §16.2 da change add-push-notifications). Nunca a senha nem o access token. */
export interface PergamumToken {
  refresh: string;
  /** Segundos Unix. */
  savedAt: number;
}

export const PERGAMUM_TOKEN_ENTRY = 'pergamum-token';

/** Mesmo molde do `SessionStore`: cópia em memória, cofre ilegível vira `null`, gravar e apagar deixam o erro subir. */
export class PergamumTokenStore {
  private memory: PergamumToken | null = null;
  constructor(private readonly entry: KeyringEntry) {
    try {
      const raw = entry.getPassword();
      this.memory = raw ? parsePergamumToken(raw) : null;
    } catch {
      this.memory = null;
    }
  }
  load(): PergamumToken | null {
    return this.memory;
  }
  save(t: PergamumToken): void {
    this.entry.setPassword(JSON.stringify({ refresh: t.refresh, savedAt: t.savedAt }));
    this.memory = { refresh: t.refresh, savedAt: t.savedAt };
  }
  clear(): void {
    this.memory = null;
    this.entry.deletePassword();
  }
}

function parsePergamumToken(raw: string): PergamumToken | null {
  try {
    const v = JSON.parse(raw) as Partial<PergamumToken> | null;
    return v && typeof v === 'object' && typeof v.refresh === 'string' && v.refresh !== '' && typeof v.savedAt === 'number' ? { refresh: v.refresh, savedAt: v.savedAt } : null;
  } catch {
    return null;
  }
}
