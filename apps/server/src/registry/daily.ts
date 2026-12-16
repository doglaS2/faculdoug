// Trabalho diário do registro (design §8.7 da change add-multi-user-sessions): contas inativas, sessões vencidas,
// tentativas e avisos antigos, e diretórios de aluno órfãos.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { secureDeleteTree } from '../file-vault';
import type { ServerContext } from '../server-context';
import { deleteStaleSubscriptions } from '../push/subscriptions';
import { deleteStudent } from '../students';
import { deleteExpiredAppSessions } from './app-sessions';
import { deleteOldAttempts } from './login-attempts';
import { deleteOldServerAlerts } from './server-alerts';
import { listInactiveUserIds, listUsers } from './users';

const DAY_SECONDS = 86400;
const FIRST_RUN_MS = 60_000;
const INTERVAL_MS = 24 * 3_600_000;

function subdirectories(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

export async function runDailyJob(server: ServerContext, nowMs: number): Promise<void> {
  const { registry, logger } = server;
  const t = Math.floor(nowMs / 1000);
  for (const id of await listInactiveUserIds(registry, t - 180 * DAY_SECONDS)) {
    try {
      await deleteStudent(server, id, 'inactive');
    } catch {
      logger.error({ event: 'daily_job_error', step: 'inactive' }, 'falha ao apagar conta inativa');
    }
  }
  await deleteExpiredAppSessions(registry, t);
  await deleteOldAttempts(registry, t - DAY_SECONDS);
  await deleteOldServerAlerts(registry, t - 30 * DAY_SECONDS);
  // Inscrições de push sem envio bem-sucedido há 90 dias (add-push-notifications §17); quem perdeu a última sai do
  // conjunto ativo.
  // Uma reavaliação que falha só vai para o log: o resto do job diário segue.
  for (const userId of await deleteStaleSubscriptions(registry, t)) server.push?.refreshLater(userId);

  const usersDir = join(server.config.dataDir, 'users');
  const dirs = subdirectories(usersDir);
  if (dirs.length === 0) return;
  const known = new Set((await listUsers(registry)).map((u) => u.id));
  // Registro vazio com diretórios de aluno: algo está errado com o registro, e nada é apagado.
  if (known.size === 0) {
    logger.error({ event: 'daily_job_error', step: 'orphans', reason: 'registry_empty' }, 'registro vazio com diretórios de aluno');
    return;
  }
  for (const name of dirs) if (!known.has(name)) secureDeleteTree(join(usersDir, name));
}

/** Agenda `runDailyJob` 60 s depois e então a cada 24 h. Uma execução por vez. */
export function startDailyJob(server: ServerContext, now: () => number = () => Date.now()): { stop(): void } {
  let running = false;
  const run = () => {
    if (running) return;
    running = true;
    void runDailyJob(server, now())
      .catch((err: unknown) => server.logger.error({ event: 'daily_job_error', step: 'run', error: err instanceof Error ? err.name : 'Error' }, 'falha no trabalho diário'))
      .finally(() => {
        running = false;
      });
  };
  let interval: ReturnType<typeof setInterval> | null = null;
  const timeout = setTimeout(() => {
    run();
    interval = setInterval(run, INTERVAL_MS);
  }, FIRST_RUN_MS);
  return {
    stop() {
      clearTimeout(timeout);
      if (interval !== null) clearInterval(interval);
    },
  };
}
