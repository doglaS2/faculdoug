// Contextos abertos dos alunos (design §6.4 da change add-multi-user-sessions): um contexto e um app Hono por aluno,
// abertos sob demanda e sob o lock daquele aluno.
import { join } from 'node:path';
import { createLock, TERMS_VERSION } from '@faculdoug/core';
import type { Hono } from 'hono';
import { closeStudentContext, openStudentContext, type AppContext } from './context';
import { secureDeleteTree } from './file-vault';
import { deleteUser, findUserById, listUsersWithTerms } from './registry/users';
import { FIRST_RUN_DELAY_MS } from './scheduler';
import type { ServerContext, ServerContextOptions } from './server-context';
import { createStudentApp } from './student-app';

export class NotAuthenticated extends Error {
  override readonly name = 'NotAuthenticated';
}

/** Atraso da primeira sincronização do i-ésimo aluno aberto na inicialização. */
const STARTUP_FIRST_DELAY_MS = 5000;
const STARTUP_SPREAD_MS = 20000;

export class Students {
  private readonly entries = new Map<string, { ctx: AppContext; app: Hono }>();
  private readonly locks = new Map<string, ReturnType<typeof createLock>>();

  constructor(
    private readonly server: ServerContext,
    private readonly opts: ServerContextOptions,
  ) {}

  private lockFor(userId: string): ReturnType<typeof createLock> {
    let lock = this.locks.get(userId);
    if (!lock) {
      lock = createLock();
      this.locks.set(userId, lock);
    }
    return lock;
  }

  /** Supõe o lock tomado: devolve a entrada aberta ou abre o contexto do aluno. Sem linha em `users`: `NotAuthenticated`. */
  private async openLocked(userId: string, firstRunDelayMs?: number): Promise<{ ctx: AppContext; app: Hono }> {
    const existing = this.entries.get(userId);
    if (existing) return existing;
    const user = await findUserById(this.server.registry, userId);
    if (user === null) throw new NotAuthenticated();
    const ctx = await openStudentContext(
      this.server,
      { id: user.id, matricula: user.matricula },
      {
        syncRunner: this.opts.syncRunner,
        createMoodleClient: () => this.server.createMoodleClient(),
        createGuriClient: () => this.server.createGuriClient(),
        google: this.opts.google,
      },
    );
    const entry = { ctx, app: createStudentApp(ctx) };
    this.entries.set(userId, entry);
    try {
      await this.startIfAllowed(ctx, firstRunDelayMs);
    } catch (err) {
      // Sem a entrada no mapa, uma falha aqui não deixa a base aberta para trás (por exemplo, numa exclusão).
      this.entries.delete(userId);
      await closeStudentContext(ctx);
      throw err;
    }
    return entry;
  }

  /** Contexto aberto do aluno, abrindo se preciso, sob o lock do aluno. Sem linha em `users`: `NotAuthenticated`. */
  async get(userId: string): Promise<AppContext> {
    return (await this.lockFor(userId)(() => this.openLocked(userId))).ctx;
  }

  /** App Hono do aluno (seção 7.2), criado uma vez junto do contexto. */
  async app(userId: string): Promise<Hono> {
    return (await this.lockFor(userId)(() => this.openLocked(userId))).app;
  }

  /** O contexto aberto do aluno, sem abrir nem tomar o lock (o relógio do push, §17). */
  peek(userId: string): AppContext | null {
    return this.entries.get(userId)?.ctx ?? null;
  }

  /**
   * Toma o lock do aluno e passa só o contexto que já está no mapa, ou `null`, sem abrir (add-push-notifications §17):
   * depois de um `closeLocked`, nada reabre o contexto nem grava numa base fechada.
   */
  withLockIfOpen<T>(userId: string, fn: (ctx: AppContext | null) => Promise<T>): Promise<T> {
    return this.lockFor(userId)(() => fn(this.entries.get(userId)?.ctx ?? null));
  }

  /** Cópia da lista de contextos abertos. */
  open(): AppContext[] {
    return [...this.entries.values()].map((e) => e.ctx);
  }

  /** Inicia os agendadores do aluno se `startSchedulers` e os termos estão aceitos na versão atual. */
  async startIfAllowed(ctx: AppContext, firstRunDelayMs?: number): Promise<void> {
    if (this.opts.startSchedulers !== true) return;
    const user = await findUserById(this.server.registry, ctx.userId);
    if (user?.termsVersion !== TERMS_VERSION || ctx.scheduler.nextRunAt !== null) return;
    ctx.scheduler.start(firstRunDelayMs ?? FIRST_RUN_DELAY_MS);
    ctx.google.scheduler.start();
  }

