import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NodeDb } from '../db-node';
import { openString } from '../file-vault';
import { findAdminByUsername } from '../registry/admins';
import { openRegistry } from '../registry/db';
import { adminTotpKey, createAdmin, generateTotpSecret, hashPassword, resetAdminPassword, resetAdminTotp, verifyPassword } from './accounts';
import { base32Decode } from './totp';

let dir: string;
let db: NodeDb;
const masterKey = randomBytes(32);

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-admin-'));
  db = await openRegistry(dir);
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('contas de admin', () => {
  it('generateTotpSecret: 20 bytes em base32 sem padding', () => {
    const s = generateTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(s)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(s);
  });

  it('hashPassword/verifyPassword', async () => {
    const h = await hashPassword('senha-de-admin-longa');
    expect(h).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword('senha-de-admin-longa', h)).toBe(true);
    expect(await verifyPassword('errada', h)).toBe(false);
    expect(await verifyPassword('senha-de-admin-longa', 'lixo')).toBe(false);
  });

  it('createAdmin grava scrypt$32768$8$1$... e um totp_sealed que não contém o segredo', async () => {
    const totpSecret = generateTotpSecret();
    await createAdmin(db, masterKey, { username: 'operador', password: 'senha-de-admin-longa', totpSecret }, 100);
    const row = (await findAdminByUsername(db, 'operador'))!;
    expect(row.passwordHash.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(row.passwordHash).not.toContain('senha-de-admin-longa');
    expect(row.totpSealed).not.toContain(totpSecret);
    expect(row.id).toMatch(/^[0-9a-f]{32}$/);
    expect(row.createdAt).toBe(100);
    expect(openString(adminTotpKey(masterKey, row.id), 'totp', row.totpSealed)).toBe(totpSecret);
  });

  it('resetAdminTotp e resetAdminPassword trocam o segredo e a senha', async () => {
    await createAdmin(db, masterKey, { username: 'operador', password: 'senha-de-admin-longa', totpSecret: generateTotpSecret() }, 100);
    const next = generateTotpSecret();
    await resetAdminTotp(db, masterKey, 'operador', next);
    await resetAdminPassword(db, 'operador', 'outra-senha-longa');
    const row = (await findAdminByUsername(db, 'operador'))!;
    expect(openString(adminTotpKey(masterKey, row.id), 'totp', row.totpSealed)).toBe(next);
    expect(await verifyPassword('outra-senha-longa', row.passwordHash)).toBe(true);
    await expect(resetAdminPassword(db, 'ninguem', 'x'.repeat(12))).rejects.toThrow('admin inexistente');
  });
});
