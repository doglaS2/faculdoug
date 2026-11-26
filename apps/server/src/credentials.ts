import { Entry } from '@napi-rs/keyring';

export interface Credential {
  username: string;
  password: string;
}

export interface KeyringEntry {
  getPassword(): string | null | undefined;
  setPassword(password: string): void;
  deletePassword(): boolean;
}

export type EntryFactory = () => KeyringEntry;

export const defaultEntryFactory: EntryFactory = () => new Entry('faculdoug', 'unipampa');

/**
 * Credencial no chaveiro do SO (`faculdoug`/`unipampa`). Se o chaveiro falhar ao ler ou gravar,
 * passa ao modo `memory` e informa `keyring: 'unavailable'`. A senha nunca vai para arquivo,
 * banco, log ou variável de ambiente.
 */
export class CredentialStore {
  private memory: Credential | null = null;
  private entry: KeyringEntry | null;
  private keyringOk: boolean;

  constructor(mode: 'keyring' | 'memory', factory: EntryFactory = defaultEntryFactory) {
    this.keyringOk = mode === 'keyring';
    this.entry = null;
    if (this.keyringOk) {
      try {
        this.entry = factory();
        const raw = this.entry.getPassword();
        if (raw) this.memory = parseCredential(raw);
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

  load(): Credential | null {
    return this.memory;
  }

  save(credential: Credential): void {
    this.memory = { ...credential };
    if (!this.keyringOk || !this.entry) return;
    try {
      this.entry.setPassword(JSON.stringify({ username: credential.username, password: credential.password }));
    } catch {
      this.fallBack();
    }
  }

  clear(): void {
    this.memory = null;
    if (!this.keyringOk || !this.entry) return;
    try {
      this.entry.deletePassword();
    } catch {
      // nada guardado no chaveiro: não há o que apagar
    }
  }

  private fallBack(): void {
    this.keyringOk = false;
    this.entry = null;
  }
}

function parseCredential(raw: string): Credential | null {
  try {
    const v = JSON.parse(raw) as Partial<Credential>;
    return typeof v.username === 'string' && typeof v.password === 'string'
      ? { username: v.username, password: v.password }
      : null;
  } catch {
    return null;
  }
}
