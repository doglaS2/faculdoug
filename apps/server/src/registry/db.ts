import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runMigrations } from '@faculdoug/core';
import { openNodeDb, type NodeDb } from '../db-node';
import { REGISTRY_MIGRATIONS } from './migrations';

/** Abre `<dataDir>/registry.db` e aplica as migrações do registro (design §5.1). */
export async function openRegistry(dataDir: string): Promise<NodeDb> {
  // A pasta raiz não ganha chmod: na VPS ela é do systemd (design §10 da change harden-pentest-findings).
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = openNodeDb(join(dataDir, 'registry.db'));
  try {
    await runMigrations(db, REGISTRY_MIGRATIONS);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}
