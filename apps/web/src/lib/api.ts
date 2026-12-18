// ÚNICO ponto de acesso a dados do front (design.md §8.2). Toda chamada leva `X-Faculdoug: 1`.
// Na Fase 6, com VITE_RUNTIME=mobile, este módulo passa a reexportar api.mobile.ts.
import type {
  AcademicRecordResponse,
  BoardCardCreate,
  BoardCardDetail,
  BoardCardPatch,
  BoardResponse,
  CalendarResponse,
  ChatAttachmentRef,
  ChatMessage,
  ChatPerson,
  ChatSpace,
  CourseCard,
  CourseDetail,
  DashboardResponse,
  DirectMessageLookup,
  DirectMessageSent,
  GoogleStatus,
  HoursResponse,
  LibraryBibliographyResponse,
  LibraryCopiesResponse,
  LibrarySearchResponse,
  LinksResponse,
  LibraryLoansResponse,
  LibraryRenewResponse,
  MailCategory,
  MailDetail,
  MailListResponse,
  MailRule,
  MailSendInput,
  Note,
  NoteInput,
  Notification,
  PushConfigResponse,
  PushPrefs,
  PushSettingsResponse,
  SessionCreated,
  SessionResponse,
  SubmissionFormResponse,
  SubmissionResult,
  SubmitForGradingFormResponse,
  SyncStatus,
} from '@faculdoug/core';
import { serialLane } from './attachments';
import { queryKeys } from './queries';
import { queryClient } from './query-client';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    /** Passo do fluxo de entrega em que falhou (design.md §16), quando a API informa. */
    readonly step: string | null = null,
  ) {
    super(code ?? `http_${status}`);
    this.name = 'ApiError';
  }
}

/**
 * Tratamento global da sessão do app (design §12.1 da change add-multi-user-sessions): `401 not_authenticated` e
 * `403 terms_required` invalidam a sessão, e o `RequireSession` leva a `/login` ou a `/termos`.
 */
export function onAuthFailure(status: number, code: string | null): void {
  if ((status === 401 && code === 'not_authenticated') || (status === 403 && code === 'terms_required')) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.session });
  }
}

export async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'X-Faculdoug': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string; step?: string } | null;
    onAuthFailure(res.status, payload?.error ?? null);
    throw new ApiError(res.status, payload?.error ?? null, payload?.step ?? null);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const getSession = () => request<SessionResponse>('GET', '/api/session');

/** `acceptTerms` vai só quando definido (design §12.1). */
export const login = (username: string, password: string, acceptTerms?: string) =>
  request<SessionCreated>('POST', '/api/session', { username, password, ...(acceptTerms !== undefined ? { acceptTerms } : {}) });

export const acceptTerms = (version: string) => request<void>('POST', '/api/terms/accept', { version });

export const logout = () => request<void>('DELETE', '/api/session');

export const logoutKeep = () => request<void>('POST', '/api/session/logout');

export const logoutAll = () => request<void>('POST', '/api/session/logout-all');

export const getSyncStatus = () => request<SyncStatus>('GET', '/api/sync/status');

export const startSync = () => request<{ started: true }>('POST', '/api/sync');

export const getDashboard = () => request<DashboardResponse>('GET', '/api/dashboard');

export const getCourses = (scope: 'current' | 'past') => request<CourseCard[]>('GET', `/api/courses?scope=${scope}`);

export const getCourse = (id: string) => request<CourseDetail>('GET', `/api/courses/${encodeURIComponent(id)}`);

export const getCalendar = (month: string) => request<CalendarResponse>('GET', `/api/calendar?month=${month}`);

export const getNotifications = (unread: boolean) =>
  request<Notification[]>('GET', `/api/notifications?unread=${unread ? 1 : 0}`);

export const markNotificationsRead = (target: number[] | 'all') =>
  request<void>('POST', '/api/notifications/read', target === 'all' ? { all: true } : { ids: target });

export const getHours = () => request<HoursResponse>('GET', '/api/hours');

export const getAcademic = () => request<AcademicRecordResponse>('GET', '/api/academic');

export const getLinks = () => request<LinksResponse>('GET', '/api/links');

export const putLink = (moodleCourseId: number, guriPlanoId: number | null) =>
  request<LinksResponse>('PUT', '/api/links', { moodleCourseId, guriPlanoId });

