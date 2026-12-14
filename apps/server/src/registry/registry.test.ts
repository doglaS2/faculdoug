// Registro global (design §5.3 da change add-multi-user-sessions), num diretório temporário.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NodeDb } from '../db-node';
import { deleteAdmin, findAdminById, findAdminByUsername, insertAdmin, listAdmins, recordAdminLogin, updateAdminPassword, updateAdminTotp } from './admins';
import { createAppSession, deleteAppSession, deleteExpiredAppSessions, findAppSession, hashToken, renewAppSession } from './app-sessions';
import { openRegistry } from './db';
import { clearAttempts, deleteOldAttempts, releaseAttempts, reserveAttempts } from './login-attempts';
import { deleteOldServerAlerts, insertServerAlert, listServerAlerts } from './server-alerts';
import {
  acceptTerms,
  deleteUser,
  findUserById,
  findUserByMatricula,
  insertUser,
  listInactiveUserIds,
  listUsers,
  listUsersWithTerms,
  touchUser,
} from './users';

let dir: string;
let db: NodeDb;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-registry-'));
  db = await openRegistry(join(dir, 'data'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const count = async (sql: string, params: unknown[] = []) => (await db.get<{ n: number }>(sql, params))?.n ?? 0;

describe('registro', () => {
  it('cria registry.db em dataDir e reabre sem reaplicar a migração', async () => {
    expect(existsSync(join(dir, 'data', 'registry.db'))).toBe(true);
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 10 });
    db.close();
    db = await openRegistry(join(dir, 'data'));
    expect(await findUserById(db, 'u1')).not.toBeNull();
  });

  it('users: CRUD, ordenações e inativos', async () => {
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 10 });
    await insertUser(db, { id: 'u2', matricula: '0000000001', now: 20 });
    expect(await findUserByMatricula(db, '0000000000')).toEqual({
      id: 'u1',
      matricula: '0000000000',
      createdAt: 10,
      lastSeenAt: 10,
      termsVersion: null,
      termsAcceptedAt: null,
    });
    expect(await findUserByMatricula(db, '9999999999')).toBeNull();
    await expect(insertUser(db, { id: 'u3', matricula: '0000000000', now: 30 })).rejects.toThrow(/UNIQUE/);

    await acceptTerms(db, 'u2', '1', 25);
    await touchUser(db, 'u1', 40);
    expect((await findUserById(db, 'u2'))?.termsVersion).toBe('1');
    expect((await findUserById(db, 'u2'))?.termsAcceptedAt).toBe(25);
    expect((await listUsers(db)).map((u) => u.id)).toEqual(['u1', 'u2']);
    await acceptTerms(db, 'u1', '1', 41);
    expect((await listUsersWithTerms(db, '1')).map((u) => u.id)).toEqual(['u1', 'u2']);
    expect(await listUsersWithTerms(db, '2')).toEqual([]);
    expect(await listInactiveUserIds(db, 30)).toEqual(['u2']);

    await deleteUser(db, 'u2');
    expect(await findUserById(db, 'u2')).toBeNull();
  });

  it('deleteUser apaga as app_sessions do usuário (cascata)', async () => {
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 10 });
    const token = await createAppSession(db, { userId: 'u1' }, 10, 100);
    await deleteUser(db, 'u1');
    expect(await findAppSession(db, token, 11)).toBeNull();
    expect(await count('SELECT COUNT(*) AS n FROM app_sessions')).toBe(0);
  });

  it('app_sessions: token aleatório, só o hash no banco, renovação e exclusão', async () => {
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 10 });
    const token = await createAppSession(db, { userId: 'u1' }, 10, 100);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await count('SELECT COUNT(*) AS n FROM app_sessions WHERE token_hash = ?', [token])).toBe(0);
    const found = await findAppSession(db, token, 50);
    expect(found).toEqual({ tokenHash: hashToken(token), userId: 'u1', adminId: null, createdAt: 10, lastUsedAt: 10 });
    await renewAppSession(db, found!.tokenHash, 60, 160);
    expect((await findAppSession(db, token, 150))?.lastUsedAt).toBe(60);
    await deleteAppSession(db, token);
    expect(await findAppSession(db, token, 61)).toBeNull();
  });

  it('findAppSession não devolve sessão vencida; deleteExpiredAppSessions apaga as vencidas', async () => {
    await insertUser(db, { id: 'u1', matricula: '0000000000', now: 10 });
    const old = await createAppSession(db, { userId: 'u1' }, 10, 100);
    const fresh = await createAppSession(db, { userId: 'u1' }, 100, 100);
    expect(await findAppSession(db, old, 110)).toBeNull();
    expect(await findAppSession(db, fresh, 110)).not.toBeNull();
    await deleteExpiredAppSessions(db, 110);
    expect(await count('SELECT COUNT(*) AS n FROM app_sessions')).toBe(1);
  });

  it('app_sessions de admin têm admin_id e nenhum user_id', async () => {
    await insertAdmin(db, { id: 'a1', username: 'operador', passwordHash: 'h', totpSealed: 's', createdAt: 1 });
    const token = await createAppSession(db, { adminId: 'a1' }, 10, 100);
    expect(await findAppSession(db, token, 11)).toMatchObject({ userId: null, adminId: 'a1' });
  });

  it('reserveAttempts com limite 5 aceita a 5ª reserva e recusa a 6ª, sem deixar a 6ª gravada', async () => {
    for (let i = 0; i < 5; i++) expect(await reserveAttempts(db, [{ kind: 'matricula', key: 'm', limit: 5 }], 1000)).toHaveLength(1);
    expect(await reserveAttempts(db, [{ kind: 'matricula', key: 'm', limit: 5 }], 1000)).toBeNull();
    expect(await count("SELECT COUNT(*) AS n FROM login_attempts WHERE kind = 'matricula'")).toBe(5);
    // Fora da janela de 900 s, as antigas não contam.
    expect(await reserveAttempts(db, [{ kind: 'matricula', key: 'm', limit: 5 }], 1900)).toHaveLength(1);
  });

  it('reserveAttempts com duas chaves: estouro de uma desfaz as duas', async () => {
    for (let i = 0; i < 2; i++) await reserveAttempts(db, [{ kind: 'ip', key: '1.2.3.4', limit: 2 }], 1000);
    expect(await reserveAttempts(db, [{ kind: 'matricula', key: 'm', limit: 5 }, { kind: 'ip', key: '1.2.3.4', limit: 2 }], 1000)).toBeNull();
    expect(await count("SELECT COUNT(*) AS n FROM login_attempts WHERE kind = 'matricula'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM login_attempts WHERE kind = 'ip'")).toBe(2);
  });

  it('releaseAttempts, clearAttempts e deleteOldAttempts', async () => {
    const ids = (await reserveAttempts(db, [{ kind: 'matricula', key: 'm', limit: 5 }, { kind: 'ip', key: 'x', limit: 20 }], 1000))!;
    await releaseAttempts(db, [ids[1]!]);
    expect(await count("SELECT COUNT(*) AS n FROM login_attempts WHERE kind = 'ip'")).toBe(0);
    await reserveAttempts(db, [{ kind: 'matricula', key: 'm', limit: 5 }], 1000);
    await reserveAttempts(db, [{ kind: 'matricula', key: 'n', limit: 5 }], 2000);
    await clearAttempts(db, 'matricula', 'm');
    expect(await count("SELECT COUNT(*) AS n FROM login_attempts WHERE key = 'm'")).toBe(0);
    await reserveAttempts(db, [{ kind: 'admin', key: 'a', limit: 5 }], 500);
    await deleteOldAttempts(db, 1000);
    expect(await count('SELECT COUNT(*) AS n FROM login_attempts')).toBe(1);
  });

  it('admins: CRUD e recordAdminLogin recusa um passo igual ao último', async () => {
    await insertAdmin(db, { id: 'a1', username: 'operador', passwordHash: 'h1', totpSealed: 's1', createdAt: 5 });
    expect(await findAdminByUsername(db, 'operador')).toEqual({
      id: 'a1',
      username: 'operador',
      passwordHash: 'h1',
      totpSealed: 's1',
      totpLastStep: 0,
      createdAt: 5,
      lastLoginAt: null,
    });
    expect(await recordAdminLogin(db, 'a1', 100, 50)).toBe(true);
    expect(await recordAdminLogin(db, 'a1', 100, 51)).toBe(false);
    expect(await recordAdminLogin(db, 'a1', 99, 52)).toBe(false);
    expect((await findAdminById(db, 'a1'))?.lastLoginAt).toBe(50);
    await updateAdminPassword(db, 'a1', 'h2');
    await updateAdminTotp(db, 'a1', 's2');
    expect(await findAdminById(db, 'a1')).toMatchObject({ passwordHash: 'h2', totpSealed: 's2', totpLastStep: 0 });
    expect((await listAdmins(db)).map((a) => a.username)).toEqual(['operador']);
    expect(await deleteAdmin(db, 'operador')).toBe(true);
    expect(await deleteAdmin(db, 'operador')).toBe(false);
  });

  it('trocar senha ou TOTP do admin encerra as sessões dele', async () => {
    await insertAdmin(db, { id: 'a1', username: 'operador', passwordHash: 'h', totpSealed: 's', createdAt: 1 });
    const t1 = await createAppSession(db, { adminId: 'a1' }, 10, 100);
    await updateAdminPassword(db, 'a1', 'h2');
    expect(await findAppSession(db, t1, 11)).toBeNull();
    const t2 = await createAppSession(db, { adminId: 'a1' }, 10, 100);
    await updateAdminTotp(db, 'a1', 's2');
    expect(await findAppSession(db, t2, 11)).toBeNull();
  });

  it('server_alerts: INSERT OR IGNORE, lista mais nova primeiro e poda', async () => {
    await insertServerAlert(db, { dedupeKey: 'k1', title: 't1', body: 'b1', createdAt: 10 });
    await insertServerAlert(db, { dedupeKey: 'k1', title: 'outro', body: 'outro', createdAt: 11 });
    await insertServerAlert(db, { dedupeKey: 'k2', title: 't2', body: 'b2', createdAt: 20 });
    expect(await listServerAlerts(db, 50)).toEqual([
      { title: 't2', body: 'b2', createdAt: 20 },
      { title: 't1', body: 'b1', createdAt: 10 },
    ]);
    expect(await listServerAlerts(db, 1)).toHaveLength(1);
    await deleteOldServerAlerts(db, 15);
    expect(await listServerAlerts(db, 50)).toEqual([{ title: 't2', body: 'b2', createdAt: 20 }]);
  });
});
