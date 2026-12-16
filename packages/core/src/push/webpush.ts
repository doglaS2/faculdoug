// Web Push sobre WebCrypto, sem dependência (design §4.1 e §5.1 da change add-push-notifications):
// cifragem `aes128gcm` da RFC 8291 (registro único, rs = 4096) e JWT ES256 do VAPID da RFC 8292.
// Sem Buffer nem node:*, como o resto do core.
import { base64UrlDecode, base64UrlEncode } from '../google/oauth';
import type { PushMessage, PushSubscriptionKeys } from './types';

/** Tamanho do registro declarado no cabeçalho (RFC 8188). */
const RECORD_SIZE = 4096;
/** Teto do JSON em claro (design §5.1): cifrado, fica abaixo de 4096 bytes. */
export const PUSH_PLAINTEXT_MAX = 3000;
/** Validade do JWT do VAPID: 12 h (RFC 8292 §2). */
const VAPID_EXP_SECONDS = 43200;

const enc = new TextEncoder();

/** Tipos do WebCrypto que existem com e sem a lib DOM (o servidor compila só com os tipos do Node). */
export type WebCryptoKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
export interface WebCryptoKeyPair {
  privateKey: WebCryptoKey;
  publicKey: WebCryptoKey;
}
/** A parte da JWK EC que a chave VAPID usa. */
export interface VapidJwk {
  kty?: string;
  crv?: string;
  d?: string;
  x?: string;
  y?: string;
}

export interface VapidKeys {
  privateKey: WebCryptoKey;
  /** Ponto P-256 não comprimido (65 bytes) em base64url: o `applicationServerKey` do navegador. */
  publicKey: string;
}

export type PushUrgency = 'very-low' | 'low' | 'normal' | 'high';

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** Cópia com `ArrayBuffer` próprio, o tipo que o `crypto.subtle` aceita. */
function own(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', own(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: own(salt), info: own(info) },
    key,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

/** Importa a chave privada VAPID (JWK P-256) e deriva a pública. */
export async function vapidKeysFromJwk(jwk: VapidJwk): Promise<VapidKeys> {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y)
    throw new Error('vapid_key_invalid');
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', d: jwk.d, x: jwk.x, y: jwk.y },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const x = base64UrlDecode(jwk.x);
  const y = base64UrlDecode(jwk.y);
  if (x.length !== 32 || y.length !== 32) throw new Error('vapid_key_invalid');
  return { privateKey, publicKey: base64UrlEncode(concat(new Uint8Array([4]), x, y)) };
}

/**
 * Corpo `aes128gcm` (RFC 8291 §3.4), com um registro só e delimitador 0x02.
 * `salt` e `serverKeys` só vêm do teste do vetor da RFC; fora dele, são novos a cada chamada.
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  p256dh: string,
  auth: string,
  opts: { salt?: Uint8Array; serverKeys?: WebCryptoKeyPair } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = base64UrlDecode(p256dh);
  const authSecret = base64UrlDecode(auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('push_keys_invalid');
  if (authSecret.length !== 16) throw new Error('push_keys_invalid');
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const serverKeys =
    opts.serverKeys ??
    (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));

  const uaKey = await crypto.subtle.importKey(
    'raw',
    own(uaPublic),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, serverKeys.privateKey, 256),
  );
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeys.publicKey));

  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      concat(plaintext, new Uint8Array([2])),
    ),
  );

  const header = new Uint8Array(16 + 4 + 1);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

/** `vapid t=<jwt>, k=<chave pública>` (RFC 8292 §3), com `aud` = origem do endpoint. */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  subject: string,
  now: number,
): Promise<string> {
  const part = (o: object) => base64UrlEncode(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: now + VAPID_EXP_SECONDS, sub: subject })}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, enc.encode(unsigned)),
  );
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

/** `Topic` (RFC 8030 §5.4): os 32 primeiros caracteres do SHA-256 em base64url da `tag`. */
export async function pushTopic(tag: string): Promise<string> {
  return base64UrlEncode(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(tag)))).slice(0, 32);
}

/** JSON do aviso com no máximo `PUSH_PLAINTEXT_MAX` bytes: acima disso, o corpo é cortado com `…`. */
export function encodePushMessage(message: PushMessage): Uint8Array {
  const full = enc.encode(JSON.stringify(message));
  if (full.length <= PUSH_PLAINTEXT_MAX) return full;
  const chars = Array.from(message.body);
  let lo = 0;
  let hi = chars.length;
  let best = enc.encode(JSON.stringify({ ...message, body: '…' }));
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const bytes = enc.encode(JSON.stringify({ ...message, body: `${chars.slice(0, mid).join('')}…` }));
    if (bytes.length <= PUSH_PLAINTEXT_MAX) {
      best = bytes;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // título, URL e ações vêm limitados de messages.ts; se mesmo assim não couber, não envia.
  if (best.length > PUSH_PLAINTEXT_MAX) throw new Error('push_message_too_large');
  return best;
}

export interface PushRequest {
  url: string;
  headers: Record<
    'Content-Encoding' | 'Content-Type' | 'TTL' | 'Urgency' | 'Topic' | 'Authorization',
    string
  >;
  body: Uint8Array<ArrayBuffer>;
}

/** Requisição pronta para o `fetch`: corpo cifrado e cabeçalhos de design §5.1. */
export async function buildPushRequest(args: {
  subscription: PushSubscriptionKeys;
  payload: PushMessage;
  keys: VapidKeys;
  subject: string;
  now: number;
  ttl: number;
  urgency: PushUrgency;
  topic: string;
}): Promise<PushRequest> {
  const { subscription, payload, keys, subject, now, ttl, urgency, topic } = args;
  const body = await encryptPayload(encodePushMessage(payload), subscription.p256dh, subscription.auth);
  return {
    url: subscription.endpoint,
    headers: {
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(Number.isFinite(ttl) ? Math.max(0, Math.floor(ttl)) : 0),
      Urgency: urgency,
      Topic: await pushTopic(topic),
      Authorization: await vapidAuthorization(subscription.endpoint, keys, subject, now),
    },
    body,
  };
}