export const getNotes = () => request<Note[]>('GET', '/api/notes');

export const createNote = (input: NoteInput & Required<Pick<NoteInput, 'text' | 'color' | 'x' | 'y'>>) =>
  request<Note>('POST', '/api/notes', input);

export const patchNote = (id: number, input: NoteInput) => request<Note>('PATCH', `/api/notes/${id}`, input);

export const deleteNote = (id: number) => request<void>('DELETE', `/api/notes/${id}`);

// ---------- Quadro de tarefas (design §6 da change add-task-board) ----------

export const getBoard = (view: 'current' | 'past') =>
  request<BoardResponse>('GET', view === 'past' ? '/api/board?semestres=anteriores' : '/api/board');

export const getBoardCard = (id: number) => request<BoardCardDetail>('GET', `/api/board/cards/${id}`);

export const createBoardCard = (input: BoardCardCreate) => request<BoardCardDetail>('POST', '/api/board/cards', input);

export const patchBoardCard = (id: number, input: BoardCardPatch) => request<BoardCardDetail>('PATCH', `/api/board/cards/${id}`, input);

export const deleteBoardCard = (id: number) => request<void>('DELETE', `/api/board/cards/${id}`);

// ---------- Conta Google (design §5 e §10 da change add-google-workspace-integration) ----------

export const getGoogleStatus = () => request<GoogleStatus>('GET', '/api/google/status');

/** Começa a conexão de um clique: o navegador vai ao `authUrl` e volta por /api/google/callback (design §10.3 da change add-multi-user-sessions). */
export const connectGoogle = () => request<{ authUrl: string }>('POST', '/api/google/connect');

export const disconnectGoogle = () => request<void>('DELETE', '/api/google/connection');

export const startGoogleSync = () => request<{ started: true }>('POST', '/api/google/sync');
/** Chave "Marcar como lida no Google ao abrir a conversa" (add-chat-read-sync §6). */
export const setChatMarkRead = (enabled: boolean) => request<void>('PUT', '/api/google/chat-mark-read', { enabled });

// ---------- Caixa de entrada: e-mail (design §7.2.1, §7.3 e §10) ----------

export interface MailListFilters {
  category?: MailCategory;
  courseId?: number;
  unread?: boolean;
  q?: string;
}

export function getMailMessages(f: MailListFilters = {}) {
  const q = new URLSearchParams();
  if (f.category) q.set('category', f.category);
  if (f.courseId !== undefined) q.set('courseId', String(f.courseId));
  if (f.unread) q.set('unread', '1');
  if (f.q) q.set('q', f.q);
  const qs = q.toString();
  return request<MailListResponse>('GET', `/api/mail/messages${qs ? `?${qs}` : ''}`);
}

export const getMailMessage = (id: string) => request<MailDetail>('GET', `/api/mail/messages/${encodeURIComponent(id)}`);

/**
 * Filas de transferência, uma de cada vez em cada aba (add-chat-mail-attachments §8.1): uma aba nunca tem mais de uma
 * transferência do Chat nem mais de um download do Gmail ao mesmo tempo.
 */
const chatLane = serialLane();
const mailLane = serialLane();

/** Salva um Blob como arquivo, por um link temporário de `blob:`. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'anexo';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/**
 * Bytes de um anexo do Gmail como Blob com o tipo `mimeType` (para mostrar no app ou salvar). A rota responde sempre
 * `application/octet-stream`; o tipo vem dos metadados.
 */
export function fetchMailAttachment(id: string, n: number, mimeType: string): Promise<Blob> {
  return mailLane(async () => {
    const res = await fetch(`/api/mail/messages/${encodeURIComponent(id)}/attachments/${n}`, { headers: { 'X-Faculdoug': '1' } });
    if (!res.ok) {
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      onAuthFailure(res.status, payload?.error ?? null);
      throw new ApiError(res.status, payload?.error ?? null, null);
    }
    return new Blob([await res.blob()], { type: mimeType });
  });
}

/** Baixa um anexo do Gmail como arquivo (emenda da auditoria G2–G4). */
export async function downloadMailAttachment(id: string, n: number, filename: string): Promise<void> {
  saveBlob(await fetchMailAttachment(id, n, 'application/octet-stream'), filename);
}

