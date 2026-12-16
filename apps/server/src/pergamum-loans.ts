// Empréstimos do Meu Pergamum (design §16.2 e §16.3 da change add-push-notifications): sem agendador nem timer
// próprio, pega carona no fim da sincronização da Unipampa. Tudo que lê ou grava o refresh token passa pela
// `pergamumLock` do aluno; a ordem é sempre `students.withLock` por fora e a `pergamumLock` por dentro.
import {
  deleteMeta,
  getMeta,
  localDate,
  localTimeToUnix,
  PergamumAuthError,
  replaceLibraryLoans,
  setMeta,
  type DbAdapter,
  type PergamumAccountClient,
  type PergamumLoanKey,
  type PergamumRenewResult,
  type PergamumTokens,
} from '@faculdoug/core';
import type { Logger } from 'pino';
import type { PergamumTokenStore } from './credentials';

export type Lock = <T>(fn: () => Promise<T>) => Promise<T>;

export const PERGAMUM_PROBLEM_KEYS = [
  'pergamum_auth_problem',
  'pergamum_auth_since',
  'pergamum_fail_streak',
  'pergamum_fail_since',
] as const;
export const PERGAMUM_LOANS_SYNCED_AT = 'pergamum_loans_synced_at';

/** Teto de espera pela `pergamumLock` no login do app (design §16.2). */
export const LOGIN_LOCK_WAIT_MS = 5000;
const READ_EVERY_SECONDS = 6 * 3600;
/** A leitura de depois das 06:30 alimenta o aviso das 07:00. */
const MORNING_READ_MINUTES = 6 * 60 + 30;

export interface PergamumLoansOptions {
  db: DbAdapter;
  tokens: PergamumTokenStore;
  lock: Lock;
  client: () => PergamumAccountClient;
  logger: Logger;
}

/**
 * Roda `fn` sob a trava se ela vier em até `ms`; passado o teto, desiste (a função não roda depois) e devolve
 * `{ ok: false }`.
 */
