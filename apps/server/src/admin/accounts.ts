// Contas de administrador (design §9.1 da change add-multi-user-sessions). A CLI só lê o terminal e chama estas
// funções. Senha com scrypt; segredo TOTP selado com a chave derivada `admin:<id>`.
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { DbAdapter } from '@faculdoug/core';
import type { Context } from 'hono';
import { ADMIN_COOKIE, readCookie } from '../cookies';
import { sealString } from '../file-vault';
import { deriveKey } from '../master-key';
import { findAdminById, findAdminByUsername, insertAdmin, updateAdminPassword, updateAdminTotp, type AdminRow } from '../registry/admins';
import { findAppSession } from '../registry/app-sessions';
import type { ServerContext } from '../server-context';
import { base32Encode } from './totp';

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const KEYLEN = 32;

function scryptAsync(password: string, salt: Buffer, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, KEYLEN, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

/** Chave da entrada do TOTP selado: `sealString(deriveKey(masterKey, 'admin:<id>'), 'totp', segredo)`. */
export const adminTotpKey = (masterKey: Buffer, adminId: string): Buffer => deriveKey(masterKey, `admin:${adminId}`);

/** 20 bytes aleatórios em base32 RFC 4648 sem padding. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** `scrypt$32768$8$1$<salt base64>$<hash base64>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const parts = hash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashB64, 'base64');
  if (expected.length !== KEYLEN) return false;
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem }).catch(
    () => null,
  );
  return actual !== null && timingSafeEqual(actual, expected);
}

export async function createAdmin(registry: DbAdapter, masterKey: Buffer, a: { username: string; password: string; totpSecret: string }, now: number): Promise<void> {
  const id = randomBytes(16).toString('hex');
  await insertAdmin(registry, {
    id,
    username: a.username,
    passwordHash: await hashPassword(a.password),
    totpSealed: sealString(adminTotpKey(masterKey, id), 'totp', a.totpSecret),
    createdAt: now,
  });
}

async function requireAdmin(registry: DbAdapter, username: string) {
  const admin = await findAdminByUsername(registry, username);
  if (admin === null) throw new Error('admin inexistente');
  return admin;
}

export async function resetAdminTotp(registry: DbAdapter, masterKey: Buffer, username: string, totpSecret: string): Promise<void> {
  const admin = await requireAdmin(registry, username);
  await updateAdminTotp(registry, admin.id, sealString(adminTotpKey(masterKey, admin.id), 'totp', totpSecret));
}

/** Admin do cookie `faculdoug_admin` (design §9.3): sessão válida com `admin_id` não nulo. O cookie do aluno nunca é lido aqui. */
export async function authenticateAdmin(server: ServerContext, c: Context): Promise<{ admin: AdminRow; token: string } | null> {
  const token = readCookie(c, ADMIN_COOKIE);
  if (!token) return null;
  const session = await findAppSession(server.registry, token, Math.floor(Date.now() / 1000));
  if (session === null || session.adminId === null) return null;
  const admin = await findAdminById(server.registry, session.adminId);
  return admin === null ? null : { admin, token };
}

export async function resetAdminPassword(registry: DbAdapter, username: string, password: string): Promise<void> {
  const admin = await requireAdmin(registry, username);
  await updateAdminPassword(registry, admin.id, await hashPassword(password));
}