export const markMailRead = (id: string) => request<void>('POST', `/api/mail/messages/${encodeURIComponent(id)}/read`);

export const getMailRules = () => request<MailRule[]>('GET', '/api/mail/rules');

/** Envio por clique (G3): o servidor recusa `clientId` repetido e nunca reenvia sozinho. */
export const sendMail = (input: MailSendInput) => request<{ id: string }>('POST', '/api/mail/send', input);

/** Envio de e-mail com anexos (add-chat-mail-attachments §8.1): multipart por XHR com progresso de 0 a 1. */
export function sendMailWithAttachments(input: MailSendInput, files: readonly { blob: Blob; filename: string }[], onProgress?: (fraction: number) => void): Promise<{ id: string }> {
  const fd = new FormData();
  fd.append('meta', JSON.stringify(input));
  for (const f of files) fd.append('attachment', f.blob, f.filename);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/mail/send');
    xhr.setRequestHeader('X-Faculdoug', '1');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(payload as { id: string });
      else {
        const p = (payload ?? {}) as { error?: string };
        onAuthFailure(xhr.status, p.error ?? null);
        reject(new ApiError(xhr.status, p.error ?? null, null));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.send(fd);
  });
}

export const putMailRules = (rules: Pick<MailRule, 'field' | 'pattern' | 'category' | 'courseId'>[]) =>
  request<MailRule[]>('PUT', '/api/mail/rules', { rules });

// ---------- Caixa de entrada: Chat (design §7.4 e §10) ----------

export const getChatSpaces = () => request<ChatSpace[]>('GET', '/api/chat/spaces');

/** `refresh=1` busca mensagens novas no Google antes de responder (conversa aberta, a cada 10 s). */
export const getChatMessages = (id: string, refresh: boolean) =>
  request<ChatMessage[]>('GET', `/api/chat/spaces/${encodeURIComponent(id)}/messages?refresh=${refresh ? 1 : 0}`);

/** Envio com `clientId` (vira o `requestId` no Google): o reenvio manual usa o mesmo e não duplica. */
export const sendChatMessage = (id: string, input: { text: string; clientId: string; attachment: ChatAttachmentRef | null }) =>
  request<ChatMessage>('POST', `/api/chat/spaces/${encodeURIComponent(id)}/messages`, input);

