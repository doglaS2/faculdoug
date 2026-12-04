// Backup diário do banco (design §7 e §12 da change add-vps-hosting), num diretório temporário.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runBackup } from './backup';

const POSIX = process.platform !== 'win32';
const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));
const NOW = new Date('2026-12-04T04:00:00Z');

let root: string;
let dataDir: string;
let backupDir: string;

/** Banco em WAL, como o do app (db-node.ts), com `n` linhas. */
function seed(n: number): void {
  const db = new Database(join(dataDir, 'faculdoug.db'));
  db.pragma('journal_mode = WAL');
  db.exec('CREATE TABLE IF NOT EXISTS notas (id INTEGER PRIMARY KEY, texto TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO notas (texto) VALUES (?)');
  db.transaction(() => {
    for (let i = 0; i < n; i++) insert.run(`nota ${i}`);
  })();
  db.close();
}

function rowsOf(path: string): { id: number; texto: string }[] {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    return db.prepare('SELECT id, texto FROM notas ORDER BY id').all() as { id: number; texto: string }[];
  } finally {
    db.close();
  }
}

const backups = () => readdirSync(backupDir).sort();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'faculdoug-backup-'));
  dataDir = join(root, 'data');
  backupDir = join(root, 'backup');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('runBackup', () => {
  it('grava faculdoug-YYYY-MM-DD.db legível, com as mesmas linhas do banco', () => {
    seed(25);
    const path = runBackup({ dataDir, backupDir, now: NOW });
    expect(path).toBe(join(backupDir, 'faculdoug-2026-12-04.db'));
    expect(backups()).toEqual(['faculdoug-2026-12-04.db']);
    expect(rowsOf(path)).toEqual(rowsOf(join(dataDir, 'faculdoug.db')));
    expect(rowsOf(path)).toHaveLength(25);
  });

  it('copia o que está só no WAL, ainda sem checkpoint', () => {
    seed(3);
    const writer = new Database(join(dataDir, 'faculdoug.db'));
    writer.pragma('journal_mode = WAL');
    writer.pragma('wal_autocheckpoint = 0');
    writer.prepare('INSERT INTO notas (texto) VALUES (?)').run('só no wal');
    try {
      expect(statSync(join(dataDir, 'faculdoug.db-wal')).size).toBeGreaterThan(0);
      const path = runBackup({ dataDir, backupDir, now: NOW });
      expect(rowsOf(path).map((r) => r.texto)).toContain('só no wal');
    } finally {
      writer.close();
    }
  });

  it('com outra conexão gravando no banco em WAL durante a cópia, o backup sai íntegro e consistente', async () => {
    seed(50000);
    const dbPath = join(dataDir, 'faculdoug.db');
    // Outra conexão, em outra thread, grava sem parar enquanto o VACUUM INTO roda nesta.
    const worker = new Worker(
      `const { parentPort, workerData } = require('node:worker_threads');
       const Database = require(workerData.driver);
       const db = new Database(workerData.dbPath);
       db.pragma('journal_mode = WAL');
       db.pragma('busy_timeout = 5000');
       const insert = db.prepare('INSERT INTO notas (texto) VALUES (?)');
       let n = 0, stop = false;
       parentPort.on('message', () => { stop = true; });
       const tick = () => {
         if (stop) { db.close(); parentPort.postMessage(n); return; }
         for (let i = 0; i < 50; i++) insert.run('concorrente ' + n++);
         if (n === 50) parentPort.postMessage('started');
         setImmediate(tick);
       };
       tick();`,
      { eval: true, workerData: { dbPath, driver: createRequire(import.meta.url).resolve('better-sqlite3') } },
    );
    const started = new Promise<void>((resolve, reject) => {
      worker.on('error', reject);
      worker.on('message', (m) => m === 'started' && resolve());
    });
    const finished = new Promise<number>((resolve, reject) => {
      worker.on('error', reject);
      worker.on('message', (m) => typeof m === 'number' && resolve(m));
    });
    let path: string;
    let written: number;
    try {
      await started;
      path = runBackup({ dataDir, backupDir, now: NOW });
      worker.postMessage('stop');
      written = await finished;
    } finally {
      await worker.terminate();
    }

    const copy = new Database(path, { readonly: true, fileMustExist: true });
    try {
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
      const ids = (copy.prepare('SELECT id FROM notas ORDER BY id').all() as { id: number }[]).map((r) => r.id);
      // Retrato de um instante: as 50000 iniciais e um prefixo contínuo das gravações concorrentes.
      expect(ids.length).toBeGreaterThanOrEqual(50000);
      expect(ids.length).toBeLessThanOrEqual(50000 + written);
      expect(ids).toEqual(Array.from({ length: ids.length }, (_, i) => i + 1));
    } finally {
      copy.close();
    }
    expect(written).toBeGreaterThan(50);
  });

  it('um .tmp deixado por uma execução interrompida não impede o backup', () => {
    seed(5);
    writeFileSync(join(backupDir, 'faculdoug-2026-12-04.db.tmp'), 'resto de execução interrompida');
    const path = runBackup({ dataDir, backupDir, now: NOW });
    expect(rowsOf(path)).toHaveLength(5);
    expect(backups()).toEqual(['faculdoug-2026-12-04.db']);
  });

  it('o backup do mesmo dia substitui o anterior', () => {
    seed(5);
    runBackup({ dataDir, backupDir, now: NOW });
    seed(3);
    const path = runBackup({ dataDir, backupDir, now: new Date('2026-12-04T20:00:00Z') });
    expect(backups()).toEqual(['faculdoug-2026-12-04.db']);
    expect(rowsOf(path)).toHaveLength(8);
  });

  it('poda: com 7 backups de dias anteriores, ficam 7, o mais antigo sai, e o novo abre com as mesmas linhas', () => {
    seed(12);
    const old = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
    for (const day of old) writeFileSync(join(backupDir, `faculdoug-${day}.db`), 'antigo');
    writeFileSync(join(backupDir, 'outro-arquivo.txt'), 'não é backup');
    const path = runBackup({ dataDir, backupDir, now: NOW });
    expect(backups()).toEqual([...old.slice(1).map((d) => `faculdoug-${d}.db`), 'faculdoug-2026-12-04.db', 'outro-arquivo.txt']);
    expect(rowsOf(path)).toEqual(rowsOf(join(dataDir, 'faculdoug.db')));
  });

  it('keep menor poda pela ordem do nome', () => {
    seed(1);
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) writeFileSync(join(backupDir, `faculdoug-${day}.db`), 'antigo');
    runBackup({ dataDir, backupDir, keep: 2, now: NOW });
    expect(backups()).toEqual(['faculdoug-2026-12-03.db', 'faculdoug-2026-12-04.db']);
  });

  it('keep precisa ser um inteiro maior que zero, checado antes de abrir o banco', () => {
    seed(1);
    for (const keep of [0, -1, 1.5]) expect(() => runBackup({ dataDir, backupDir, keep, now: NOW })).toThrow(RangeError);
    expect(backups()).toEqual([]);
  });

  it('sem banco, lança e não cria arquivo', () => {
    expect(() => runBackup({ dataDir, backupDir, now: NOW })).toThrow();
    expect(backups()).toEqual([]);
    expect(existsSync(join(dataDir, 'faculdoug.db'))).toBe(false);
  });

  it.skipIf(!POSIX)('no POSIX, o backup tem modo 0600', () => {
    seed(1);
    const path = runBackup({ dataDir, backupDir, now: NOW });
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});

describe('node --import tsx src/backup.ts', () => {
  const run = (env: Record<string, string>) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'src/backup.ts'], {
      cwd: SERVER_DIR,
      env: { ...process.env, FACULDOUG_DATA_DIR: '', FACULDOUG_BACKUP_DIR: '', ...env },
      encoding: 'utf8',
      timeout: 60000,
    });

  it('sai com 0 e grava o backup; nada do conteúdo do banco vai para a saída', () => {
    seed(4);
    const r = run({ FACULDOUG_DATA_DIR: dataDir, FACULDOUG_BACKUP_DIR: backupDir });
    expect(r.status).toBe(0);
    expect(backups()).toHaveLength(1);
    expect(r.stdout + r.stderr).not.toContain('nota ');
  }, 60000);

  it('rodado por um caminho com link (como /opt num symlink), ainda grava o backup', () => {
    seed(2);
    const link = join(root, 'server-link');
    symlinkSync(SERVER_DIR, link, 'junction');
    const r = spawnSync(process.execPath, ['--import', 'tsx', join(link, 'src', 'backup.ts')], {
      cwd: link,
      env: { ...process.env, FACULDOUG_DATA_DIR: dataDir, FACULDOUG_BACKUP_DIR: backupDir },
      encoding: 'utf8',
      timeout: 60000,
    });
    expect(r.status).toBe(0);
    expect(backups()).toHaveLength(1);
  }, 60000);

  it('sai com 1 sem as variáveis ou sem banco', () => {
    expect(run({}).status).toBe(1);
    const r = run({ FACULDOUG_DATA_DIR: dataDir, FACULDOUG_BACKUP_DIR: backupDir });
    expect(r.status).toBe(1);
    expect(backups()).toEqual([]);
  }, 60000);
});