export function withLockTimeout<T>(
  lock: Lock,
  fn: () => Promise<T>,
  ms: number,
): Promise<{ ok: true; value: T } | { ok: false }> {
  return new Promise((resolve, reject) => {
    let state: 'waiting' | 'running' | 'timedout' = 'waiting';
    const timer = setTimeout(() => {
      if (state !== 'waiting') return;
      state = 'timedout';
      resolve({ ok: false });
    }, ms);
    void lock(async () => {
      if (state === 'timedout') return;
      state = 'running';
      clearTimeout(timer);
      try {
        resolve({ ok: true, value: await fn() });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}

export class PergamumLoans {
  constructor(private readonly o: PergamumLoansOptions) {}

  /** Leitura pela carona da sincronização da Unipampa. Nunca lança: o agendador não cai por causa da biblioteca. */
  async maybeRun(now: number): Promise<void> {
    try {
      if (!(await this.due(now))) return;
      await this.o.lock(() => this.read(now));
    } catch (err) {
      this.o.logger.warn(
        { event: 'pergamum_loans_failed', error: err instanceof Error ? err.name : 'Error' },
        'falha ao ler os empréstimos',
      );
    }
  }

  /** Há token, não há problema de login e a última leitura está ausente, tem mais de 6 h ou é de antes das 06:30 de hoje. */
  private async due(now: number): Promise<boolean> {
    if (this.o.tokens.load() === null || (await getMeta(this.o.db, 'pergamum_auth_problem')) !== null)
      return false;
    const last = Number(await getMeta(this.o.db, PERGAMUM_LOANS_SYNCED_AT));
    if (!last) return true;
    const morning = localTimeToUnix(localDate(now), MORNING_READ_MINUTES);
    return now - last >= READ_EVERY_SECONDS || (last < morning && now >= morning);
  }

  /**
   * Passos 1 a 3 de §16.3: lê o token, faz o refresh e grava o token novo antes de qualquer outra chamada. Refresh
   * recusado com o mesmo token ainda no cofre apaga o token e marca `reconnect_required`. Supõe a trava tomada.
   * Devolve `null` sem token ou com o login recusado.
   */
  async refreshLocked(now: number): Promise<PergamumTokens | null> {
    const stored = this.o.tokens.load()?.refresh;
    if (!stored || (await getMeta(this.o.db, 'pergamum_auth_problem')) !== null) return null;
    let tokens: PergamumTokens;
    try {
      tokens = await this.o.client().refresh(stored);
    } catch (err) {
      if (!(err instanceof PergamumAuthError)) throw err;
      if (this.o.tokens.load()?.refresh === stored) {
        this.o.tokens.clear();
        await this.o.db.transaction(async (tx) => {
          await setMeta(tx, 'pergamum_auth_problem', 'reconnect_required');
          await setMeta(tx, 'pergamum_auth_since', String(now));
        });
      }
      return null;
    }
    this.o.tokens.save({ refresh: tokens.refreshToken, savedAt: now });
    return tokens;
  }

  /** Uma execução (passos 1 a 5), sob a trava. Falha que não é de login soma em `pergamum_fail_streak` e sobe. */
  private async read(now: number): Promise<void> {
    try {
      const tokens = await this.refreshLocked(now);
      if (tokens === null) return;
      await this.store(await this.o.client().loans(tokens.accessToken), now);
    } catch (err) {
      await this.failed(now);
      throw err;
    }
  }

  /** Troca o retrato e zera a sequência de falhas, numa transação. */
  async store(loans: Parameters<typeof replaceLibraryLoans>[1], now: number): Promise<void> {
    await this.o.db.transaction(async (tx) => {
      await replaceLibraryLoans(tx, loans);
      await setMeta(tx, PERGAMUM_LOANS_SYNCED_AT, String(now));
      await setMeta(tx, 'pergamum_fail_streak', '0');
    });
  }

  private async failed(now: number): Promise<void> {
    const streak = Number(await getMeta(this.o.db, 'pergamum_fail_streak')) || 0;
    await this.o.db.transaction(async (tx) => {
      await setMeta(tx, 'pergamum_fail_streak', String(streak + 1));
      if (streak === 0) await setMeta(tx, 'pergamum_fail_since', String(now));
    });
  }

  /**
   * Login do app: grava o refresh novo e limpa o estado de problema, esperando a trava por no máximo 5 s.
   * Passado o teto, o token novo é descartado e devolve `false`.
   */
  async storeLoginToken(refresh: string, now: number, waitMs = LOGIN_LOCK_WAIT_MS): Promise<boolean> {
    const r = await withLockTimeout(
      this.o.lock,
      async () => {
        this.o.tokens.save({ refresh, savedAt: now });
        await this.clearProblem();
      },
      waitMs,
    );
    return r.ok;
  }

  /** "Sair" e exclusão: apagam o token e as quatro metas de problema, sob a trava. */
  forget(): Promise<void> {
    return this.o.lock(async () => {
      this.o.tokens.clear();
      await this.clearProblem();
    });
  }

  private async clearProblem(): Promise<void> {
    await this.o.db.transaction(async (tx) => {
      for (const key of PERGAMUM_PROBLEM_KEYS) await deleteMeta(tx, key);
    });
  }

  /**
   * Renovação a pedido do aluno (design §16.4), toda sob a `pergamumLock`: refresh com o token gravado antes de tudo,
   * uma chamada de renovação com os itens e, depois, a releitura do retrato. Erros da renovação não mexem em
   * `pergamum_fail_streak` (só a releitura bem-sucedida o zera, como na sincronização).
   */
  renew(items: PergamumLoanKey[], now: number): Promise<RenewOutcome> {
    return this.o.lock(async () => {
      let tokens: PergamumTokens | null;
      try {
        tokens = await this.refreshLocked(now);
      } catch {
        return { kind: 'unavailable' };
      }
      if (tokens === null) return { kind: 'reconnect' };
      let results: PergamumRenewResult[];
      try {
        results = await this.o.client().renew(tokens.accessToken, items);
      } catch {
        return { kind: 'unknown' };
      }
      try {
        await this.store(await this.o.client().loans(tokens.accessToken), now);
      } catch {
        // o retrato antigo fica; a próxima sincronização corrige
      }
      return { kind: 'ok', results };
    });
  }
}

export type RenewOutcome =
  | { kind: 'ok'; results: PergamumRenewResult[] }
  | { kind: 'reconnect' }
  | { kind: 'unavailable' }
  | { kind: 'unknown' };
