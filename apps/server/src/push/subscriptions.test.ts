// Inscrições por aluno e aparelho (design §9.2 da change add-push-notifications).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base64UrlEncode } from '@faculdoug/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NodeDb } from '../db-node';
import { openRegistry } from '../registry/db';
import { deleteUser, insertUser } from '../registry/users';
import {
  cleanLabel,
  deleteStaleSubscriptions,
  listSubscriptions,
  markSubscriptionSuccess,
  removeAllSubscriptions,
  removeSubscription,
  studentSubscriptions,
  subscriptionId,
  upsertSubscription,
  usersWithSubscriptions,
  validSubscriptionKeys,
} from './subscriptions';

const P256DH = base64UrlEncode(new Uint8Array([4, ...new Array<number>(64).fill(7)]));
const AUTH = base64UrlEncode(new Uint8Array(16).fill(3));
const sub = (n: number) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${n}`, p256dh: P256DH, auth: AUTH, label: 'Windows · Chrome' });

let dir: string;
let db: NodeDb;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-subs-'));
  db = await openRegistry(dir);
  await insertUser(db, { id: 'a', matricula: '0000000000', now: 1 });
  await insertUser(db, { id: 'b', matricula: '0000000001', now: 1 });
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('inscrições', () => {
  it('id é o SHA-256 hex do endpoint; a reinscrição do mesmo aluno troca só as chaves', async () => {
    const first = await upsertSubscription(db, 'a', sub(1), 10);
    expect(first).toEqual({ id: subscriptionId(sub(1).endpoint), created: true, previousOwner: null });
    expect(first.id).toMatch(/^[0-9a-f]{64}$/);
    const again = await upsertSubscription(db, 'a', { ...sub(1), auth: base64UrlEncode(new Uint8Array(16).fill(9)) }, 20);
    expect(again.created).toBe(false);
    const [row] = await listSubscriptions(db, 'a');
    expect(row).toMatchObject({ created_at: 10, auth: base64UrlEncode(new Uint8Array(16).fill(9)) });
  });

  it('aparelho compartilhado troca de dono: só B fica com ele', async () => {
    await upsertSubscription(db, 'a', sub(1), 10);
    await markSubscriptionSuccess(db, subscriptionId(sub(1).endpoint), 15);
    expect((await upsertSubscription(db, 'b', sub(1), 20)).created).toBe(true);
    expect(await listSubscriptions(db, 'a')).toEqual([]);
    expect(await listSubscriptions(db, 'b')).toEqual([expect.objectContaining({ user_id: 'b', created_at: 20, last_success_at: null })]);
  });

  it('o 11º aparelho apaga o mais antigo', async () => {
    for (let i = 1; i <= 10; i++) await upsertSubscription(db, 'a', sub(i), i);
    await upsertSubscription(db, 'b', sub(99), 1);
    await upsertSubscription(db, 'a', sub(11), 11);
    const endpoints = (await listSubscriptions(db, 'a')).map((r) => r.endpoint);
    expect(endpoints).toHaveLength(10);
    expect(endpoints).not.toContain(sub(1).endpoint);
    expect(endpoints).toContain(sub(11).endpoint);
    expect(await listSubscriptions(db, 'b')).toHaveLength(1);
  });

  it('remover só o próprio; removeAll; cascata ao apagar o aluno', async () => {
    await upsertSubscription(db, 'a', sub(1), 1);
    await upsertSubscription(db, 'b', sub(2), 1);
    expect(await removeSubscription(db, 'a', subscriptionId(sub(2).endpoint))).toBe(false);
    expect(await listSubscriptions(db, 'b')).toHaveLength(1);
    const scoped = studentSubscriptions(db, 'a');
    await scoped.upsert(sub(3), 2);
    expect(await scoped.removeAll()).toBe(2);
    expect(await removeAllSubscriptions(db, 'a')).toBe(0);
    expect(await usersWithSubscriptions(db)).toEqual(['b']);
    await deleteUser(db, 'b');
    expect(await usersWithSubscriptions(db)).toEqual([]);
  });

  it('inscrições paradas há 90 dias saem e devolvem os alunos', async () => {
    const day = 86400;
    const now = 200 * day;
    await upsertSubscription(db, 'a', sub(1), now - 91 * day);
    await upsertSubscription(db, 'a', sub(2), now - 100 * day);
    await markSubscriptionSuccess(db, subscriptionId(sub(2).endpoint), now - day);
    await upsertSubscription(db, 'b', sub(3), now - 10 * day);
    expect(await deleteStaleSubscriptions(db, now)).toEqual(['a']);
    expect((await listSubscriptions(db, 'a')).map((r) => r.endpoint)).toEqual([sub(2).endpoint]);
  });

  it('chaves e rótulo', () => {
    expect(validSubscriptionKeys(P256DH, AUTH)).toBe(true);
    expect(validSubscriptionKeys(base64UrlEncode(new Uint8Array(65).fill(5)), AUTH)).toBe(false);
    expect(validSubscriptionKeys(P256DH, base64UrlEncode(new Uint8Array(15)))).toBe(false);
    expect(validSubscriptionKeys('não+é/base64', AUTH)).toBe(false);
    expect(cleanLabel('x'.repeat(50))).toHaveLength(40);
    expect(cleanLabel('  ')).toBe('Navegador');
  });
});
