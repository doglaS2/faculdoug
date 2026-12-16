// Despachante de push de um aluno (design §8 da change add-push-notifications): roda no fim das sincronizações e no
// relógio de 5 min do servidor, uma rodada por vez por aluno e no máximo 2 no servidor (`pushSlots`, §17).
import {
  getPushPrefs,
  inQuietHours,
  planRound,
  prunePushTables,
  type AuthProblems,
  type DbAdapter,
  type PushPlan,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import type { Semaphore } from '../semaphore';

export interface PushDispatcherOptions {
  userId: string;
  db: DbAdapter;
  logger: Logger;
  /** O aluno está no conjunto ativo (§17); fora dele, a rodada não toca a base. */
  isActive(): boolean;
  /** `ctx.sessions.load() !== null`. */
  hasSession(): boolean;
  /** Cópia de `ctx.authProblem`. */
  authProblem(): AuthProblems;
  /** `pushSlots`: no máximo 2 rodadas ao mesmo tempo no servidor. */
  slots: Semaphore;
  /** Último sinal de presença do app do aluno (segundos), ou `null`. */
  presenceAt(): number | null;
  /** Envia um aviso já gravado; falha não volta atrás (D8). */
  send(plan: PushPlan): Promise<void>;
  /** Depois do corpo da rodada e fora da promessa que `close()` aguarda (reavaliação do conjunto ativo, §17). */
  afterRound?(): void;
  now?(): number;
}

export class PushDispatcher {
  private round: Promise<void> | null = null;
  private closedFlag = false;

  constructor(private readonly o: PushDispatcherOptions) {}

  get closed(): boolean {
    return this.closedFlag;
  }

  /** Uma rodada; chamada durante outra é descartada. Nunca lança. */
  dispatch(): Promise<void> {
    if (this.closedFlag || this.round !== null || !this.o.isActive()) return Promise.resolve();
    const round = this.body().finally(() => {
      this.round = null;
    });
    this.round = round;
    return round.then(() => this.o.afterRound?.());
  }

  /** Marca o despachante como fechado e espera só o corpo da rodada em curso (passos 1 a 7). */
  async close(): Promise<void> {
    this.closedFlag = true;
    await this.round;
  }

  private async body(): Promise<void> {
    const release = await this.o.slots.acquire();
    if (release === null) return;
    try {
      // O contexto pode ter fechado enquanto esperava a vaga.
      if (this.closedFlag || !this.o.isActive()) return;
      const now = this.o.now?.() ?? Math.floor(Date.now() / 1000);
      const { db } = this.o;
      await prunePushTables(db, now);
      const input = { now, prefs: await getPushPrefs(db), hasSession: this.o.hasSession(), authProblem: { ...this.o.authProblem() } };
      if (inQuietHours(input.prefs.quiet, now)) return;
      const { plans, errors } = await planRound(db, input, this.o.presenceAt());
      for (const err of errors) this.failed(err);
      for (const plan of plans) {
        try {
          await this.o.send(plan);
        } catch (err) {
          this.failed(err);
        }
      }
    } catch (err) {
      this.failed(err);
    } finally {
      release();
    }
  }

  private failed(err: unknown): void {
    this.o.logger.warn({ event: 'push_dispatch_failed', error: err instanceof Error ? err.name : 'Error' }, 'falha na rodada de push');
  }
}
