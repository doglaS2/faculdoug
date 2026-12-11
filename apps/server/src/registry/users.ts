import type { DbAdapter, DbTx } from '@faculdoug/core';

type Db = DbAdapter | DbTx;

export interface UserRow {
  id: string;
  matricula: string;
  createdAt: number;
  lastSeenAt: number;
  termsVersion: string | null;
  termsAcceptedAt: number | null;
}

interface RawUser {
  id: string;
  matricula: string;
  created_at: number;
  last_seen_at: number;
  terms_version: string | null;
  terms_accepted_at: number | null;
}

const COLUMNS = 'id, matricula, created_at, last_seen_at, terms_version, terms_accepted_at';

const toRow = (r: RawUser): UserRow => ({
  id: r.id,
  matricula: r.matricula,
  createdAt: r.created_at,
  lastSeenAt: r.last_seen_at,
  termsVersion: r.terms_version,
  termsAcceptedAt: r.terms_accepted_at,
});

export async function findUserByMatricula(db: Db, matricula: string): Promise<UserRow | null> {
  const r = await db.get<RawUser>(`SELECT ${COLUMNS} FROM users WHERE matricula = ?`, [matricula]);
  return r ? toRow(r) : null;
}

export async function findUserById(db: Db, id: string): Promise<UserRow | null> {
  const r = await db.get<RawUser>(`SELECT ${COLUMNS} FROM users WHERE id = ?`, [id]);
  return r ? toRow(r) : null;
}

/** `created_at = last_seen_at = now`; termos `NULL`. */
export async function insertUser(db: Db, row: { id: string; matricula: string; now: number }): Promise<void> {
  await db.run('INSERT INTO users (id, matricula, created_at, last_seen_at) VALUES (?, ?, ?, ?)', [row.id, row.matricula, row.now, row.now]);
}

export async function acceptTerms(db: Db, id: string, version: string, now: number): Promise<void> {
  await db.run('UPDATE users SET terms_version = ?, terms_accepted_at = ? WHERE id = ?', [version, now, id]);
}

/** `last_seen_at = now`. */
export async function touchUser(db: Db, id: string, now: number): Promise<void> {
  await db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, id]);
}

export async function listUsers(db: Db): Promise<UserRow[]> {
  return (await db.all<RawUser>(`SELECT ${COLUMNS} FROM users ORDER BY last_seen_at DESC`)).map(toRow);
}

export async function listUsersWithTerms(db: Db, version: string): Promise<UserRow[]> {
  return (await db.all<RawUser>(`SELECT ${COLUMNS} FROM users WHERE terms_version = ? ORDER BY created_at`, [version])).map(toRow);
}

export async function listInactiveUserIds(db: Db, before: number): Promise<string[]> {
  return (await db.all<{ id: string }>('SELECT id FROM users WHERE last_seen_at < ?', [before])).map((r) => r.id);
}

export async function deleteUser(db: Db, id: string): Promise<void> {
  await db.run('DELETE FROM users WHERE id = ?', [id]);
}
