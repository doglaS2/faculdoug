// Tipos do Web Push (design §4.1, §7.1 e §8.2 da change add-push-notifications).

/** Tipo de um evento gravado pela sincronização em `push_events` (design §6.1). */
export type PushEventKind = 'new_activity' | 'grade' | 'chat_dm';

/** O mesmo que `PushMessageKind` (nome de design §4.1). */
export type PushKind = PushMessageKind;

/** Tipo de um aviso enviado ao aparelho (design §7.1). */
export type PushMessageKind =
  | 'deadline_24h'
  | 'deadline_2h'
  | 'new_activity'
  | 'grade'
  | 'library'
  | 'chat_dm'
  | 'morning'
  | 'connection'
  | 'test';

/** Chave do interruptor de cada tipo em `push_prefs.types` (design §8.2). */
export type PushTypeKey =
  'deadline' | 'new_activity' | 'grade' | 'library' | 'chat_dm' | 'morning' | 'connection';

export interface PushAction {
  action: string;
  title: string;
  url?: string;
  post?: string;
}

/** O JSON que o servidor cifra e o service worker mostra (design §7.1). */
export interface PushMessage {
  kind: PushMessageKind;
  title: string;
  body: string;
  tag: string;
  url: string;
  actions: PushAction[];
  silent?: true;
  renotify?: true;
  requireInteraction?: true;
}

export interface PushQuietHours {
  enabled: boolean;
  start: string;
  end: string;
}

export interface PushPrefs {
  types: Record<PushTypeKey, boolean>;
  chatExcerpt: boolean;
  quiet: PushQuietHours;
}

export interface PushEventRow {
  id: number;
  kind: PushEventKind;
  dedupe_key: string;
  data_json: string;
  created_at: number;
  handled_at: number | null;
}

/** Inscrição do navegador, como o `PushSubscription.toJSON()` entrega. */
export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}
