// Envio aos serviços de push (design §5 da change add-push-notifications): um POST por aparelho, cifrado e assinado,
// com `fetch` global (nunca o proxy do Moodle), sem seguir redirect, timeout de 5 s, até 4 aparelhos por vez e uma
// tentativa só (D8). O log nunca tem endpoint, chaves, corpo, título, texto nem identidade do aluno.
import { buildPushRequest, isAllowedPushEndpoint, type PushMessage, type PushUrgency, type VapidKeys } from '@faculdoug/core';
import type { Logger } from 'pino';
import type { NodeDb } from '../db-node';
import { listSubscriptions, markSubscriptionSuccess, removeGoneSubscription, type PushSubscriptionRow } from './subscriptions';

export const SEND_TIMEOUT_MS = 5000;
export const SEND_BATCH = 4;

/** `TTL` (s) e `Urgency` por tipo (design §5.1). O prazo de 2 h usa os segundos até o prazo, passados pelo despachante. */
export const DELIVERY: Record<PushMessage['kind'], { ttl: number; urgency: PushUrgency }> = {
  morning: { ttl: 14400, urgency: 'low' },
  deadline_24h: { ttl: 21600, urgency: 'normal' },
  deadline_2h: { ttl: 7200, urgency: 'high' },
  new_activity: { ttl: 86400, urgency: 'normal' },
  grade: { ttl: 86400, urgency: 'normal' },
  chat_dm: { ttl: 3600, urgency: 'high' },
  connection: { ttl: 86400, urgency: 'normal' },
  library: { ttl: 43200, urgency: 'normal' },
  test: { ttl: 60, urgency: 'high' },
};

export interface PushSendResult {
  devices: number;
  ok: number;
  gone: number;
}

export interface PushSenderOptions {
  registry: NodeDb;
  keys: VapidKeys;
  /** `sub` do JWT: a origem pública. */
  subject: string;
  testOrigin: string | null;
  logger: Logger;
  /** Algum aparelho do aluno respondeu 404/410 e saiu (a reavaliação do conjunto ativo fica com quem chamou). */
  onGone?: (userId: string) => void;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  /** Só os testes encurtam. */
  timeoutMs?: number;
}

type Outcome = 'ok' | 'gone' | 'failed';

export class PushSender {
  private readonly fetch: typeof globalThis.fetch;
  private readonly now: () => number;

  constructor(private readonly o: PushSenderOptions) {
    this.fetch = o.fetch ?? globalThis.fetch;
    this.now = o.now ?? (() => Math.floor(Date.now() / 1000));
  }

  /** Envia aos aparelhos do aluno, ou só a `deviceId` (o teste). `ttl` substitui o da tabela (prazo de 2 h). */
  async send(userId: string, message: PushMessage, opts: { deviceId?: string; ttl?: number } = {}): Promise<PushSendResult> {
    const all = await listSubscriptions(this.o.registry, userId);
    const devices = opts.deviceId === undefined ? all : all.filter((s) => s.id === opts.deviceId);
    const outcomes: Outcome[] = [];
    for (let i = 0; i < devices.length; i += SEND_BATCH) {
      outcomes.push(...(await Promise.all(devices.slice(i, i + SEND_BATCH).map((s) => this.one(s, message, opts.ttl)))));
    }
    const result = { devices: devices.length, ok: outcomes.filter((o) => o === 'ok').length, gone: outcomes.filter((o) => o === 'gone').length };
    this.o.logger.info({ event: 'push_sent', kind: message.kind, ...result }, 'push enviado');
    if (result.gone > 0) this.o.onGone?.(userId);
    return result;
  }

  private async one(sub: PushSubscriptionRow, message: PushMessage, ttl: number | undefined): Promise<Outcome> {
    const fail = (status: number | 'network' | 'timeout' | 'refused') => {
      this.o.logger.warn({ event: 'push_send_failed', status, kind: message.kind }, 'push recusado');
      return 'failed' as const;
    };
    // A lista fechada vale de novo no envio (§5.2).
    if (!isAllowedPushEndpoint(sub.endpoint, this.o.testOrigin)) return fail('refused');
    const delivery = DELIVERY[message.kind];
    let res: Response;
    try {
      const req = await buildPushRequest({
        subscription: { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
        payload: message,
        keys: this.o.keys,
        subject: this.o.subject,
        now: this.now(),
        ttl: ttl ?? delivery.ttl,
        urgency: delivery.urgency,
        topic: message.tag,
      });
      res = await this.fetch(req.url, { method: 'POST', headers: req.headers, body: req.body, redirect: 'manual', signal: AbortSignal.timeout(this.o.timeoutMs ?? SEND_TIMEOUT_MS) });
      void res.body?.cancel().catch(() => undefined);
    } catch (err) {
      return fail(err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'network');
    }
    if (res.status === 200 || res.status === 201 || res.status === 202) {
      await markSubscriptionSuccess(this.o.registry, sub.id, this.now());
      return 'ok';
    }
    if (res.status === 404 || res.status === 410) {
      await removeGoneSubscription(this.o.registry, sub.id);
      return 'gone';
    }
    return fail(res.status);
  }
}
