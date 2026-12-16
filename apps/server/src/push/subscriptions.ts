// Inscrições de push no registro (design §9.1 e §9.2 da change add-push-notifications): uma linha por endpoint,
// ligada a um aluno com exclusão em cascata. Quem tem o endpoint é o navegador: inscrever um endpoint de outro aluno
// troca o dono.
import { createHash } from 'node:crypto';
import { base64UrlDecode } from '@faculdoug/core';
import type { NodeDb } from '../db-node';

export const MAX_SUBSCRIPTIONS_PER_STUDENT = 10;
const LABEL_MAX = 40;
/** Inscrição sem envio bem-sucedido há 90 dias sai no trabalho diário (§17). */
export const STALE_SUBSCRIPTION_SECONDS = 90 * 86400;

export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  created_at: number;
  last_success_at: number | null;
}

export interface NewSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
}

/** `id` do aparelho: SHA-256 hex do endpoint (o navegador calcula o mesmo). */
export function subscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint, 'utf8').digest('hex');
}

function decodedLength(b64url: string): number | null {
  if (!/^[A-Za-z0-9_-]+$/.test(b64url)) return null;
  try {
    return base64UrlDecode(b64url).length;
  } catch {
    return null;
  }
}

/** `p256dh`: 65 bytes começando com 0x04; `auth`: 16 bytes; os dois em base64url. */
export function validSubscriptionKeys(p256dh: string, auth: string): boolean {
  if (decodedLength(p256dh) !== 65 || decodedLength(auth) !== 16) return false;
  return base64UrlDecode(p256dh)[0] === 4;
}

/** Rótulo do aparelho, até 40 caracteres. */
export function cleanLabel(label: string): string {
  return Array.from(label.trim()).slice(0, LABEL_MAX).join('') || 'Navegador';
}

export function listSubscriptions(db: Pick<NodeDb, 'all'>, userId: string): Promise<PushSubscriptionRow[]> {
  return db.all<PushSubscriptionRow>('SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY created_at, id', [userId]);
}

/**
 * Inscreve (ou reinscreve com chaves novas) o endpoint para o aluno. `created` é `false` só quando o endpoint já era
 * dele. Endpoint de outro aluno troca de dono, com data nova. Passou de 10, sai a mais antiga.
 */
export async function upsertSubscription(
  db: NodeDb,
  userId: string,
  sub: NewSubscription,
  now: number,
): Promise<{ id: string; created: boolean; previousOwner: string | null }> {
  const id = subscriptionId(sub.endpoint);
  const label = cleanLabel(sub.label);
  return db.transaction(async (tx) => {
    const existing = await tx.get<{ user_id: string }>('SELECT user_id FROM push_subscriptions WHERE id = ?', [id]);
    if (existing?.user_id === userId) {
      await tx.run('UPDATE push_subscriptions SET p256dh = ?, auth = ?, label = ? WHERE id = ?', [sub.p256dh, sub.auth, label, id]);
      return { id, created: false, previousOwner: null };
    }
    await tx.run('DELETE FROM push_subscriptions WHERE id = ?', [id]);
    await tx.run('INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id,
      userId,
      sub.endpoint,
      sub.p256dh,
      sub.auth,
      label,
      now,
    ]);
    await tx.run(
      `DELETE FROM push_subscriptions WHERE user_id = ? AND id NOT IN (
         SELECT id FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC, id = ? DESC, id DESC LIMIT ?)`,
      [userId, userId, id, MAX_SUBSCRIPTIONS_PER_STUDENT],
    );
    return { id, created: true, previousOwner: existing?.user_id ?? null };
  });
}

/** Remove a inscrição só se ela for do aluno. */
export async function removeSubscription(db: Pick<NodeDb, 'run'>, userId: string, id: string): Promise<boolean> {
  return (await db.run('DELETE FROM push_subscriptions WHERE id = ? AND user_id = ?', [id, userId])).changes > 0;
}

export async function removeAllSubscriptions(db: Pick<NodeDb, 'run'>, userId: string): Promise<number> {
  return (await db.run('DELETE FROM push_subscriptions WHERE user_id = ?', [userId])).changes;
}

/** 404 ou 410 do serviço de push (§5.3). */
export async function removeGoneSubscription(db: Pick<NodeDb, 'run'>, id: string): Promise<void> {
  await db.run('DELETE FROM push_subscriptions WHERE id = ?', [id]);
}

export async function markSubscriptionSuccess(db: Pick<NodeDb, 'run'>, id: string, now: number): Promise<void> {
  await db.run('UPDATE push_subscriptions SET last_success_at = ? WHERE id = ?', [now, id]);
}

export async function usersWithSubscriptions(db: Pick<NodeDb, 'all'>): Promise<string[]> {
  return (await db.all<{ user_id: string }>('SELECT DISTINCT user_id FROM push_subscriptions')).map((r) => r.user_id);
}

export async function hasSubscriptions(db: Pick<NodeDb, 'get'>, userId: string): Promise<boolean> {
  return (await db.get('SELECT 1 FROM push_subscriptions WHERE user_id = ? LIMIT 1', [userId])) !== undefined;
}

/** Apaga as inscrições sem envio bem-sucedido há 90 dias; devolve os alunos afetados. */
export async function deleteStaleSubscriptions(db: NodeDb, now: number): Promise<string[]> {
  const cutoff = now - STALE_SUBSCRIPTION_SECONDS;
  return db.transaction(async (tx) => {
    const users = (await tx.all<{ user_id: string }>('SELECT DISTINCT user_id FROM push_subscriptions WHERE COALESCE(last_success_at, created_at) < ?', [cutoff])).map((r) => r.user_id);
    await tx.run('DELETE FROM push_subscriptions WHERE COALESCE(last_success_at, created_at) < ?', [cutoff]);
    return users;
  });
}

/** As funções presas a um aluno, para o contexto dele (§9.2): o app do aluno continua sem acesso ao registro. */
export interface StudentSubscriptions {
  list(): Promise<PushSubscriptionRow[]>;
  upsert(sub: NewSubscription, now: number): Promise<{ id: string; created: boolean }>;
  remove(id: string): Promise<boolean>;
  removeAll(): Promise<number>;
}

/** `onOwnerChange`: o aparelho era de outro aluno, que precisa ser reavaliado (sem expor quem era ao app do aluno). */
export function studentSubscriptions(db: NodeDb, userId: string, onOwnerChange: (previousOwner: string) => Promise<void> = () => Promise.resolve()): StudentSubscriptions {
  return {
    list: () => listSubscriptions(db, userId),
    upsert: async (sub, now) => {
      const { id, created, previousOwner } = await upsertSubscription(db, userId, sub, now);
      if (previousOwner !== null) await onOwnerChange(previousOwner);
      return { id, created };
    },
    remove: (id) => removeSubscription(db, userId, id),
    removeAll: () => removeAllSubscriptions(db, userId),
  };
}
