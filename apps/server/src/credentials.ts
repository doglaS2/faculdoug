import { Entry } from '@napi-rs/keyring';
import type { Config } from './config';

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
 * Credencial no chaveiro do SO (`faculdoug`/`unipampa`) ou, no modo `file` (change add-vps-hosting), no cofre
 * cifrado `<dataDir>/credentials/unipampa.enc`, pelos mesmos caminhos. Se o chaveiro ou o cofre falhar ao ler ou
 * gravar, passa ao modo `memory` e informa `keyring: 'unavailable'`. A senha nunca vai para arquivo em texto puro,
 * banco, log ou variável de ambiente.
 */
export class CredentialStore {
  private memory: Credential | null = null;
  private entry: KeyringEntry | null;
  private keyringOk: boolean;
  private readonly configured: Config['credentials'];
  private readonly factory: EntryFactory;
  /** A leitura inicial do chaveiro funcionou: o chaveiro existe e pode guardar uma credencial. */
  private readOk = false;

  constructor(mode: Config['credentials'], factory: EntryFactory = defaultEntryFactory) {
    this.configured = mode;
    this.factory = factory;
    // `file` (cofre em arquivo, change add-vps-hosting) segue os mesmos caminhos do chaveiro.
    this.keyringOk = mode !== 'memory';
    this.entry = null;
    if (this.keyringOk) {
      try {
        this.entry = factory();
        const raw = this.entry.getPassword();
        if (raw) this.memory = parseCredential(raw);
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

  /**
   * Apaga da memória e do chaveiro. Entrada inexistente devolve `false` (não é erro).
   * Uma falha real ao apagar é relançada sempre que o chaveiro já respondeu (leitura inicial ok),
   * inclusive depois de `save()` cair para `memory`: "Sair e apagar dados" nunca responde sucesso
   * com a credencial viva. Só quando a leitura inicial falhou (chaveiro nunca disponível, como no
   * Linux sem Secret Service) o erro é ignorado, para não travar o logout.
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
