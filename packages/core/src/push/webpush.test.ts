import { describe, expect, it } from 'vitest';
import { base64UrlDecode, base64UrlEncode } from '../google/oauth';
import {
  buildPushRequest,
  encodePushMessage,
  encryptPayload,
  PUSH_PLAINTEXT_MAX,
  pushTopic,
  vapidAuthorization,
  vapidKeysFromJwk,
  type VapidJwk,
  type WebCryptoKeyPair,
} from './webpush';
import type { PushMessage } from './types';

// RFC 8291 §5 (exemplo de cifragem).
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

/** Par ECDH P-256 a partir do `d` e do ponto público não comprimido. */
async function ecdhPair(d: string, pub: string): Promise<WebCryptoKeyPair> {
  const raw = base64UrlDecode(pub);
  const jwk: VapidJwk = {
    kty: 'EC',
    crv: 'P-256',
    d,
    x: base64UrlEncode(raw.slice(1, 33)),
    y: base64UrlEncode(raw.slice(33, 65)),
  };
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const publicKey = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(raw),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
  return { privateKey, publicKey };
}

async function testVapidJwk(): Promise<VapidJwk> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  return crypto.subtle.exportKey('jwk', pair.privateKey);
}

function decodeJwtPart(part: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part))) as Record<string, unknown>;
}

describe('encryptPayload', () => {
  it('reproduz o corpo cifrado do exemplo da RFC 8291 §5 byte a byte', async () => {
    const serverKeys = await ecdhPair(RFC.asPrivate, RFC.asPublic);
    const out = await encryptPayload(new TextEncoder().encode(RFC.plaintext), RFC.uaPublic, RFC.auth, {
      salt: base64UrlDecode(RFC.salt),
      serverKeys,
    });
    expect(base64UrlEncode(out)).toBe(RFC.body);
  });

  it('usa sal e chave efêmera novos a cada chamada', async () => {
    const plain = new TextEncoder().encode('oi');
    const a = await encryptPayload(plain, RFC.uaPublic, RFC.auth);
    const b = await encryptPayload(plain, RFC.uaPublic, RFC.auth);
    expect(base64UrlEncode(a.slice(0, 16))).not.toBe(base64UrlEncode(b.slice(0, 16)));
    // cabeçalho: sal (16) + rs (4) + idlen (1) + chave (65) + texto (2) + delimitador (1) + tag (16)
    expect(a.length).toBe(16 + 4 + 1 + 65 + 2 + 1 + 16);
    expect(Array.from(a.slice(16, 21))).toEqual([0, 0, 0x10, 0, 65]);
  });

  it('recusa chaves do navegador com tamanho errado', async () => {
    const plain = new TextEncoder().encode('oi');
    await expect(encryptPayload(plain, base64UrlEncode(new Uint8Array(10)), RFC.auth)).rejects.toThrow();
    await expect(encryptPayload(plain, RFC.uaPublic, base64UrlEncode(new Uint8Array(4)))).rejects.toThrow();
  });
});

describe('vapidKeysFromJwk e vapidAuthorization', () => {
  it('assina um JWT ES256 com aud, exp e sub, verificável pela chave pública', async () => {
    const keys = await vapidKeysFromJwk(await testVapidJwk());
    expect(base64UrlDecode(keys.publicKey)).toHaveLength(65);
    expect(base64UrlDecode(keys.publicKey)[0]).toBe(4);

    const header = await vapidAuthorization(
      'https://fcm.googleapis.com/fcm/send/abc',
      keys,
      'https://faculdoug.exemplo.org',
      1_800_000_000,
    );
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(m).not.toBeNull();
    const [jwt, k] = [m![1]!, m![2]!];
    expect(k).toBe(keys.publicKey);

    const [h, p, s] = jwt.split('.') as [string, string, string];
    expect(decodeJwtPart(h)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(decodeJwtPart(p)).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: 1_800_000_000 + 43200,
      sub: 'https://faculdoug.exemplo.org',
    });

    const pub = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(base64UrlDecode(k)),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pub,
      new Uint8Array(base64UrlDecode(s)),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });

  it('recusa JWK sem a parte privada', async () => {
    const jwk = await testVapidJwk();
    delete jwk.d;
    await expect(vapidKeysFromJwk(jwk)).rejects.toThrow();
  });
});

describe('buildPushRequest', () => {
  const message: PushMessage = {
    kind: 'test',
    title: 'Teste do FaculDoug',
    body: 'Os avisos chegam neste aparelho.',
    tag: 'teste',
    url: '/app/push',
    actions: [],
  };

  it('monta os cabeçalhos de design §5.1', async () => {
    const keys = await vapidKeysFromJwk(await testVapidJwk());
    const req = await buildPushRequest({
      subscription: {
        endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/x',
        p256dh: RFC.uaPublic,
        auth: RFC.auth,
      },
      payload: message,
      keys,
      subject: 'https://faculdoug.exemplo.org',
      now: 1_800_000_000,
      ttl: 60,
      urgency: 'high',
      topic: 'teste',
    });
    expect(req.url).toBe('https://updates.push.services.mozilla.com/wpush/v2/x');
    expect(req.headers['Content-Encoding']).toBe('aes128gcm');
    expect(req.headers['Content-Type']).toBe('application/octet-stream');
    expect(req.headers.TTL).toBe('60');
    expect(req.headers.Urgency).toBe('high');
    expect(req.headers.Topic).toBe(await pushTopic('teste'));
    expect(req.headers.Topic).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(req.headers.Authorization).toMatch(/^vapid t=.+, k=.+$/);
    expect(req.body.length).toBeLessThanOrEqual(4096);
  });

  it('corta o corpo do aviso até o JSON caber em 3000 bytes', async () => {
    const keys = await vapidKeysFromJwk(await testVapidJwk());
    const req = await buildPushRequest({
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/x',
        p256dh: RFC.uaPublic,
        auth: RFC.auth,
      },
      payload: { ...message, body: 'ã'.repeat(4000) },
      keys,
      subject: 'https://faculdoug.exemplo.org',
      now: 1_800_000_000,
      ttl: 60,
      urgency: 'normal',
      topic: 'teste',
    });
    // corpo cifrado = 86 de cabeçalho + texto + 1 de delimitador + 16 de tag
    expect(req.body.length - 86 - 1 - 16).toBeLessThanOrEqual(PUSH_PLAINTEXT_MAX);
  });
});

describe('pushTopic', () => {
  it('tem 32 caracteres base64url e é estável', async () => {
    const a = await pushTopic('prazo-2026-12-17');
    expect(a).toHaveLength(32);
    expect(a).toBe(await pushTopic('prazo-2026-12-17'));
    expect(a).not.toBe(await pushTopic('prazo-2026-12-18'));
  });
});

describe('encodePushMessage', () => {
  it('lança quando nem o corpo cortado cabe (título gigante)', () => {
    expect(() =>
      encodePushMessage({
        kind: 'test',
        title: 'x'.repeat(3100),
        body: 'b',
        tag: 't',
        url: '/app',
        actions: [],
      }),
    ).toThrow('push_message_too_large');
  });
});
