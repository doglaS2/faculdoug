import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../mock-unipampa/src/server';
import { createFetchHttpClient } from '../http/fetch-client';
import { GoogleApiError, GoogleAuthError, GoogleOAuthError } from './errors';
import {
  BASE_SCOPES,
  BASE64_DECODE_CHUNK_CHARS,
  base64UrlDecode,
  base64UrlEncode,
  buildAuthUrl,
  challengeFor,
  createPkce,
  decodeIdToken,
  exchangeCode,
  GOOGLE_FEATURES,
  googleEndpoints,
  grantedFeatures,
  IMPLEMENTED_FEATURES,
  missingFeatures,
  randomState,
  refreshAccessToken,
  requestedScopes,
  revokeToken,
} from './oauth';

let mock: RunningMock;
const http = createFetchHttpClient({ userAgent: 'test' });
const CLIENT = { clientId: 'mock-client.apps.googleusercontent.com', clientSecret: 'mock-secret' };
const REDIRECT = 'http://127.0.0.1:51999/api/google/callback';

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await http.send({ method: 'POST', url: `${mock.url}/__reset` });
});

const scenario = (name: string) =>
  http.send({ method: 'POST', url: `${mock.url}/__scenario`, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });

const endpoints = () => googleEndpoints(`${mock.url}/google`);

/** Faz o papel do navegador: abre a URL de autorização e lê o `code` do redirect para o loopback. */
async function authorizeCode(scopes: string[] = requestedScopes()) {
  const pkce = await createPkce();
  const state = randomState();
  const url = buildAuthUrl(endpoints(), { clientId: CLIENT.clientId, redirectUri: REDIRECT, scopes, challenge: pkce.challenge, state });
  const res = await fetch(url, { redirect: 'manual' });
  const location = new URL(res.headers.get('location')!);
  return { code: location.searchParams.get('code')!, verifier: pkce.verifier, state, location };
}

describe('base64url e PKCE', () => {
  it('base64url sem padding, ida e volta com bytes arbitrários', () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0xfe, 0x00, 0x3e, 0x3f]);
    const enc = base64UrlEncode(bytes);
    expect(enc).toBe('-__-AD4_');
    expect(enc).not.toMatch(/[=+/]/);
    expect([...base64UrlDecode(enc)]).toEqual([...bytes]);
    expect(new TextDecoder().decode(base64UrlDecode(base64UrlEncode(new TextEncoder().encode('ção'))))).toBe('ção');
  });

  it('challenge S256 de um verifier fixo (vetor do RFC 7636, apêndice B)', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('verifier de 32 bytes (43 caracteres), state de 16 bytes, sempre diferentes', async () => {
    const a = await createPkce();
    const b = await createPkce();
    expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.verifier).not.toBe(b.verifier);
    expect(a.challenge).toBe(await challengeFor(a.verifier));
    expect(randomState()).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(randomState()).not.toBe(randomState());
  });
});