  /**
   * Roda `fn` com o lock do aluno tomado e o contexto aberto (ou `null` se não há linha em `users`). Com
   * `onOpenError`, uma falha ao abrir o contexto também vira `null`, depois de chamá-lo (usado pela exclusão).
   */
  withLock<T>(userId: string, fn: (ctx: AppContext | null) => Promise<T>, onOpenError?: (err: unknown) => void): Promise<T> {
    return this.lockFor(userId)(async () => {
      let ctx: AppContext | null;
      try {
        ctx = (await this.openLocked(userId)).ctx;
      } catch (err) {
        if (!(err instanceof NotAuthenticated)) {
          if (onOpenError === undefined) throw err;
          onOpenError(err);
        }
        ctx = null;
      }
      return fn(ctx);
    });
  }

  /** Tira do mapa e fecha. Supõe o lock tomado. */
  async closeLocked(userId: string): Promise<void> {
    const entry = this.entries.get(userId);
    if (!entry) return;
    // Sai do mapa antes de fechar: o RU e o vigia não gravam numa base em fechamento.
    this.entries.delete(userId);
    await closeStudentContext(entry.ctx);
  }

  async closeAll(): Promise<void> {
    for (const userId of [...this.entries.keys()]) await this.lockFor(userId)(() => this.closeLocked(userId));
  }

  /** Abre na inicialização todos os usuários com termos atuais, por `created_at`, com atraso 5000 + i × 20000 ms. */
  async openAllAtStartup(): Promise<void> {
    const users = await listUsersWithTerms(this.server.registry, TERMS_VERSION);
    for (const [i, user] of users.entries()) {
      try {
        await this.lockFor(user.id)(() => this.openLocked(user.id, STARTUP_FIRST_DELAY_MS + i * STARTUP_SPREAD_MS));
      } catch (err) {
        // Um aluno com base ou cofre ilegível não derruba a inicialização dos outros; sem matrícula nem id no log.
        this.server.logger.error({ event: 'student_open_failed', error: err instanceof Error ? err.name : 'Error' }, 'falha ao abrir aluno');
      }
    }
  }
}

/**
 * Exclusão de aluno (design §8.8): com o contexto aberto, revoga e apaga o token Google, encerra as sessões da Unipampa e
 * fecha o contexto; depois apaga a linha (as sessões do app vão em cascata) e o diretório `users/<id>/`. Uma queda entre
 * apagar a linha e o diretório é limpa pelo trabalho diário.
 */
export async function deleteStudent(server: ServerContext, userId: string, reason: 'self' | 'admin' | 'inactive'): Promise<void> {
  await server.students.withLock(userId, async (ctx) => {
    if (ctx !== null) {
      await ctx.google.exclusive(async () => {
        // Os agendadores ficam travados: o contexto vai fechar.
        await Promise.all([ctx.syncGate.lockAndWait(), ctx.google.scheduler.lockAndWait()]);
        try {
          await ctx.google.forgetCredentials();
        } catch {
          server.logger.warn({ event: 'student_delete_step_failed', step: 'google' }, 'falha ao apagar a conta Google do aluno');
        }
        if (ctx.sessions.load() !== null) await Promise.all([ctx.moodle.logout(), ctx.guri.logout()]);
      });
      // Token do Meu Pergamum e estado de problema, sob a `pergamumLock` (add-push-notifications §16.2).
      try {
        await ctx.pergamumLoans.forget();
      } catch {
        server.logger.warn({ event: 'student_delete_step_failed', step: 'pergamum' }, 'falha ao apagar o token da biblioteca do aluno');
      }
      await server.students.closeLocked(userId);
    }
    await deleteUser(server.registry, userId);
    secureDeleteTree(join(server.config.dataDir, 'users', userId));
    // Sai do conjunto ativo e da memória do push (add-push-notifications §17).
    server.push?.forget(userId);
  }, () => {
    // Base ou cofre ilegível: a conta ainda é apagada, sem as etapas que dependem do contexto.
    server.logger.warn({ event: 'student_delete_step_failed', step: 'open' }, 'falha ao abrir o aluno para apagar');
  });
  server.logger.info({ event: 'student_deleted', reason }, 'conta de aluno apagada');
}
