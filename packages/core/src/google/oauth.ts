// OAuth de app instalado do Google (design §5.2–§5.4 e §5.7 da change add-google-workspace-integration):
// PKCE S256, URL de autorização, troca do código, refresh, revogação e leitura do `id_token`.
// Sem Buffer nem node:*: base64url com btoa/atob e SHA-256 com crypto.subtle.
import type { HttpClient, HttpResponse } from '../http/types';
import { GoogleApiError, GoogleAuthError, GoogleOAuthError } from './errors';

export const GOOGLE_FEATURES = {
  agenda: ['https://www.googleapis.com/auth/calendar.readonly'], // G1
  email: ['https://www.googleapis.com/auth/gmail.modify'], // G2 (leitura, marcar como lido e, desde a G3, envio)
  chat: [
    'https://www.googleapis.com/auth/chat.spaces.readonly',
    'https://www.googleapis.com/auth/chat.messages.readonly',
    'https://www.googleapis.com/auth/chat.messages.create',
  ], // G4
  pessoas: [
    'https://www.googleapis.com/auth/chat.memberships.readonly',
    'https://www.googleapis.com/auth/directory.readonly',
  ], // G5
  conversas: ['https://www.googleapis.com/auth/chat.spaces.create'], // add-chat-search
  leitura: ['https://www.googleapis.com/auth/chat.users.readstate'], // add-chat-read-sync
} as const;
export type GoogleFeature = keyof typeof GOOGLE_FEATURES;
export const IMPLEMENTED_FEATURES: GoogleFeature[] = ['agenda', 'email', 'chat', 'pessoas', 'conversas', 'leitura']; // cada etapa acrescenta a sua
export const BASE_SCOPES = ['openid', 'email'];

const FEATURE_ORDER = Object.keys(GOOGLE_FEATURES) as GoogleFeature[];

/** Escopos do connect: os base mais a união dos escopos das funcionalidades implementadas. */
export function requestedScopes(implemented: readonly GoogleFeature[] = IMPLEMENTED_FEATURES): string[] {
  const scopes = [...BASE_SCOPES];
  for (const f of FEATURE_ORDER) {
    if (!implemented.includes(f)) continue;
    for (const s of GOOGLE_FEATURES[f]) if (!scopes.includes(s)) scopes.push(s);
  }
  return scopes;
}

/** Funcionalidades com **todos** os seus escopos dentro dos escopos devolvidos na troca. */
export function grantedFeatures(scopes: readonly string[]): GoogleFeature[] {
  return FEATURE_ORDER.filter((f) => GOOGLE_FEATURES[f].every((s) => scopes.includes(s)));
}

/** `IMPLEMENTED_FEATURES − grantedFeatures`. */
export function missingFeatures(scopes: readonly string[], implemented: readonly GoogleFeature[] = IMPLEMENTED_FEATURES): GoogleFeature[] {
  const granted = grantedFeatures(scopes);
  return FEATURE_ORDER.filter((f) => implemented.includes(f) && !granted.includes(f));
}

export interface GoogleEndpoints {
  auth: string;
  token: string;
  revoke: string;
  calendar: string;
  gmail: string;
  chat: string;
  people: string;
  chatUpload: string;
  gmailUpload: string;
}

/** Endpoints reais, ou `${base}/<serviço>/...` quando `GOOGLE_BASE_URL` está definida (design §5.7). */
export function googleEndpoints(baseUrl?: string): GoogleEndpoints {
  if (!baseUrl) {
    return {
      auth: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      revoke: 'https://oauth2.googleapis.com/revoke',
      calendar: 'https://www.googleapis.com/calendar/v3',
      gmail: 'https://gmail.googleapis.com/gmail/v1',
      chat: 'https://chat.googleapis.com/v1',
      people: 'https://people.googleapis.com/v1',
      chatUpload: 'https://chat.googleapis.com/upload/v1',
      gmailUpload: 'https://gmail.googleapis.com/upload/gmail/v1',
    };
  }
  const b = baseUrl.replace(/\/+$/, '');
  return {
    auth: `${b}/oauth/auth`,
    token: `${b}/oauth/token`,
    revoke: `${b}/oauth/revoke`,
    calendar: `${b}/calendar/v3`,
    gmail: `${b}/gmail/v1`,
    chat: `${b}/chat/v1`,
    people: `${b}/people/v1`,
    chatUpload: `${b}/chat/upload/v1`,
    gmailUpload: `${b}/gmail/upload/v1`,
  };
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Caracteres de base64url decodificados por vez em base64UrlDecode (múltiplo de 4): cada string intermediária fica perto de 4 MB. */
export const BASE64_DECODE_CHUNK_CHARS = 4_194_304;

export function base64UrlDecode(s: string): Uint8Array {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 61) end -= 1; // '=' do fim, sem copiar a string
  // comprimento % 4 === 1 não é base64 válido: o atob de 1 caractere lança o mesmo InvalidCharacterError de hoje
  if (end % 4 === 1) atob(s.slice(end - 1, end));
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let offset = 0;
  for (let start = 0; start < end; start += BASE64_DECODE_CHUNK_CHARS) {
    const stop = Math.min(start + BASE64_DECODE_CHUNK_CHARS, end);
    let part = s.slice(start, stop).replace(/-/g, '+').replace(/_/g, '/');
    if (stop === end) part += '='.repeat((4 - (part.length % 4)) % 4);
    const bin = atob(part);
    for (let i = 0; i < bin.length; i++) out[offset++] = bin.charCodeAt(i);
  }
  if (offset !== out.length) throw new DOMException('The string to be decoded is not correctly encoded.', 'InvalidCharacterError');
  return out;
}