describe('escopos e funcionalidades', () => {
  it('G5: agenda, e-mail, chat e pessoas implementados; o mapa tem as quatro funcionalidades', () => {
    expect(IMPLEMENTED_FEATURES).toEqual(['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura']);
    expect(Object.keys(GOOGLE_FEATURES)).toEqual(['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura']);
    expect(GOOGLE_FEATURES.leitura).toEqual(['https://www.googleapis.com/auth/chat.users.readstate']);
    expect(GOOGLE_FEATURES.conversas).toEqual(['https://www.googleapis.com/auth/chat.spaces.create']);
    expect(GOOGLE_FEATURES.pessoas).toEqual(['https://www.googleapis.com/auth/chat.memberships.readonly', 'https://www.googleapis.com/auth/directory.readonly']);
    expect(BASE_SCOPES).toEqual(['openid', 'email']);
    expect(requestedScopes()).toEqual([
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/chat.spaces.readonly',
      'https://www.googleapis.com/auth/chat.messages.readonly',
      'https://www.googleapis.com/auth/chat.messages.create',
      'https://www.googleapis.com/auth/chat.memberships.readonly',
      'https://www.googleapis.com/auth/directory.readonly',
      'https://www.googleapis.com/auth/chat.spaces.create',
      'https://www.googleapis.com/auth/chat.users.readstate',
    ]);
    expect(requestedScopes(['agenda', 'email'])).toEqual([
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/gmail.modify',
    ]);
  });

  it('grantedFeatures exige todos os escopos; missingFeatures usa as implementadas injetadas', () => {
    const narrow = ['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/calendar.readonly'];
    expect(grantedFeatures(narrow)).toEqual(['agenda']);
    expect(missingFeatures(narrow, ['agenda', 'email'])).toEqual(['email']);
    expect(missingFeatures(narrow)).toEqual(['email', 'chat', 'pessoas', 'conversas', 'leitura']);
    expect(missingFeatures(narrow, ['agenda'])).toEqual([]);
    const someChat = [...narrow, 'https://www.googleapis.com/auth/chat.spaces.readonly', 'https://www.googleapis.com/auth/chat.messages.readonly'];
    expect(grantedFeatures(someChat)).toEqual(['agenda']);
    expect(grantedFeatures([...someChat, 'https://www.googleapis.com/auth/chat.messages.create', 'https://www.googleapis.com/auth/gmail.modify'])).toEqual([
      'agenda',
      'email',
      'chat',
    ]);
    expect(grantedFeatures([])).toEqual([]);
    expect(missingFeatures([], ['agenda', 'email'])).toEqual(['agenda', 'email']);
  });

  it('G5: com só os escopos antigos (conexão anterior à G5), pessoas não é concedida e é a única que falta', () => {
    const old = [
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/chat.spaces.readonly',
      'https://www.googleapis.com/auth/chat.messages.readonly',
      'https://www.googleapis.com/auth/chat.messages.create',
    ];
    expect(grantedFeatures(old)).toEqual(['agenda', 'email', 'chat']);
    expect(grantedFeatures(old)).not.toContain('pessoas');
    expect(missingFeatures(old)).toEqual(['pessoas', 'conversas', 'leitura']);
    // um só dos dois escopos não basta
    expect(grantedFeatures([...old, 'https://www.googleapis.com/auth/directory.readonly'])).not.toContain('pessoas');
    expect(grantedFeatures([...old, ...GOOGLE_FEATURES.pessoas])).toEqual(['agenda', 'email', 'chat', 'pessoas']);
  });

  it('add-chat-search: sem chat.spaces.create, conversas não é concedida e é a única que falta', () => {
    const before = [
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/gmail.modify',
      ...GOOGLE_FEATURES.chat,
      ...GOOGLE_FEATURES.pessoas,
    ];
    expect(grantedFeatures(before)).toEqual(['agenda', 'email', 'chat', 'pessoas']);
    expect(missingFeatures(before)).toEqual(['conversas', 'leitura']);
    expect(grantedFeatures([...before, 'https://www.googleapis.com/auth/chat.spaces.create'])).toEqual(['agenda', 'email', 'chat', 'pessoas', 'conversas']);
    expect(requestedScopes()).toContain('https://www.googleapis.com/auth/chat.spaces.create');
  });

  it('add-chat-read-sync: sem chat.users.readstate, leitura não é concedida e é a única que falta', () => {
    const before = [
      'openid',
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/gmail.modify',
      ...GOOGLE_FEATURES.chat,
      ...GOOGLE_FEATURES.pessoas,
      ...GOOGLE_FEATURES.conversas,
    ];
    expect(missingFeatures(before)).toEqual(['leitura']);
    expect(grantedFeatures(before)).not.toContain('leitura');
    expect(grantedFeatures([...before, 'https://www.googleapis.com/auth/chat.users.readstate'])).toEqual(['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura']);
    expect(requestedScopes().at(-1)).toBe('https://www.googleapis.com/auth/chat.users.readstate');
  });
});

describe('endpoints e URL de autorização', () => {
  it('reais sem base e com prefixo do mock quando GOOGLE_BASE_URL existe', () => {
    expect(googleEndpoints()).toEqual({
      auth: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      revoke: 'https://oauth2.googleapis.com/revoke',
      calendar: 'https://www.googleapis.com/calendar/v3',
      gmail: 'https://gmail.googleapis.com/gmail/v1',
      chat: 'https://chat.googleapis.com/v1',
      people: 'https://people.googleapis.com/v1',
      chatUpload: 'https://chat.googleapis.com/upload/v1',
      gmailUpload: 'https://gmail.googleapis.com/upload/gmail/v1',
    });
    expect(googleEndpoints('http://127.0.0.1:4400/google/')).toEqual({
      auth: 'http://127.0.0.1:4400/google/oauth/auth',
      token: 'http://127.0.0.1:4400/google/oauth/token',
      revoke: 'http://127.0.0.1:4400/google/oauth/revoke',
      calendar: 'http://127.0.0.1:4400/google/calendar/v3',
      gmail: 'http://127.0.0.1:4400/google/gmail/v1',
      chat: 'http://127.0.0.1:4400/google/chat/v1',
      people: 'http://127.0.0.1:4400/google/people/v1',
      chatUpload: 'http://127.0.0.1:4400/google/chat/upload/v1',
      gmailUpload: 'http://127.0.0.1:4400/google/gmail/upload/v1',
    });
  });

  it('URL com todos os parâmetros de design §5.2', () => {
    const url = new URL(
      buildAuthUrl(googleEndpoints(), { clientId: 'x.apps.googleusercontent.com', redirectUri: 'http://127.0.0.1:5555', scopes: requestedScopes(), challenge: 'CH', state: 'ST' }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'x.apps.googleusercontent.com',
      redirect_uri: 'http://127.0.0.1:5555',
      response_type: 'code',
      scope: 'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.messages.readonly https://www.googleapis.com/auth/chat.messages.create https://www.googleapis.com/auth/chat.memberships.readonly https://www.googleapis.com/auth/directory.readonly https://www.googleapis.com/auth/chat.spaces.create https://www.googleapis.com/auth/chat.users.readstate',
      code_challenge: 'CH',
      code_challenge_method: 'S256',
      state: 'ST',
      prompt: 'select_account consent',
      access_type: 'offline',
    });
  });
});

