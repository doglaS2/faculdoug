// Push do servidor (design §4.2 e §17 da change add-push-notifications): o envio, a presença, o conjunto ativo
// (alunos com ao menos uma inscrição e um tipo ligado), as vagas `pushSlots` e o relógio único de 5 min. Fora do
// conjunto ativo não há evento gravado, rodada, presença nem timer.
import { anyPushTypeOn, getPushActive, isAllowedPushEndpoint, getPushPrefs, setPushActive, testMessage, type PushPlan, type VapidKeys } from '@faculdoug/core';
import type { Logger } from 'pino';
import type { AppContext } from '../context';
import type { NodeDb } from '../db-node';
import { createSemaphore, type Semaphore } from '../semaphore';
import { PushDispatcher } from './dispatcher';
import { PushPresence } from './presence';
import { PushSender } from './sender';
import { hasSubscriptions } from './subscriptions';

/** Relógio dos avisos por horário (prazos, resumo, biblioteca, conexão): atraso máximo de 5 min. */
export const PUSH_CLOCK_MS = 5 * 60_000;
export const PUSH_SLOTS = 2;

/** O pedaço do `Students` que o push usa: nunca abre contexto. */
export interface OpenContexts {
  /** O contexto aberto do aluno, sem abrir. */
  peek(userId: string): AppContext | null;
  /** Toma o lock do aluno e passa só o contexto que já está aberto, ou `null` (§17: `refreshActive` nunca abre contexto). */
  withLockIfOpen<T>(userId: string, fn: (ctx: AppContext | null) => Promise<T>): Promise<T>;
}

export interface ServerPushOptions {
  registry: NodeDb;
  keys: VapidKeys;
  subject: string;
  testOrigin: string | null;
  logger: Logger;
  contexts: () => OpenContexts;
  fetch?: typeof globalThis.fetch;
}

export class ServerPush {
  readonly sender: PushSender;
  readonly presence = new PushPresence();
  readonly active = new Set<string>();
  readonly slots: Semaphore = createSemaphore(PUSH_SLOTS);
  readonly publicKey: string;
  readonly testOrigin: string | null;
  /** Alunos que viram 404/410 numa rodada: a reavaliação roda depois, desacoplada. */
  private readonly goneSeen = new Set<string>();
  /** Último "Enviar teste" de cada aluno (segundos), na memória. */
  readonly lastTest = new Map<string, number>();
  private clock: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(private readonly o: ServerPushOptions) {
    this.publicKey = o.keys.publicKey;
    this.testOrigin = o.testOrigin;
    this.sender = new PushSender({
      registry: o.registry,
      keys: o.keys,
      subject: o.subject,
      testOrigin: o.testOrigin,
      logger: o.logger,
      fetch: o.fetch,
      // Dentro de uma rodada não se toma lock nem se espera nada: só a marca na memória (§17).
      onGone: (userId) => this.goneSeen.add(userId),
    });
  }

  /** Despachante do contexto que está abrindo, ligado ao conjunto ativo. */
  dispatcherFor(ctx: AppContext): PushDispatcher {
    const { userId } = ctx;
    return new PushDispatcher({
      userId,
      db: ctx.db,
      logger: ctx.logger,
      isActive: () => this.active.has(userId),
      hasSession: () => ctx.sessions.load() !== null,
      authProblem: () => ctx.authProblem,
      slots: this.slots,
      presenceAt: () => this.presence.at(userId),
      send: (plan: PushPlan) => this.sendPlan(userId, plan),
      afterRound: () => {
        if (this.goneSeen.delete(userId)) this.refreshLater(userId);
      },
    });
  }

  private async sendPlan(userId: string, plan: PushPlan): Promise<void> {
    if (plan.message) await this.sender.send(userId, plan.message, plan.ttl === undefined ? {} : { ttl: plan.ttl });
  }

  /** Aluno apagado: sai do conjunto ativo, da presença e do controle de teste. */
  forget(userId: string): void {
    this.active.delete(userId);
    this.presence.forget(userId);
    this.lastTest.delete(userId);
  }

  /** `void refreshActive(...)`, com o erro só no log. */
  refreshLater(userId: string): void {
    void this.refreshActive(userId).catch((err: unknown) =>
      this.o.logger.warn({ event: 'push_active_failed', error: err instanceof Error ? err.name : 'Error' }, 'falha ao reavaliar o push do aluno'),
    );
  }

  /**
   * Reavalia o aluno sob o lock dele, só com o contexto já aberto: fechado (ou com o despachante fechado), não toca a
   * base, e a próxima abertura reconcilia.
   */
  refreshActive(userId: string): Promise<void> {
    return this.o.contexts().withLockIfOpen(userId, async (ctx) => {
      if (ctx === null || ctx.push === null || ctx.push.closed) {
        this.active.delete(userId);
        return;
      }
      await this.reconcile(ctx);
    });
  }

  /** Calcula se o aluno está no conjunto ativo, atualiza o Set e grava `meta.push_active` quando diverge (§17). */
  async reconcile(ctx: AppContext): Promise<void> {
    const active = (await hasSubscriptions(this.o.registry, ctx.userId)) && anyPushTypeOn(await getPushPrefs(ctx.db));
    if (active) this.active.add(ctx.userId);
    else {
      this.active.delete(ctx.userId);
      this.presence.forget(ctx.userId);
    }
    if ((await getPushActive(ctx.db)) !== active) await setPushActive(ctx.db, active);
  }

  /** Uma volta do relógio: só os alunos do conjunto ativo com contexto aberto, um por vez. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const contexts = this.o.contexts();
      for (const userId of [...this.active]) await contexts.peek(userId)?.push?.dispatch();
    } finally {
      this.ticking = false;
    }
  }

  startClock(): void {
    if (this.clock !== null) return;
    this.clock = setInterval(() => void this.tick(), PUSH_CLOCK_MS);
    this.clock.unref();
  }

  stopClock(): void {
    if (this.clock !== null) clearInterval(this.clock);
    this.clock = null;
  }
}

/** Teste no máximo a cada 30 s por aluno (§9.3). */
export const TEST_MIN_INTERVAL_SECONDS = 30;

/** O push visto pelo app de um aluno: tudo preso ao `userId` dele, sem o registro (§9.2). */
export interface StudentPush {
  readonly publicKey: string;
  /** A lista fechada de §5.2, com a origem de teste do servidor. */
  allowsEndpoint(url: string): boolean;
  /** Reavalia o conjunto ativo do aluno (inscrição, remoção, preferências). */
  refresh(): Promise<void>;
  /** "Enviar teste" para um aparelho do aluno; `too_soon` com menos de 30 s do último. */
  sendTest(deviceId: string, now: number): Promise<{ delivered: boolean } | 'too_soon'>;
  /** Presença do app visível; fora do conjunto ativo não guarda nada. */
  touchPresence(now: number): void;
}

export function studentPush(push: ServerPush, userId: string): StudentPush {
  return {
    publicKey: push.publicKey,
    allowsEndpoint: (url) => isAllowedPushEndpoint(url, push.testOrigin),
    refresh: () => push.refreshActive(userId),
    async sendTest(deviceId, now) {
      const last = push.lastTest.get(userId);
      if (last !== undefined && now - last < TEST_MIN_INTERVAL_SECONDS) return 'too_soon';
      push.lastTest.set(userId, now);
      const r = await push.sender.send(userId, testMessage(), { deviceId });
      if (r.gone > 0) await push.refreshActive(userId);
      return { delivered: r.ok > 0 };
    },
    touchPresence(now) {
      if (push.active.has(userId)) push.presence.touch(userId, now);
    },
  };
}
