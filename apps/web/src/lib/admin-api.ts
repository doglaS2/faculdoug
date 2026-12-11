// Chamadas da área do administrador (design §9 e §12.1 da change add-multi-user-sessions), sobre o mesmo `request()`.
import type { ServerStatus } from '@faculdoug/core';
import { request } from './api';

export interface AdminSession {
  authenticated: boolean;
  username?: string;
}

export interface AdminStudent {
  id: string;
  matricula: string;
  /** ISO 8601. */
  createdAt: string;
  lastSeenAt: string;
}

export interface ServerAlert {
  title: string;
  body: string;
  createdAt: string;
}

export const getAdminSession = () => request<AdminSession>('GET', '/api/admin/session');

export const adminLogin = (username: string, password: string, code: string) =>
  request<void>('POST', '/api/admin/session', { username, password, code });

export const adminLogout = () => request<void>('POST', '/api/admin/session/logout');

export const listStudents = () => request<AdminStudent[]>('GET', '/api/admin/students');

export const deleteStudentAsAdmin = (id: string) => request<void>('DELETE', `/api/admin/students/${encodeURIComponent(id)}`);

export const getAdminServerStatus = () => request<ServerStatus>('GET', '/api/admin/server/status');

export const listServerAlerts = () => request<ServerAlert[]>('GET', '/api/admin/server/alerts');

export const getAdminGoogleClient = () => request<{ client: 'present' | 'missing' }>('GET', '/api/admin/google/client');

/** Envia o conteúdo do JSON do cliente OAuth Web lido no navegador (`file.text()` ou colado). */
export const putAdminGoogleClient = (json: string) => request<void>('PUT', '/api/admin/google/client', { json });

export const deleteAdminGoogleClient = () => request<void>('DELETE', '/api/admin/google/client');
