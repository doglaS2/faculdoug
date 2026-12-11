// SessionStore sobre o cofre do aluno (design §4.4 da change add-multi-user-sessions).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SESSIONS_ENTRY, SessionStore } from './credentials';
import { createVault } from './file-vault';

const SESSIONS = { username: '0000000000', moodle: 'cookie-moodle', guri: null, savedAt: 1 };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-sessions-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('SessionStore', () => {
  it('grava no cofre, relê numa instância nova e apaga', () => {
    const key = randomBytes(32);
    const entry = () => createVault({ dir, key })(SESSIONS_ENTRY);
    const store = new SessionStore(entry());
    expect(store.load()).toBeNull();
    store.save(SESSIONS);
    expect(existsSync(join(dir, 'unipampa-sessions.enc'))).toBe(true);
    expect(new SessionStore(entry()).load()).toEqual(SESSIONS);
    store.clear();
    expect(store.load()).toBeNull();
    expect(existsSync(join(dir, 'unipampa-sessions.enc'))).toBe(false);
  });

  it('SessionStore com chave errada devolve null', () => {
    new SessionStore(createVault({ dir, key: randomBytes(32) })(SESSIONS_ENTRY)).save(SESSIONS);
    expect(new SessionStore(createVault({ dir, key: randomBytes(32) })(SESSIONS_ENTRY)).load()).toBeNull();
  });

  it('save deixa o erro do cofre subir e não muda a memória', () => {
    const store = new SessionStore({
      getPassword: () => null,
      setPassword: () => {
        throw new Error('disco cheio');
      },
      deletePassword: () => false,
    });
    expect(() => store.save(SESSIONS)).toThrow('disco cheio');
    expect(store.load()).toBeNull();
  });
});