/** XHR com corpo cru (para ter progresso): cabeçalhos X-Faculdoug, content-type do arquivo e x-file-name (§8.1). */
export function uploadChatAttachment(spaceId: string, file: Blob, filename: string, onProgress?: (fraction: number) => void): Promise<{ ref: ChatAttachmentRef }> {
  return chatLane(
    () =>
      new Promise<{ ref: ChatAttachmentRef }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/chat/spaces/${encodeURIComponent(spaceId)}/attachments`);
        xhr.setRequestHeader('X-Faculdoug', '1');
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(filename));
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) onProgress?.(e.loaded / e.total);
        };
        xhr.onload = () => {
          let payload: unknown = null;
          try {
            payload = JSON.parse(xhr.responseText);
          } catch {
            payload = null;
          }
          if (xhr.status >= 200 && xhr.status < 300) resolve(payload as { ref: ChatAttachmentRef });
          else {
            const p = (payload ?? {}) as { error?: string };
            onAuthFailure(xhr.status, p.error ?? null);
            reject(new ApiError(xhr.status, p.error ?? null, null));
          }
        };
        xhr.onerror = () => reject(new ApiError(0, 'network'));
        xhr.send(file);
      }),
  );
}

/** Bytes de um anexo do Chat como Blob com o tipo `mimeType` (para mostrar no app ou salvar). */
export function fetchChatAttachment(spaceId: string, messageName: string, index: number, mimeType: string): Promise<Blob> {
  return chatLane(async () => {
    const msg = messageName.split('/').at(-1) ?? '';
    const res = await fetch(`/api/chat/spaces/${encodeURIComponent(spaceId)}/messages/${encodeURIComponent(msg)}/attachments/${index}`, { headers: { 'X-Faculdoug': '1' } });
    if (!res.ok) {
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      onAuthFailure(res.status, payload?.error ?? null);
      throw new ApiError(res.status, payload?.error ?? null, null);
    }
    return new Blob([await res.blob()], { type: mimeType });
  });
}

/** Busca de pessoas da Unipampa e DMs (change add-chat-search, design §5.1). */
export const searchChatPeople = (q: string) => request<ChatPerson[]>('GET', `/api/chat/people?q=${encodeURIComponent(q)}`);
export const lookupDirectMessage = (userId: string) => request<DirectMessageLookup>('POST', '/api/chat/direct-messages/lookup', { userId });
export const sendDirectMessage = (input: { userId: string; text: string; clientId: string }) =>
  request<DirectMessageSent>('POST', '/api/chat/direct-messages', input);

export const markChatSeen = (id: string) => request<void>('POST', `/api/chat/spaces/${encodeURIComponent(id)}/seen`);

// ---------- Entrega de trabalho (design.md §12) ----------

export const getSubmissionForm = (cmid: number) =>
  request<SubmissionFormResponse>('GET', `/api/assignments/${cmid}/submission-form`);

/**
 * Upload multipart com `confirm=true`. Usa XMLHttpRequest só para ter o progresso do envio
 * (`fetch` não informa o progresso do corpo). `onProgress` recebe de 0 a 1.
 */
export function submitAssignment(
  cmid: number,
  file: File,
  opts: { acceptStatement: boolean; onProgress?: (fraction: number) => void },
): Promise<SubmissionResult> {
  const fd = new FormData();
  fd.append('confirm', 'true');
  if (opts.acceptStatement) fd.append('acceptStatement', 'true');
  fd.append('file', file, file.name);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/assignments/${cmid}/submission`);
    xhr.setRequestHeader('X-Faculdoug', '1');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(payload as SubmissionResult);
      else {
        const p = (payload ?? {}) as { error?: string; step?: string };
        onAuthFailure(xhr.status, p.error ?? null);
        reject(new ApiError(xhr.status, p.error ?? null, p.step ?? null));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.send(fd);
  });
}

export const getSubmitForGradingForm = (cmid: number) =>
  request<SubmitForGradingFormResponse>('GET', `/api/assignments/${cmid}/submit-for-grading-form`);

export const submitForGrading = (cmid: number, acceptStatement: boolean) =>
  request<SubmissionResult>('POST', `/api/assignments/${cmid}/submit-for-grading`, { confirm: true, acceptStatement });

// ---------- Biblioteca / Pergamum (design §6.2 da change add-library) ----------

export const searchLibrary = (q: string, page: number) =>
  request<LibrarySearchResponse>('GET', `/api/library/search?q=${encodeURIComponent(q)}&page=${page}`);

export const getLibraryCopies = (id: string) =>
  request<LibraryCopiesResponse>('GET', `/api/library/titles/${encodeURIComponent(id)}/copies`);

export const getLibraryBibliography = () =>
  request<LibraryBibliographyResponse>('GET', '/api/library/bibliography');

// ---------- Push (design §9.3 da change add-push-notifications) ----------

export const getPushConfig = () => request<PushConfigResponse>('GET', '/api/push/config');

export const getPushSettings = () => request<PushSettingsResponse>('GET', '/api/push/settings');

export const putPushSettings = (prefs: PushPrefs) => request<{ prefs: PushPrefs }>('PUT', '/api/push/settings', prefs);

export const subscribePush = (body: { endpoint: string; keys: { p256dh: string; auth: string }; label: string }) =>
  request<{ id: string }>('POST', '/api/push/subscriptions', body);

export const deletePushDevice = (id: string) => request<void>('DELETE', `/api/push/subscriptions/${encodeURIComponent(id)}`);

export const sendPushTest = (id: string) => request<{ delivered: boolean }>('POST', '/api/push/test', { id });

export const sendPushPresence = () => request<void>('POST', '/api/push/presence');

// ---------- Empréstimos do Meu Pergamum (design §16.6 da change add-push-notifications) ----------

export const getLibraryLoans = () => request<LibraryLoansResponse>('GET', '/api/library/loans');

export const renewLibraryLoans = (items: { codExemplar: string; codBibliotecaExemplar: string }[]) =>
  request<LibraryRenewResponse>('POST', '/api/library/loans/renew', { items });
