// Eventos, marcas, preferências e estado do push na base do aluno (design §4.1, §6.1 e §8.2 da change
// add-push-notifications).
import type { DbAdapter, DbTx } from '../adapter';
import type { PushEventKind, PushEventRow, PushPrefs, PushTypeKey } from '../../push/types';
import { getMeta, setMeta } from './meta';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** Eventos tratados e marcas com mais de 30 dias são apagados em cada rodada (design §6.1). */
const PRUNE_AFTER_SECONDS = 30 * 86400;

export const PUSH_TYPE_KEYS: readonly PushTypeKey[] = ['deadline', 'new_activity', 'grade', 'library', 'chat_dm', 'morning', 'connection'];

export const DEFAULT_PUSH_PREFS: PushPrefs = Object.freeze({
  types: Object.freeze({ deadline: true, new_activity: true, grade: true, library: true, chat_dm: true, morning: true, connection: true }),
  chatExcerpt: false,
  quiet: Object.freeze({ enabled: false, start: '22:00', end: '07:00' }),
});

export interface NewPushEvent {
  kind: PushEventKind;
  dedupe_key: string;
  data_json: string;
  created_at: number;
}

/** `INSERT … ON CONFLICT(dedupe_key) DO NOTHING`. Devolve `true` se o evento foi criado. */
export async function insertPushEvent(db: Exec, e: NewPushEvent): Promise<boolean> {
  const r = await db.run(
    'INSERT INTO push_events (kind, dedupe_key, data_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING',
    [e.kind, e.dedupe_key, e.data_json, e.created_at],
  );
  return r.changes > 0;
}

export function pendingPushEvents(db: Exec, kind: PushEventKind): Promise<PushEventRow[]> {
  return db.all<PushEventRow>('SELECT * FROM push_events WHERE kind = ? AND handled_at IS NULL ORDER BY id', [kind]);
}

export async function markPushEventsHandled(db: Exec, ids: readonly number[], now: number): Promise<void> {
  if (ids.length === 0) return;
  await db.run(`UPDATE push_events SET handled_at = ? WHERE handled_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, [now, ...ids]);
}

/** Devolve `true` só quando a marca foi criada agora. */
export async function insertPushMark(db: Exec, key: string, now: number): Promise<boolean> {
  const r = await db.run('INSERT INTO push_marks (key, created_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING', [key, now]);
  return r.changes > 0;
}

export async function hasPushMark(db: Exec, key: string): Promise<boolean> {
  return (await db.get('SELECT 1 FROM push_marks WHERE key = ?', [key])) !== undefined;
}

/** Apaga eventos tratados e marcas com mais de 30 dias, menos as marcas `cx:` e `cxs:` (só somem quando o problema se resolve, §6.7). */
export async function prunePushTables(db: Exec, now: number): Promise<void> {
  const before = now - PRUNE_AFTER_SECONDS;
  await db.run('DELETE FROM push_events WHERE handled_at IS NOT NULL AND handled_at < ?', [before]);
  await db.run("DELETE FROM push_marks WHERE created_at < ? AND key NOT LIKE 'cx:%' AND key NOT LIKE 'cxs:%'", [before]);
}

const HALF_HOUR = /^(?:[01]\d|2[0-3]):(?:00|30)$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasExactKeys(o: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(o, k));
}

/** Formato de design §8.2: todos os tipos booleanos, horários `HH:MM` em passos de 30 min e diferentes entre si. */
export function isValidPushPrefs(v: unknown): v is PushPrefs {
  if (!isPlainObject(v) || !hasExactKeys(v, ['types', 'chatExcerpt', 'quiet'])) return false;
  const { types, chatExcerpt, quiet } = v;
  if (!isPlainObject(types) || !hasExactKeys(types, PUSH_TYPE_KEYS) || !PUSH_TYPE_KEYS.every((k) => typeof types[k] === 'boolean')) return false;
  if (typeof chatExcerpt !== 'boolean') return false;
  if (!isPlainObject(quiet) || !hasExactKeys(quiet, ['enabled', 'start', 'end'])) return false;
  const { enabled, start, end } = quiet;
  return typeof enabled === 'boolean' && typeof start === 'string' && typeof end === 'string' && HALF_HOUR.test(start) && HALF_HOUR.test(end) && start !== end;
}

/** `meta.push_prefs`; ausente ou inválido vale o padrão. */
export async function getPushPrefs(db: Exec): Promise<PushPrefs> {
  const raw = await getMeta(db, 'push_prefs');
  if (raw === null) return DEFAULT_PUSH_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isValidPushPrefs(parsed) ? parsed : DEFAULT_PUSH_PREFS;
  } catch {
    return DEFAULT_PUSH_PREFS;
  }
}

export async function setPushPrefs(db: Exec, prefs: PushPrefs): Promise<void> {
  if (!isValidPushPrefs(prefs)) throw new Error('invalid_prefs');
  await setMeta(db, 'push_prefs', JSON.stringify(prefs));
}

/** Ao menos um tipo ligado (parte da regra do conjunto ativo, design §17). */
export function anyPushTypeOn(prefs: PushPrefs): boolean {
  return PUSH_TYPE_KEYS.some((k) => prefs.types[k]);
}

export async function getPushActive(db: Exec): Promise<boolean> {
  return (await getMeta(db, 'push_active')) === '1';
}

/**
 * Grava `meta.push_active`. Com `false`, apaga na mesma transação os eventos pendentes e as marcas `cx:` e
 * `cxs:` (design §6.1): ligar o push depois não reenvia o passado, e o teto de avisos de conexão recomeça.
 */
export async function setPushActive(db: DbAdapter, active: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    await setMeta(tx, 'push_active', active ? '1' : '0');
    if (active) return;
    await tx.run('DELETE FROM push_events WHERE handled_at IS NULL');
    await tx.run("DELETE FROM push_marks WHERE key LIKE 'cx:%' OR key LIKE 'cxs:%'");
  });
}
