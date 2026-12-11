// Acesso direto ao registro do servidor do E2E (design §17.1 da change add-multi-user-sessions), para simular termos
// desatualizados. O servidor relê o usuário a cada requisição, então a mudança vale na hora.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openNodeDb } from '../../../server/src/db-node';
import { DATA_DIR_FILE } from './admin';

export async function setTermsVersion(matricula: string, version: string): Promise<void> {
  let dataDir: string;
  try {
    dataDir = readFileSync(DATA_DIR_FILE, 'utf8').trim();
  } catch {
    throw new Error('dataDir do E2E ausente');
  }
  const db = openNodeDb(join(dataDir, 'registry.db'));
  try {
    await db.run('UPDATE users SET terms_version = ? WHERE matricula = ?', [version, matricula]);
  } finally {
    db.close();
  }
}
