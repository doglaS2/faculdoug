// ÚNICO ponto de acesso a dados do front (design.md §8.2). Toda chamada leva `X-Faculdoug: 1`.
// Na Fase 6, com VITE_RUNTIME=mobile, este módulo passa a reexportar api.mobile.ts.
import type {
  CalendarResponse,
  CourseCard,
  CourseDetail,
  DashboardResponse,
  HoursResponse,
  LinksResponse,
  Note,
  NoteInput,
  Notification,
  SessionCreated,
  SessionResponse,
  Settings,
  SyncStatus,
} from '@faculdoug/core';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(code ?? `http_${status}`);
    this.name = 'ApiError';
  }
}

async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'X-Faculdoug': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, payload?.error ?? null);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const getSession = () => request<SessionResponse>('GET', '/api/session');

export const login = (username: string, password: string) =>
  request<SessionCreated>('POST', '/api/session', { username, password });

export const logout = () => request<void>('DELETE', '/api/session');

export const getSyncStatus = () => request<SyncStatus>('GET', '/api/sync/status');

export const startSync = () => request<{ started: true }>('POST', '/api/sync');

export const resumeSync = (source: 'guri') => request<{ started: true }>('POST', '/api/sync/resume', { source });

export const getDashboard = () => request<DashboardResponse>('GET', '/api/dashboard');

export const getCourses = (scope: 'current' | 'past') => request<CourseCard[]>('GET', `/api/courses?scope=${scope}`);

export const getCourse = (id: string) => request<CourseDetail>('GET', `/api/courses/${encodeURIComponent(id)}`);

export const getCalendar = (month: string) => request<CalendarResponse>('GET', `/api/calendar?month=${month}`);

export const getNotifications = (unread: boolean) =>
  request<Notification[]>('GET', `/api/notifications?unread=${unread ? 1 : 0}`);

export const markNotificationsRead = (target: number[] | 'all') =>
  request<void>('POST', '/api/notifications/read', target === 'all' ? { all: true } : { ids: target });

export const getSettings = () => request<Settings>('GET', '/api/settings');

export const putSettings = (input: Partial<Settings>) => request<Settings>('PUT', '/api/settings', input);

export const getHours = () => request<HoursResponse>('GET', '/api/hours');

export const getLinks = () => request<LinksResponse>('GET', '/api/links');

export const putLink = (moodleCourseId: number, guriPlanoId: number | null) =>
  request<LinksResponse>('PUT', '/api/links', { moodleCourseId, guriPlanoId });

export const getNotes = () => request<Note[]>('GET', '/api/notes');

export const createNote = (input: NoteInput & Required<Pick<NoteInput, 'text' | 'color' | 'x' | 'y'>>) =>
  request<Note>('POST', '/api/notes', input);

export const patchNote = (id: number, input: NoteInput) => request<Note>('PATCH', `/api/notes/${id}`, input);

export const deleteNote = (id: number) => request<void>('DELETE', `/api/notes/${id}`);