describe('troca, refresh e revogação contra o mock', () => {
  it('troca o código: tokens, escopos devolvidos, email e sub do id_token', async () => {
    const { code, verifier } = await authorizeCode();
    const t = await exchangeCode(http, endpoints(), { ...CLIENT, code, verifier, redirectUri: REDIRECT });
    expect(t.accessToken).toMatch(/^mock-access-/);
    expect(t.refreshToken).toMatch(/^mock-refresh-/);
    expect(t.expiresIn).toBe(3600);
    expect(t.scopes.slice(0, 4)).toEqual(['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/gmail.modify']);
    expect(t.scopes).toHaveLength(11);
    expect(t.email).toBe('aluno.teste@unipampa.edu.br');
    expect(t.sub).toBe('100000000000000000001');
    expect(grantedFeatures(t.scopes)).toEqual(['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura']);
  });

  it('google-narrow-scope: com e-mail implementado (injetado), falta o e-mail', async () => {
    await scenario('google-narrow-scope');
    const { code, verifier } = await authorizeCode(requestedScopes(['agenda', 'email']));
    const t = await exchangeCode(http, endpoints(), { ...CLIENT, code, verifier, redirectUri: REDIRECT });
    expect(grantedFeatures(t.scopes)).toEqual(['agenda']);
    expect(missingFeatures(t.scopes, ['agenda', 'email'])).toEqual(['email']);
  });

  it('verifier errado vira GoogleOAuthError com o código do Google', async () => {
    const { code } = await authorizeCode();
    const err = await exchangeCode(http, endpoints(), { ...CLIENT, code, verifier: 'outro', redirectUri: REDIRECT }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleOAuthError);
    expect((err as GoogleOAuthError).code).toBe('invalid_grant');
  });

  it('refresh devolve access token novo; google-revoked vira GoogleAuthError reconnect_required', async () => {
    const { code, verifier } = await authorizeCode();
    const t = await exchangeCode(http, endpoints(), { ...CLIENT, code, verifier, redirectUri: REDIRECT });
    const r = await refreshAccessToken(http, endpoints(), { ...CLIENT, refreshToken: t.refreshToken });
    expect(r.accessToken).toMatch(/^mock-access-/);
    expect(r.accessToken).not.toBe(t.accessToken);
    expect(r.expiresIn).toBe(3600);
    await scenario('google-revoked');
    const err = await refreshAccessToken(http, endpoints(), { ...CLIENT, refreshToken: t.refreshToken }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleAuthError);
    expect((err as GoogleAuthError).code).toBe('reconnect_required');
  });

  it('revokeToken conta no mock e devolve true; falha de rede devolve false sem lançar', async () => {
    expect(await revokeToken(http, endpoints(), 'mock-refresh-x')).toBe(true);
    expect(mock.state.counters.googleRevokes).toBe(1);
    expect(await revokeToken(http, googleEndpoints('http://127.0.0.1:1/google'), 'mock-refresh-x')).toBe(false);
  });
});

