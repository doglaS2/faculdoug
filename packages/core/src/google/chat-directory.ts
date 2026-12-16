// Busca de pessoas da Unipampa e DMs abertas pela busca do Chat (change add-chat-search, design §3.3):
// `people:searchDirectoryPeople`, `spaces:findDirectMessage`, `spaces:setup` e a adoção da DM no banco.
// Nome, e-mail e consulta nunca vão para log.
import type { ChatPerson } from '../api-types';
import type { DbAdapter, DbTx } from '../db/adapter';
import { cachedPhotos, findLocalDirectMessage, replaceChatSpaceMembers, listChatSpaceMembers } from '../db/repositories/chat-people';
import { insertChatSpace } from '../db/repositories/chat-spaces';
import { getMeta } from '../db/repositories/meta';
import { refreshChatSpaceName } from './chat';
import type { GoogleClient } from './client';
import { GoogleApiError, GoogleParseError } from './errors';

type Exec = Pick<DbTx, 'all' | 'get' | 'run'>;

export const CHAT_PEOPLE_MIN_QUERY = 3;
export const CHAT_PEOPLE_MAX_QUERY = 100;
export const CHAT_PEOPLE_PAGE_SIZE = 10;
export const CHAT_PEOPLE_LIMIT = 8;
const UNIPAMPA_DOMAIN = '@unipampa.edu.br';
const PERSON_ID = /^people\/(\d{1,30})$/;
const SPACE_NAME = /^spaces\/[A-Za-z0-9_-]{1,128}$/;

interface ApiDirectoryPerson {
  resourceName?: unknown;
  names?: { displayName?: unknown }[];
  emailAddresses?: { value?: unknown }[];
}

interface ApiSpace {
  name?: unknown;
  spaceType?: unknown;
}

const spaceIdOf = (name: string) => name.slice('spaces/'.length);

/** Pessoa aceita de uma entrada do diretório, ou `null` (§3.3 passo 3, sem o filtro do próprio aluno). */
function acceptPerson(p: ApiDirectoryPerson): { userId: string; displayName: string; email: string } | null {
  const id = typeof p?.resourceName === 'string' ? PERSON_ID.exec(p.resourceName) : null;
  if (!id) return null;
  const names = Array.isArray(p.names) ? p.names : [];
  const displayName = names.map((n) => (typeof n?.displayName === 'string' ? n.displayName.trim() : '')).find((n) => n !== '');
  if (displayName === undefined) return null;
  const emails = Array.isArray(p.emailAddresses) ? p.emailAddresses : [];
  const email = emails.map((e) => (typeof e?.value === 'string' ? e.value.trim().toLowerCase() : '')).find((v) => v.endsWith(UNIPAMPA_DOMAIN));
  if (email === undefined) return null;
  return { userId: id[1]!, displayName, email };
}

/**
 * Até 8 pessoas do diretório do domínio para `query`, na ordem do Google, sem o próprio aluno, com a foto do cache e
 * a DM guardada. `unexpected_status` (o 400 de consulta recusada) devolve `[]`; outro erro sobe.
 */
export async function searchChatPeople(db: Exec, client: GoogleClient, query: string, signal?: AbortSignal): Promise<ChatPerson[]> {
  let res: { people?: unknown };
  try {
    const url = `${client.endpoints.people}/people:searchDirectoryPeople?query=${encodeURIComponent(query)}&readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=${CHAT_PEOPLE_PAGE_SIZE}`;
    res = await client.getJson<{ people?: unknown }>('people', url, signal);
  } catch (err) {
    if (err instanceof GoogleApiError && err.code === 'unexpected_status') return [];
    throw err;
  }
  if (res.people !== undefined && !Array.isArray(res.people)) throw new GoogleParseError('pessoas');
  const sub = (await getMeta(db, 'google_sub')) ?? '';
  const accepted: { userId: string; displayName: string; email: string }[] = [];
  for (const p of (res.people ?? []) as ApiDirectoryPerson[]) {
    const person = acceptPerson(p);
    if (!person || person.userId === sub || accepted.some((a) => a.userId === person.userId)) continue;
    accepted.push(person);
    if (accepted.length === CHAT_PEOPLE_LIMIT) break;
  }
  const photos = await cachedPhotos(
    db,
    accepted.map((p) => `users/${p.userId}`),
  );
  const out: ChatPerson[] = [];
  for (const p of accepted) {
    const dm = await findLocalDirectMessage(db, `users/${p.userId}`, `users/${sub}`);
    out.push({ ...p, avatar: photos.get(`users/${p.userId}`) ?? null, spaceId: dm === null ? null : spaceIdOf(dm) });
  }
  return out;
}

/** `name` de uma DM devolvida pelo Chat; sem nome válido ou fora de `DIRECT_MESSAGE`, GoogleParseError. */
function directMessageName(res: ApiSpace): string {
  if (typeof res?.name !== 'string' || !SPACE_NAME.test(res.name) || res.spaceType !== 'DIRECT_MESSAGE') throw new GoogleParseError('chat');
  return res.name;
}

/** `spaces:findDirectMessage` com `users/<userId>`: o `name` da DM, ou `null` no 404. */
export async function findDirectMessage(client: GoogleClient, userId: string, signal?: AbortSignal): Promise<string | null> {
  let res: ApiSpace;
  try {
    res = await client.getJson<ApiSpace>('chat', `${client.endpoints.chat}/spaces:findDirectMessage?name=${encodeURIComponent(`users/${userId}`)}`, signal);
  } catch (err) {
    if (err instanceof GoogleApiError && err.code === 'unexpected_status' && err.status === 404) return null;
    throw err;
  }
  return directMessageName(res);
}

/** `spaces:setup` de uma DM com `users/<userId>`, idempotente por `requestId`. Devolve o `name`. */
export async function setupDirectMessage(client: GoogleClient, userId: string, requestId: string, signal?: AbortSignal): Promise<string> {
  const body = { space: { spaceType: 'DIRECT_MESSAGE' }, requestId, memberships: [{ member: { name: `users/${userId}`, type: 'HUMAN' } }] };
  return directMessageName(await client.postJson<ApiSpace>('chat', `${client.endpoints.chat}/spaces:setup`, body, signal));
}

/**
 * Guarda a DM achada ou criada fora da sincronização, numa transação: a conversa (se ainda não existe), a pessoa
 * como participante (se a conversa não tem nenhum) e o nome recalculado.
 */
export async function adoptDirectMessage(db: DbAdapter, spaceName: string, person: { userId: string; displayName: string }, now: number): Promise<void> {
  await db.transaction(async (tx) => {
    await insertChatSpace(tx, { name: spaceName, type: 'DIRECT_MESSAGE', displayName: person.displayName }, now);
    if ((await listChatSpaceMembers(tx, spaceName)).length === 0) {
      await replaceChatSpaceMembers(tx, spaceName, [{ user_id: `users/${person.userId}`, display_name: person.displayName }]);
    }
    const sub = (await getMeta(tx, 'google_sub')) ?? '';
    await refreshChatSpaceName(tx, spaceName, `users/${sub}`);
  });
}
