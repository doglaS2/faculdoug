import type { DbTx } from '../adapter';

type Exec = Pick<DbTx, 'get' | 'run'>;
export type SyncSource = 'moodle' | 'guri' | 'google';
/** Fontes da Unipampa, sincronizadas pelo agendador de 30 min (o Google tem agendador próprio). */
export type UnipampaSource = Exclude<SyncSource, 'google'>;

export interface SyncRunRow {
  id: number;
  source: SyncSource;
  started_at: number;
  finished_at: number | null;
  ok: number | null;
  error_code: string | null;
}

export async function startSyncRun(db: Exec, source: SyncSource, at: number): Promise<number> {
  return (await db.run('INSERT INTO sync_runs (source, started_at) VALUES (?, ?)', [source, at])).lastInsertRowid;
}

export async function finishSyncRun(db: Exec, id: number, at: number, errorCode: string | null): Promise<void> {
  await db.run('UPDATE sync_runs SET finished_at = ?, ok = ?, error_code = ? WHERE id = ?', [
    at,
    errorCode === null ? 1 : 0,
    errorCode,
    id,
  ]);
}

/**
 * Última execução **terminada** da fonte. A linha aberta de uma execução em curso, ou abortada
 * (que para sem gravar), não conta.
 */
export function lastFinishedSyncRun(db: Exec, source: SyncSource): Promise<SyncRunRow | undefined> {
  return db.get<SyncRunRow>(
    'SELECT * FROM sync_runs WHERE source = ? AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1',
    [source],
  );
}

export function lastSyncRun(db: Exec, source: SyncSource): Promise<SyncRunRow | undefined> {
  return db.get<SyncRunRow>('SELECT * FROM sync_runs WHERE source = ? ORDER BY id DESC LIMIT 1', [source]);
}