function randomBase64Url(size: number): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(size)));
}

/** `base64url(SHA-256(verifier))`. */
export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/** Verifier de 32 bytes aleatórios em base64url e o challenge S256 dele. */
export async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomBase64Url(32);
  return { verifier, challenge: await challengeFor(verifier) };
}

/** `state` de 16 bytes aleatórios. */
export function randomState(): string {
  return randomBase64Url(16);
}

export function buildAuthUrl(
  endpoints: Pick<GoogleEndpoints, 'auth'>,
  p: { clientId: string; redirectUri: string; scopes: readonly string[]; challenge: string; state: string },
): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: p.scopes.join(' '),
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    state: p.state,
    prompt: 'select_account consent',
    access_type: 'offline',
  });
  return `${endpoints.auth}?${q.toString()}`;
}

/** Lê `email` e `sub` do payload do `id_token`, sem verificar assinatura (veio do Google por TLS). */
export function decodeIdToken(idToken: string): { email: string; sub: string } {
  const parts = idToken.split('.');
  let payload: unknown;
  try {
    if (parts.length !== 3) throw new Error('partes');
    payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1]!)));
  } catch {
    throw new GoogleOAuthError('invalid_id_token');
  }
  const { email, sub } = (payload ?? {}) as { email?: unknown; sub?: unknown };
  if (typeof email !== 'string' || email === '' || typeof sub !== 'string' || sub === '') throw new GoogleOAuthError('invalid_id_token');
  return { email, sub };
}

function jsonOf(res: HttpResponse): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(res.text());
    return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const postForm = (http: HttpClient, url: string, fields: Record<string, string>) =>
  http.send({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

export interface ClientCredentials {
  clientId: string;
  clientSecret: string;
}

export interface CodeExchangeResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  /** Lista devolvida em `scope` na troca (o Google normaliza `email` para a URL de userinfo). */
  scopes: string[];
  email: string;
  sub: string;
}

/** `POST token` com `grant_type=authorization_code` e o mesmo `redirect_uri` (design §5.2 passo 5). */
export async function exchangeCode(
  http: HttpClient,
  endpoints: Pick<GoogleEndpoints, 'token'>,
  p: ClientCredentials & { code: string; verifier: string; redirectUri: string },
): Promise<CodeExchangeResult> {
  const res = await postForm(http, endpoints.token, {
    code: p.code,
    client_id: p.clientId,
    client_secret: p.clientSecret,
    code_verifier: p.verifier,
    grant_type: 'authorization_code',
    redirect_uri: p.redirectUri,
  });
  const body = jsonOf(res);
  if (res.status !== 200 || !body) {
    throw new GoogleOAuthError(typeof body?.error === 'string' ? body.error : 'token_exchange_failed');
  }
  const { access_token, expires_in, refresh_token, scope, id_token } = body;
  if (typeof refresh_token !== 'string' || refresh_token === '') throw new GoogleOAuthError('no_refresh_token');
  if (typeof access_token !== 'string' || typeof expires_in !== 'number' || typeof id_token !== 'string') {
    throw new GoogleOAuthError('token_exchange_failed');
  }
  const scopes = typeof scope === 'string' ? scope.split(' ').filter((s) => s !== '') : [];
  return { accessToken: access_token, expiresIn: expires_in, refreshToken: refresh_token, scopes, ...decodeIdToken(id_token) };
}

/**
 * `POST token` com `grant_type=refresh_token`. `invalid_grant` vira `GoogleAuthError('reconnect_required')`;
 * 5xx vira `GoogleApiError('server_error')`; outra recusa vira `GoogleOAuthError` com o código do Google. Erro de rede propaga como `HttpTransportError`.
 */
export async function refreshAccessToken(
  http: HttpClient,
  endpoints: Pick<GoogleEndpoints, 'token'>,
  p: ClientCredentials & { refreshToken: string },
): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await postForm(http, endpoints.token, {
    client_id: p.clientId,
    client_secret: p.clientSecret,
    refresh_token: p.refreshToken,
    grant_type: 'refresh_token',
  });
  const body = jsonOf(res);
  if (body?.error === 'invalid_grant') throw new GoogleAuthError('reconnect_required');
  // 5xx do token endpoint é falha transitória, igual à rede (design §16)
  if (res.status >= 500) throw new GoogleApiError('server_error', res.status);
  if (res.status !== 200 || !body || typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
    throw new GoogleOAuthError(typeof body?.error === 'string' ? body.error : 'refresh_failed');
  }
  return { accessToken: body.access_token, expiresIn: body.expires_in };
}

/** `POST revoke` como melhor esforço: devolve `false` em qualquer falha, sem lançar. */
export async function revokeToken(http: HttpClient, endpoints: Pick<GoogleEndpoints, 'revoke'>, token: string): Promise<boolean> {
  try {
    const res = await postForm(http, endpoints.revoke, { token });
    return res.status === 200;
  } catch {
    return false;
  }
}
