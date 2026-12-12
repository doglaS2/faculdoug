import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'get' | 'run'>;

export async function metaTableExists(db: Exec): Promise<boolean> {
  const row = await db.get<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'");
  return row !== undefined;
}

export async function getMeta(db: Exec, key: string): Promise<string | null> {
  const row = await db.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(db: Exec, key: string, value: string): Promise<void> {
  await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
    key,
    value,
  ]);
}

export async function deleteMeta(db: Exec, key: string): Promise<void> {
  await db.run('DELETE FROM meta WHERE key = ?', [key]);
}


