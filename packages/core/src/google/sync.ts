// Sincronização Google (design §7 da change add-google-workspace-integration): roda as funcionalidades
// concedidas na ordem agenda, email, chat, pessoas (improve-chat-people §6), grava uma linha em `sync_runs` com
// source 'google' e pausa tudo em `GoogleAuthError`.
import type { DbAdapter } from '../db/adapter';
import { setMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { deleteDirectoryEmails } from '../db/repositories/directory';
import { finishSyncRun, startSyncRun } from '../db/repositories/sync-runs';
import { googleSyncErrorNotification } from '../domain/notification-rules';
import { HttpTransportError, type HttpClient } from '../http/types';
import { SyncAborted } from '../sync/moodle-sync';
import { listMailIds } from '../db/repositories/mail-messages';
import { fetchAgendaSnapshot, saveAgendaSnapshot } from './calendar';
import type { GoogleClient } from './client';
import { GoogleApiError, GoogleAuthError, GoogleParseError } from './errors';
import { syncChat } from './chat';
import { fetchMailSnapshot, saveMailSnapshot } from './gmail';
import { syncPeople } from './people';
import type { GoogleFeature } from './oauth';

export const GOOGLE_AUTH_PROBLEM_KEY = 'google_auth_problem';
export const LAST_GOOGLE_SYNC_KEY = 'last_google_sync_at';

export interface RunGoogleSyncOptions {
  db: DbAdapter;
  google: GoogleClient;
  /** Segundos Unix UTC. */
  now: number;
  /** Funcionalidades implementadas e concedidas; as outras não sincronizam. */
  features: readonly GoogleFeature[];
  /** Cliente só do download das fotos (improve-chat-people §2): sem `GoogleClient`, sem token. */
  photos: HttpClient;
  signal?: AbortSignal;
}

export interface RunGoogleSyncResult {
  aborted: boolean;
  ok: boolean;
  errorCode: string | null;
  /** `GoogleAuthError`: o Google ficou pausado até um novo connect. */
  reconnectRequired: boolean;
  /** Notificações `calendar_invite` criadas. */
  invites: number;
  /** Notificações `mail_new` criadas. */
  mails: number;
  /** Notificações `chat_message` criadas. */
  chats: number;
}

/** `error_code` de uma funcionalidade que falhou (design §5.4, §7 e §16). */
export function googleErrorCode(err: unknown, feature: GoogleFeature): string {
  if (err instanceof HttpTransportError) return 'network';
  if (err instanceof GoogleApiError) {
    if (err.code === 'rate_limited') return 'google_rate_limited';
    if (err.code === 'scope_missing') return `scope_missing:${feature}`;
    if (err.code === 'api_disabled') return `api_disabled:${feature}`;
    // 5xx é falha transitória do lado do Google: mesmo tratamento da rede (sem pausa, repete no próximo ciclo).
    if (err.code === 'server_error') return 'network';
    return `parse_google_${feature}`;
  }
  if (err instanceof GoogleParseError) return `parse_google_${feature}`;
  return 'internal';
}

type FeatureRunner = (opts: RunGoogleSyncOptions) => Promise<{ invites?: number; mails?: number; chats?: number }>;

/** Implementação de cada funcionalidade: busca tudo pela rede e só então abre a transação. */
const RUNNERS: Partial<Record<GoogleFeature, FeatureRunner>> = {
  agenda: async ({ db, google, now, signal }) => {
    const rows = await fetchAgendaSnapshot(google, now, signal);
    if (signal?.aborted) throw new SyncAborted();
    return { invites: await saveAgendaSnapshot(db, rows, now) };
  },
  email: async ({ db, google, now, signal }) => {
    const snap = await fetchMailSnapshot(google, await listMailIds(db), signal);
    if (signal?.aborted) throw new SyncAborted();
    return { mails: await saveMailSnapshot(db, snap, now) };
  },
  chat: async ({ db, google, now, signal, features }) => ({ chats: await syncChat(db, google, now, signal, { readState: features.includes('leitura') }) }),
  pessoas: async ({ db, google, photos, now, signal }) => {
    await syncPeople(db, google, photos, now, signal);
    return {};
  },
};

const ORDER: GoogleFeature[] = ['agenda', 'email', 'chat', 'pessoas'];

/** `pessoas` lê os espaços que o Chat gravou: só roda com `chat` também concedido (improve-chat-people §1). */
const runsWith = (feature: GoogleFeature, features: readonly GoogleFeature[]) => features.includes(feature) && (feature !== 'pessoas' || features.includes('chat'));

export async function runGoogleSync(opts: RunGoogleSyncOptions): Promise<RunGoogleSyncResult> {
  const { db, now, signal } = opts;
  const result: RunGoogleSyncResult = { aborted: false, ok: true, errorCode: null, reconnectRequired: false, invites: 0, mails: 0, chats: 0 };
  const runId = await startSyncRun(db, 'google', now);
  for (const feature of ORDER) {
    const run = RUNNERS[feature];
    if (!run || !runsWith(feature, opts.features)) continue;
    try {
      const r = await run(opts);
      result.invites += r.invites ?? 0;
      result.mails += r.mails ?? 0;
      result.chats += r.chats ?? 0;
    } catch (err) {
      // Abortado: para sem gravar (a linha aberta não conta como execução terminada).
      if (err instanceof SyncAborted || signal?.aborted) return { ...result, aborted: true };
      result.ok = false;
      if (err instanceof GoogleAuthError) {
        result.reconnectRequired = true;
        result.errorCode = 'reconnect_required';
        await setMeta(db, GOOGLE_AUTH_PROBLEM_KEY, 'reconnect_required');
        await insertNotification(db, googleSyncErrorNotification(now));
        break;
      }
      result.errorCode ??= googleErrorCode(err, feature);
    }
  }
  if (signal?.aborted) return { ...result, aborted: true };
  // Sem o bloco `pessoas` rodando, nenhum e-mail de docente fica guardado (design §6.3 de add-class-schedule).
  if (!runsWith('pessoas', opts.features)) await deleteDirectoryEmails(db);
  await finishSyncRun(db, runId, Math.floor(Date.now() / 1000), result.errorCode);
  if (result.ok) await setMeta(db, LAST_GOOGLE_SYNC_KEY, String(now));
  return result;
}
