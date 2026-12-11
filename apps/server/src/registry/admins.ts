import type { DbAdapter, DbTx } from '@faculdoug/core';

type Db = DbAdapter | DbTx;

export interface AdminRow {
  id: string;
  username: string;
  passwordHash: string;
  totpSealed: string;
  totpLastStep: number;
  createdAt: number;
  lastLoginAt: number | null;
}

interface RawAdmin {
  id: string;
  username: string;
  password_hash: string;
  totp_sealed: string;
  totp_last_step: number;
  created_at: number;
  last_login_at: number | null;
}

const COLUMNS = 'id, username, password_hash, totp_sealed, totp_last_step, created_at, last_login_at';

const toRow = (r: RawAdmin): AdminRow => ({
  id: r.id,
  username: r.username,
  passwordHash: r.password_hash,
  totpSealed: r.totp_sealed,
  totpLastStep: r.totp_last_step,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
});

export async function findAdminByUsername(db: Db, username: string): Promise<AdminRow | null> {
  const r = await db.get<RawAdmin>(`SELECT ${COLUMNS} FROM admins WHERE username = ?`, [username]);
  return r ? toRow(r) : null;
}

export async function findAdminById(db: Db, id: string): Promise<AdminRow | null> {
  const r = await db.get<RawAdmin>(`SELECT ${COLUMNS} FROM admins WHERE id = ?`, [id]);
  return r ? toRow(r) : null;
}

export async function insertAdmin(db: Db, row: Omit<AdminRow, 'totpLastStep' | 'lastLoginAt'>): Promise<void> {
  await db.run('INSERT INTO admins (id, username, password_hash, totp_sealed, created_at) VALUES (?, ?, ?, ?, ?)', [
    row.id,
    row.username,
    row.passwordHash,
    row.totpSealed,
    row.createdAt,
  ]);
}

/** Troca a senha e encerra as sessões abertas do admin. */
export async function updateAdminPassword(db: Db, id: string, passwordHash: string): Promise<void> {
  await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', [passwordHash, id]);
  await db.run('DELETE FROM app_sessions WHERE admin_id = ?', [id]);
}

/** Troca o segredo, zera `totp_last_step` e encerra as sessões abertas do admin. */
export async function updateAdminTotp(db: Db, id: string, totpSealed: string): Promise<void> {
  await db.run('UPDATE admins SET totp_sealed = ?, totp_last_step = 0 WHERE id = ?', [totpSealed, id]);
  await db.run('DELETE FROM app_sessions WHERE admin_id = ?', [id]);
}

/** Grava o login só se o passo TOTP for maior que o último usado; `true` se mudou 1 linha. */
export async function recordAdminLogin(db: Db, id: string, step: number, now: number): Promise<boolean> {
  const r = await db.run('UPDATE admins SET totp_last_step = ?, last_login_at = ? WHERE id = ? AND totp_last_step < ?', [step, now, id, step]);
  return r.changes === 1;
}

export async function deleteAdmin(db: Db, username: string): Promise<boolean> {
  return (await db.run('DELETE FROM admins WHERE username = ?', [username])).changes > 0;
}

export async function listAdmins(db: Db): Promise<AdminRow[]> {
  return (await db.all<RawAdmin>(`SELECT ${COLUMNS} FROM admins ORDER BY created_at`)).map(toRow);
}
