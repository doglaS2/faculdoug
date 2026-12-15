// Funcionalidade `pessoas` (change improve-chat-people, design §6): participantes das DMs e dos grupos sem nome,
// e a foto de cada participante pela People API, com uma cópia local validada. O token vai só para a API; a foto
// é baixada por um HttpClient próprio, sem `Authorization` e sem seguir redirect. A URL da foto nunca vai para log
// nem para o banco. Sem Buffer nem node:*.
import type { DbAdapter, DbTx } from '../db/adapter';
import { photoCandidates, replaceChatSpaceMembers, spacesNeedingMembers, upsertGooglePerson, type ChatSpaceMemberRow, type PhotoStatus } from '../db/repositories/chat-people';
import { directoryCandidates, upsertDirectoryEmail, type DirectoryStatus } from '../db/repositories/directory';
import { getMeta } from '../db/repositories/meta';
import { normalizeName } from '../domain/text';
import type { HttpClient } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { refreshChatSpaceName } from './chat';
import type { GoogleClient } from './client';
import { GoogleApiError, GoogleParseError } from './errors';
import { googleEndpoints, type GoogleEndpoints } from './oauth';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

/** Teto de pessoas consultadas por execução (§6.2 passo 1). */
export const PHOTO_CANDIDATES_PER_RUN = 30;
/** Teto do corpo da foto (§6.3). */
export const PHOTO_MAX_BYTES = 32 * 1024;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new SyncAborted();
};
const selfIdOf = async (db: Exec) => `users/${(await getMeta(db, 'google_sub')) ?? ''}`;

interface ApiMembership {
  member?: { name?: unknown; displayName?: unknown; type?: unknown };
}

