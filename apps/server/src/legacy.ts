// Migração da instalação de um aluno só (design §13.5 da change add-multi-user-sessions): a base antiga vira a primeira
// conta, sem termos aceitos e com as duas fontes pausadas; o diretório `credentials/` da chave antiga é destruído.
// Cada passo é idempotente, e `legacy-migration.json` permite retomar uma migração interrompida.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setMeta } from '@faculdoug/core';
import type { Logger } from 'pino';
import type { Config } from './config';
import { openDatabase } from './context';
import { openReadonlyDb, type NodeDb } from './db-node';
import { secureDelete, secureDeleteTree } from './file-vault';
import { openRegistry } from './registry/db';
import { listUsers } from './registry/users';

const DB_FILES = ['faculdoug.db', 'faculdoug.db-wal', 'faculdoug.db-shm'] as const;
const MARKER = 'legacy-migration.json';

interface Marker {
  id: string;
  matricula: string;
}

function readMarker(path: string): Marker | null {
  if (!existsSync(path)) return null;
  const v = JSON.parse(readFileSync(path, 'utf8')) as Partial<Marker>;
  if (typeof v.id !== 'string' || !/^[0-9a-f]{32}$/.test(v.id) || typeof v.matricula !== 'string') throw new Error('legacy-migration.json inválido');
  return { id: v.id, matricula: v.matricula };
}

function writeAtomic(path: string, content: string): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, content, { mode: 0o600 });
  renameSync(tmp, path);
}

/**
 * `meta.username` da base antiga, ou `null` só quando a consulta roda e não acha a matrícula (ou a base não tem
 * `meta`). Qualquer outro erro (base ocupada, corrompida, ilegível) sobe e aborta a inicialização sem apagar nada.
 */
function legacyUsername(dbPath: string): string | null {
  const db = openReadonlyDb(dbPath);
  try {
    return db.all<{ value: string }>("SELECT value FROM meta WHERE key = 'username'")[0]?.value || null;
  } catch (err) {
    if (err instanceof Error && /no such table: meta/.test(err.message)) return null;
    throw err;
  } finally {
    db.close();
  }
}

/** Subpassos 2.3 a 2.7: move a base, cria a conta, limpa o que era do servidor e do Google e pausa as fontes. */
async function migrateInto(dataDir: string, registry: NodeDb, marker: Marker, markerPath: string, logger: Logger): Promise<void> {
  const target = join(dataDir, 'users', marker.id);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  for (const f of DB_FILES) if (existsSync(join(dataDir, f))) renameSync(join(dataDir, f), join(target, f));
  const now = Math.floor(Date.now() / 1000);
  await registry.run('INSERT OR IGNORE INTO users (id, matricula, created_at, last_seen_at) VALUES (?, ?, ?, ?)', [marker.id, marker.matricula, now, now]);
  const db = await openDatabase(target);
  try {
    await db.run("DELETE FROM notifications WHERE kind = 'server_alert'");
    await db.run("DELETE FROM meta WHERE key IN ('google_email', 'google_sub', 'google_auth_problem')");
    await setMeta(db, 'auth_problem_moodle', 'session_expired');
    await setMeta(db, 'auth_problem_guri', 'session_expired');
  } finally {
    await db.closeQueued();
  }
  rmSync(markerPath, { force: true });
  logger.info({ event: 'legacy_migrated' }, 'instalação antiga migrada');
}

/** Roda em `startServer` antes do `ServerContext`. Não decifra nada: os cofres antigos usam a chave anterior e são destruídos. */
export async function migrateLegacy(config: Config, masterKey: Buffer, logger: Logger): Promise<void> {
  const { dataDir } = config;
  const registry = await openRegistry(dataDir);
  try {
    const markerPath = join(dataDir, MARKER);
    const resumed = readMarker(markerPath);
    if (resumed !== null) {
      await migrateInto(dataDir, registry, resumed, markerPath, logger);
    } else if (existsSync(join(dataDir, 'faculdoug.db')) && (await listUsers(registry)).length === 0) {
      const matricula = legacyUsername(join(dataDir, 'faculdoug.db'));
      if (matricula === null) {
        for (const f of DB_FILES) secureDelete(join(dataDir, f));
        logger.info({ event: 'legacy_migrated', empty: true }, 'instalação antiga sem login apagada');
      } else {
        const marker = { id: randomBytes(16).toString('hex'), matricula };
        writeAtomic(markerPath, JSON.stringify(marker));
        await migrateInto(dataDir, registry, marker, markerPath, logger);
      }
    }
    secureDeleteTree(join(dataDir, 'credentials'));
  } finally {
    registry.close();
  }
}
