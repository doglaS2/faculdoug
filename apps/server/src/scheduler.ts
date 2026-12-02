// Agendador de sincronização (design.md §7.5): 5 s após iniciar, depois a cada 30 min, uma execução
// por vez. Também é o `SyncGate` de `DELETE /api/session`: trava, aborta e espera a execução em curso.
import type { UnipampaSource } from '@faculdoug/core';

export const FIRST_RUN_DELAY_MS = 5000;
export const SYNC_INTERVAL_MS = 1_800_000;

export type RunReason = 'auto' | 'manual' | 'session' | 'resume';

/** Executa uma sincronização; deve conferir o `signal` entre requisições e nunca lançar. */
export type SyncRunner = (opts: { sources?: UnipampaSource[]; signal: AbortSignal }) => Promise<void>;

export interface SchedulerOptions {
  runner: SyncRunner;
  /** Há credencial? Sem ela, o ciclo não faz nada. */
  hasCredential: () => boolean;
  manualMinIntervalMs: number;
  /** Intervalo entre execuções automáticas. Padrão: `SYNC_INTERVAL_MS` (o agendador Google usa o seu). */
  intervalMs?: number;
  now?: () => number;
  onError?: (err: unknown) => void;
}

export type ManualResult = 'started' | 'already_running' | 'too_soon';

export class Scheduler {
  private current: Promise<void> | null = null;
  private controller: AbortController | null = null;
  /** Travas abertas por `lockAndWait` (contador: quem trava solta só a própria trava). */
  private locks = 0;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private lastManualAt: number | null = null;
  private nextAt: number | null = null;
  /** Fontes pedidas durante uma execução; rodam quando ela termina (§7.4). */
  private pending: Set<UnipampaSource> | null = null;
  private readonly now: () => number;
  private readonly intervalMs: number;

  constructor(private readonly opts: SchedulerOptions) {
    this.now = opts.now ?? (() => Date.now());
    this.intervalMs = opts.intervalMs ?? SYNC_INTERVAL_MS;
  }

  get running(): boolean {
    return this.current !== null;
  }

  /** Próxima execução automática (ms), ou `null` se o agendador não está ativo. */
  get nextRunAt(): number | null {
    return this.nextAt;
  }

  start(): void {
    this.stopTimers();
    const started = this.now();
    if (this.opts.hasCredential()) {
      this.nextAt = started + FIRST_RUN_DELAY_MS;
      this.timeout = setTimeout(() => {
        this.timeout = null;
        this.nextAt = started + this.intervalMs;
        this.trigger('auto');
      }, FIRST_RUN_DELAY_MS);
    } else {
      this.nextAt = started + this.intervalMs;
    }
    this.interval = setInterval(() => {
      this.nextAt = this.now() + this.intervalMs;
      this.trigger('auto');
    }, this.intervalMs);
  }

  /** Para os timers, aborta a execução em curso e espera ela terminar. */
  async stop(): Promise<void> {
    this.stopTimers();
    this.nextAt = null;
    this.pending = null;
    this.controller?.abort();
    await this.idle();
  }

  /** Espera a execução em curso (se houver) terminar. */
  async idle(): Promise<void> {
    while (this.current) await this.current;
  }

  /** `POST /api/sync`: 409 durante execução, 429 abaixo do intervalo mínimo entre execuções manuais. */
  manual(): ManualResult {
    if (this.running || this.isLocked) return 'already_running';
    const t = this.now();
    if (this.lastManualAt !== null && t - this.lastManualAt < this.opts.manualMinIntervalMs) return 'too_soon';
    // Sem credencial não há o que sincronizar: nada inicia e o intervalo manual não é consumido.
    if (!this.trigger('manual')) return 'already_running';
    this.lastManualAt = t;
    return 'started';
  }

  /** Dispara uma execução (se nenhuma estiver rodando). Devolve `false` quando não iniciou. */
  trigger(_reason: RunReason, sources?: UnipampaSource[]): boolean {
    if (this.running || this.isLocked || !this.opts.hasCredential()) return false;
    const controller = new AbortController();
    this.controller = controller;
    this.current = this.opts
      .runner({ sources, signal: controller.signal })
      .catch((err: unknown) => this.opts.onError?.(err))
      .finally(() => {
        this.current = null;
        if (this.controller === controller) this.controller = null;
        const pending = this.pending;
        this.pending = null;
        if (pending && !this.isLocked && !controller.signal.aborted) this.trigger('resume', [...pending]);
      });
    return true;
  }

  /**
   * Dispara as fontes pedidas; se uma execução estiver em curso, elas ficam pendentes e rodam
   * logo que ela termina (`POST /api/sync/resume`, §7.4).
   */
  triggerOrQueue(reason: RunReason, sources: UnipampaSource[]): void {
    if (this.trigger(reason, sources) || this.isLocked || !this.running) return;
    this.pending ??= new Set();
    for (const source of sources) this.pending.add(source);
  }

  // ---- SyncGate ----
  async lockAndWait(): Promise<void> {
    this.locks++;
    this.pending = null;
    this.controller?.abort();
    await this.idle();
  }

  unlock(): void {
    this.locks = Math.max(0, this.locks - 1);
  }

  private get isLocked(): boolean {
    return this.locks > 0;
  }

  private stopTimers(): void {
    if (this.timeout) clearTimeout(this.timeout);
    if (this.interval) clearInterval(this.interval);
    this.timeout = null;
    this.interval = null;
  }
}