/** `GET <space>/members?pageSize=100` com paginação; `null` quando o espaço sumiu (404). Só rede. */
async function fetchMembers(client: GoogleClient, spaceName: string, signal?: AbortSignal): Promise<ChatSpaceMemberRow[] | null> {
  const out: ChatSpaceMemberRow[] = [];
  let pageToken: string | null = null;
  do {
    const url = `${client.endpoints.chat}/${spaceName}/members?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    let res: { memberships?: unknown; nextPageToken?: unknown };
    try {
      res = await client.getJson('chat', url, signal);
    } catch (err) {
      if (err instanceof GoogleApiError && err.code === 'unexpected_status' && err.status === 404) return null;
      throw err;
    }
    if (res.memberships !== undefined && !Array.isArray(res.memberships)) throw new GoogleParseError('pessoas');
    for (const m of (res.memberships ?? []) as (ApiMembership | null)[]) {
      if (m === null || typeof m !== 'object') throw new GoogleParseError('pessoas');
      if (m.member === undefined) continue; // membro de grupo do Google Groups, sem pessoa
      if (!nonEmpty(m.member.name)) throw new GoogleParseError('pessoas');
      if (m.member.type !== 'HUMAN') continue; // app ou bot
      if (!m.member.name.startsWith('users/') || !nonEmpty(m.member.displayName)) continue;
      if (!out.some((x) => x.user_id === m.member!.name)) out.push({ user_id: m.member.name, display_name: m.member.displayName });
    }
    pageToken = nonEmpty(res.nextPageToken) ? res.nextPageToken : null;
  } while (pageToken);
  return out;
}

/**
 * §6.1: lê os participantes das DMs e dos grupos sem nome que precisam (nunca lidos, ou com atividade nova),
 * troca os guardados numa transação, grava `members_synced_at` e recalcula o nome da conversa.
 */
export async function syncChatMembers(db: DbAdapter, client: GoogleClient, signal?: AbortSignal): Promise<void> {
  for (const spaceName of await spacesNeedingMembers(db)) {
    checkAbort(signal);
    const members = await fetchMembers(client, spaceName, signal);
    if (members === null) continue;
    checkAbort(signal);
    await db.transaction(async (tx) => {
      if (!(await tx.get('SELECT 1 FROM chat_spaces WHERE name = ?', [spaceName]))) return;
      await replaceChatSpaceMembers(tx, spaceName, members);
      await refreshChatSpaceName(tx, spaceName, await selfIdOf(tx));
    });
  }
}

/** `pathname` com o sufixo `=...` trocado por `=s96-c` (ou acrescentado); query e fragmento ficam. */
export function resizedPhotoUrl(url: string): string {
  const u = new URL(url);
  u.pathname = /=[^/?#=]*$/.test(u.pathname) ? u.pathname.replace(/=[^/?#=]*$/, '=s96-c') : `${u.pathname}=s96-c`;
  return u.toString();
}

/**
 * Origem aceita (§6.3): sem `GOOGLE_BASE_URL` (endpoints reais), só `https:` em `googleusercontent.com` ou num
 * subdomínio dele; com `GOOGLE_BASE_URL`, só a origem de `endpoints.people`.
 */
export function photoUrlAllowed(url: string, endpoints: GoogleEndpoints): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (endpoints.people === googleEndpoints().people) {
    return u.protocol === 'https:' && (u.hostname === 'googleusercontent.com' || u.hostname.endsWith('.googleusercontent.com'));
  }
  return u.origin === new URL(endpoints.people).origin;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * §6.3: baixa a foto pelo cliente `photos`, sem `Authorization` e com `redirect: 'error'`, e devolve a data URL
 * montada só a partir dos bytes e do `content-type` validados. Qualquer recusa ou falha devolve `null`.
 */
export async function downloadPhoto(photos: HttpClient, endpoints: GoogleEndpoints, url: string): Promise<string | null> {
  if (!photoUrlAllowed(url, endpoints)) return null;
  try {
    const res = await photos.send({ method: 'GET', url: resizedPhotoUrl(url), redirect: 'error' });
    const type = (res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    if (res.status !== 200 || !PHOTO_TYPES.has(type) || res.bytes.length < 1 || res.bytes.length > PHOTO_MAX_BYTES) return null;
    return `data:${type};base64,${bytesToBase64(res.bytes)}`;
  } catch {
    return null;
  }
}

interface ApiPerson {
  photos?: unknown;
}

/**
 * §6.2 passos 2 a 6: para cada `user_id`, lê a foto pela People API e grava o desfecho em `google_people`.
 * `unexpected_status` (404, ou 400/403 sem razão) vira `not_found`; `api_disabled`, `scope_missing`,
 * `rate_limited`, `server_error`, erro de rede e `GoogleAuthError` sobem e interrompem, e o já gravado fica.
 */
export async function fetchPeoplePhotos(
  db: DbAdapter,
  client: GoogleClient,
  photos: HttpClient,
  userIds: readonly string[],
  now: number,
  signal?: AbortSignal,
): Promise<void> {
  for (const userId of userIds) {
    checkAbort(signal);
    let status: PhotoStatus;
    let dataUrl: string | null = null;
    try {
      const person: ApiPerson = await client.getJson('people', `${client.endpoints.people}/people/${encodeURIComponent(userId.slice('users/'.length))}?personFields=photos`, signal);
      if (person.photos !== undefined && !Array.isArray(person.photos)) throw new GoogleParseError('pessoas');
      const list = (person.photos ?? []) as { url?: unknown; default?: unknown; metadata?: { primary?: unknown } }[];
      const photo = list.find((p) => p.metadata?.primary === true) ?? list[0];
      if (!photo || !nonEmpty(photo.url)) status = 'none';
      else if (photo.default === true) status = 'default';
      else {
        dataUrl = await downloadPhoto(photos, client.endpoints, photo.url);
        status = dataUrl === null ? 'none' : 'photo';
      }
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.code === 'unexpected_status')) throw err;
      status = 'not_found';
    }
    checkAbort(signal);
    await upsertGooglePerson(db, { userId, status, dataUrl, fetchedAt: now });
  }
}

/** Teto de docentes procurados no diretório por execução (design §6.2 de add-class-schedule). */
export const DIRECTORY_LOOKUPS_PER_RUN = 30;

const UNIPAMPA_DOMAIN = '@unipampa.edu.br';

interface ApiDirectoryPerson {
  names?: { displayName?: unknown }[];
  emailAddresses?: { value?: unknown }[];
}

/** O status e o e-mail aceito de uma resposta de `searchDirectoryPeople` para `name` (design §6.2 passo 3). */
function directoryOutcome(name: string, res: { people?: unknown; nextPageToken?: unknown }): { status: DirectoryStatus; email: string | null } {
  if (res.people !== undefined && !Array.isArray(res.people)) throw new GoogleParseError('pessoas');
  const people = (res.people ?? []) as ApiDirectoryPerson[];
  if (people.length === 0) return { status: 'not_found', email: null };
  if (people.length >= 2 || nonEmpty(res.nextPageToken)) return { status: 'ambiguous', email: null };
  const person = people[0];
  const key = normalizeName(name);
  const names = Array.isArray(person?.names) ? person.names : [];
  const emails = Array.isArray(person?.emailAddresses) ? person.emailAddresses : [];
  const sameName = names.some((n) => typeof n?.displayName === 'string' && normalizeName(n.displayName) === key);
  const email = emails
    .map((e) => (typeof e?.value === 'string' ? e.value.trim().toLowerCase() : ''))
    .find((v) => v.endsWith(UNIPAMPA_DOMAIN));
  return sameName && email !== undefined ? { status: 'found', email } : { status: 'not_found', email: null };
}

/**
 * Design §6.2 de add-class-schedule: procura cada docente no diretório do domínio e grava o desfecho em
 * `google_directory_emails`. `unexpected_status` vira `not_found`; qualquer outro erro sobe e interrompe, e o já
 * gravado fica. Nome e e-mail nunca vão para log.
 */
export async function fetchDirectoryEmails(
  db: Exec,
  client: GoogleClient,
  names: readonly string[],
  now: number,
  signal?: AbortSignal,
): Promise<void> {
  for (const name of names) {
    checkAbort(signal);
    let outcome: { status: DirectoryStatus; email: string | null };
    try {
      const url = `${client.endpoints.people}/people:searchDirectoryPeople?query=${encodeURIComponent(name)}&readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=2`;
      outcome = directoryOutcome(name, await client.getJson('people', url, signal));
    } catch (err) {
      if (!(err instanceof GoogleApiError && err.code === 'unexpected_status')) throw err;
      outcome = { status: 'not_found', email: null };
    }
    await upsertDirectoryEmail(db, {
      nameKey: normalizeName(name),
      status: outcome.status,
      email: outcome.status === 'found' ? outcome.email : null,
      fetchedAt: now,
    });
  }
}

/** Runner `pessoas` (§6): participantes, as fotos de até 30 candidatos e o e-mail de até 30 docentes. */
export async function syncPeople(db: DbAdapter, client: GoogleClient, photos: HttpClient, now: number, signal?: AbortSignal): Promise<void> {
  await syncChatMembers(db, client, signal);
  checkAbort(signal);
  const candidates = await photoCandidates(db, await selfIdOf(db), now, PHOTO_CANDIDATES_PER_RUN);
  await fetchPeoplePhotos(db, client, photos, candidates, now, signal);
  checkAbort(signal);
  await fetchDirectoryEmails(db, client, await directoryCandidates(db, now, DIRECTORY_LOOKUPS_PER_RUN), now, signal);
}