describe('id_token', () => {
  const tok = (payload: unknown) => `${base64UrlEncode(new TextEncoder().encode('{"alg":"none"}'))}.${base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)))}.`;

  it('lê email e sub do payload, inclusive com acento no JSON', () => {
    expect(decodeIdToken(tok({ email: 'aluno.teste@unipampa.edu.br', sub: '1', name: 'Aluno Fictício' }))).toEqual({ email: 'aluno.teste@unipampa.edu.br', sub: '1' });
  });

  it('formato inválido, sem email ou sem sub lança GoogleOAuthError invalid_id_token', () => {
    for (const bad of ['abc', tok({ email: 'a@b' }), tok({ sub: '1' }), 'a.!!!.b', tok({ email: 1, sub: '1' })]) {
      expect(() => decodeIdToken(bad)).toThrow(GoogleOAuthError);
    }
  });
});

describe('refresh com 5xx', () => {
  it('5xx do token endpoint vira GoogleApiError server_error (transitório, não pausa)', async () => {
    const fake = {
      send: () => Promise.resolve({ status: 503, url: 'x', headers: {}, bytes: new Uint8Array(), text: () => '' }),
      clearCookies: () => Promise.resolve(),
      exportCookies: async () => '{}',
      importCookies: async () => {},
    };
    const err = await refreshAccessToken(fake, googleEndpoints(), { ...CLIENT, refreshToken: 'r' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GoogleApiError);
    expect((err as GoogleApiError).code).toBe('server_error');
    const bad = { ...fake, send: () => Promise.resolve({ status: 401, url: 'x', headers: {}, bytes: new Uint8Array(), text: () => '{"error":"invalid_client"}' }) };
    const err2 = await refreshAccessToken(bad, googleEndpoints(), { ...CLIENT, refreshToken: 'r' }).catch((e: unknown) => e);
    expect((err2 as GoogleOAuthError).code).toBe('invalid_client');
  });
});

describe('base64UrlDecode em fatias', () => {
  // corpo de antes da change add-chat-mail-attachments (§6.1), para comparar
  const naive = (s: string) => {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
  };
  const errorOf = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e as Error;
    }
    return null;
  };
  const divergences = (got: Uint8Array, expected: (i: number) => number) => {
    let n = 0;
    for (let i = 0; i < got.length; i++) if (got[i] !== expected(i)) n++;
    return n;
  };

  it('comprimentos 0 a 64: igual ao corpo antigo, e % 4 === 1 lança InvalidCharacterError nos dois', () => {
    const alphabet = 'AZaz09-_'.repeat(9);
    for (let n = 0; n <= 64; n++) {
      const t = alphabet.slice(0, n);
      if (n % 4 === 1) {
        expect(errorOf(() => base64UrlDecode(t))?.name).toBe('InvalidCharacterError');
        expect(errorOf(() => naive(t))?.name).toBe('InvalidCharacterError');
      } else {
        const got = base64UrlDecode(t);
        const old = naive(t);
        expect(got.length).toBe(old.length);
        expect(Array.from(got)).toEqual(Array.from(old));
      }
    }
  });

  it('os três restos de preenchimento (30, 31 e 32 bytes), com e sem =', () => {
    for (const size of [30, 31, 32]) {
      const bytes = new Uint8Array(size).map((_, i) => (i * 37) % 256);
      const padded = Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
      const bare = Buffer.from(bytes).toString('base64url');
      for (const s of [padded, bare]) {
        expect(Array.from(base64UrlDecode(s))).toEqual(Array.from(bytes));
        expect(Array.from(naive(s))).toEqual(Array.from(bytes));
      }
    }
  });

  it('fronteira de fatia: 4.194.304 + 2 e + 3 caracteres voltam iguais; + 1 lança', () => {
    expect(BASE64_DECODE_CHUNK_CHARS).toBe(4_194_304);
    let longest = '';
    for (const k of [1, 2]) {
      const bytes = new Uint8Array(3_145_728 + k).map((_, i) => (i * 37) % 256);
      const s = Buffer.from(bytes).toString('base64url');
      expect(s.length).toBe(BASE64_DECODE_CHUNK_CHARS + 1 + k);
      const got = base64UrlDecode(s);
      expect(got.length).toBe(bytes.length);
      expect(divergences(got, (i) => bytes[i]!)).toBe(0);
      longest = s;
    }
    const bad = longest.slice(0, -2);
    expect(bad.length).toBe(BASE64_DECODE_CHUNK_CHARS + 1);
    expect(errorOf(() => base64UrlDecode(bad))?.name).toBe('InvalidCharacterError');
    expect(errorOf(() => naive(bad))?.name).toBe('InvalidCharacterError');
  });

  it('30 MiB decodificados sem divergência', () => {
    const bytes = new Uint8Array(31_457_280);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const got = base64UrlDecode(Buffer.from(bytes).toString('base64url'));
    expect(got.length).toBe(31_457_280);
    expect(divergences(got, (i) => i % 251)).toBe(0);
  });
});
