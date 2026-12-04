// Backup diário do banco (design §7 da change add-vps-hosting). `VACUUM INTO` lê um retrato consistente mesmo com o
// app gravando em WAL. Executável com `node --import tsx src/backup.ts`, com FACULDOUG_DATA_DIR e FACULDOUG_BACKUP_DIR.
import { chmodSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const BACKUP_NAME = /^faculdoug-\d{4}-\d{2}-\d{2}\.db$/;

export interface BackupOptions {
  dataDir: string;
  backupDir: string;
  /** Quantos backups ficam, pelos nomes mais recentes. */
  keep?: number;
  now?: Date;
}

/** Grava `<backupDir>/faculdoug-YYYY-MM-DD.db` (data UTC), com modo 0600, e poda os antigos. Devolve o caminho. */
export function runBackup({ dataDir, backupDir, keep = 7, now = new Date() }: BackupOptions): string {
  if (!Number.isInteger(keep) || keep < 1) throw new RangeError('keep precisa ser um inteiro maior que zero');
  const target = join(backupDir, `faculdoug-${now.toISOString().slice(0, 10)}.db`);
  const tmp = `${target}.tmp`;
  // `VACUUM INTO` falha com o destino existente: sai o resto de uma execução interrompida.
  rmSync(tmp, { force: true });
  const db = new Database(join(dataDir, 'faculdoug.db'), { fileMustExist: true });
  try {
    db.pragma('busy_timeout = 5000');
    db.prepare('VACUUM INTO ?').run(tmp);
  } catch (err) {
    // Cópia parcial (ex.: disco cheio) não fica no diretório de backups.
    rmSync(tmp, { force: true });
    throw err;
  } finally {
    db.close();
  }
  chmodSync(tmp, 0o600);
  renameSync(tmp, target);
  const names = readdirSync(backupDir)
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .reverse();
  for (const name of names.slice(keep)) rmSync(join(backupDir, name), { force: true });
  return target;
}

/** Rodando como script? `import.meta.url` já vem resolvido, e `argv[1]` não: um symlink no caminho não pode pular o backup. */
function isMain(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  const dataDir = process.env.FACULDOUG_DATA_DIR;
  const backupDir = process.env.FACULDOUG_BACKUP_DIR;
  if (!dataDir || !backupDir) {
    console.error('Defina FACULDOUG_DATA_DIR e FACULDOUG_BACKUP_DIR.');
    process.exit(1);
  }
  try {
    const path = runBackup({ dataDir, backupDir });
    console.log(`Backup gravado: ${path}`);
  } catch (err) {
    // Só o nome e o código do erro: a mensagem do driver pode citar caminhos, e nada do banco vai para a saída.
    const code = (err as { code?: unknown }).code;
    console.error(`Backup falhou (${(err as Error).name}${typeof code === 'string' ? ` ${code}` : ''}).`);
    process.exit(1);
  }
}
