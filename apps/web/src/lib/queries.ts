import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import {
  getAcademic,
  getCalendar,
  getChatMessages,
  getChatSpaces,
  getCourse,
  getCourses,
  getDashboard,
  getGoogleStatus,
  getHours,
  getLibraryBibliography,
  getLibraryCopies,
  getLinks,
  getMailMessage,
  getMailMessages,
  getMailRules,
  getNotes,
  type MailListFilters,
  getNotifications,
  getServerStatus,
  getSession,
  getSettings,
  getSyncStatus,
  searchLibrary,
} from './api';

export const queryKeys = {
  session: ['session'] as const,
  syncStatus: ['sync-status'] as const,
  dashboard: ['dashboard'] as const,
  courses: (scope: 'current' | 'past') => ['courses', scope] as const,
  course: (id: string) => ['course', id] as const,
  calendar: (month: string) => ['calendar', month] as const,
  notifications: (unread: boolean) => ['notifications', unread ? 'unread' : 'all'] as const,
  hours: ['hours'] as const,
  academic: ['academic'] as const,
  links: ['links'] as const,
  settings: ['settings'] as const,
  notes: ['notes'] as const,
  googleStatus: ['google-status'] as const,
  serverStatus: ['server-status'] as const,
  mailMessages: (f: MailListFilters) => ['mail', 'messages', f] as const,
  mailMessage: (id: string) => ['mail', 'message', id] as const,
  mailRules: ['mail', 'rules'] as const,
  chatSpaces: ['chat', 'spaces'] as const,
  chatMessages: (id: string) => ['chat', 'messages', id] as const,
  librarySearch: (q: string) => ['library', 'search', q] as const,
  libraryCopies: (id: string) => ['library', 'copies', id] as const,
  libraryBibliography: ['library', 'bibliography'] as const,
};

/**
 * Chaves dos dados que mudam depois de uma sincronização. `mail` entra porque o fim da sincronização do Moodle
 * reclassifica os e-mails (design §7.3). `academic` entra para a Grade e as Horas recarregarem o histórico do
 * GURI sem trocar de tela (R1.10 de add-academic-record).
 */
export const DATA_KEYS = [['dashboard'], ['courses'], ['course'], ['calendar'], ['notifications'], ['hours'], ['links'], ['notes'], ['mail'], ['academic']] as const;

export const useSession = () => useQuery({ queryKey: queryKeys.session, queryFn: getSession });

/** Status a cada 60 s; enquanto há sincronização em curso, a cada 1 s, para a pill e os dados acompanharem. */
export const useSyncStatus = () =>
  useQuery({
    queryKey: queryKeys.syncStatus,
    queryFn: getSyncStatus,
    refetchInterval: (q) => (q.state.data?.running ? 1000 : 60_000),
  });

/** Chaves recarregadas quando termina uma execução do agendador Google: calendário, e-mail, chat, notificações e o status da conta. */
export const GOOGLE_RUN_KEYS = [['calendar'], ['mail'], ['chat'], ['notifications'], queryKeys.googleStatus] as const;

/**
 * Sincronização Google (agendador próprio, design §12.3): quando `lastRun.google.finishedAt` muda, recarrega
 * o calendário, as notificações e o status Google (pausa de reconexão, `lastSyncAt`). A primeira leitura não conta.
 */
export function keysAfterGoogleRun(previous: string | null | undefined, finished: string | null): readonly (readonly string[])[] {
  return previous !== undefined && finished !== previous ? GOOGLE_RUN_KEYS : [];
}

/** Quando uma sincronização termina, recarrega os dados da tela. */
export function useRefreshAfterSync() {
  const queryClient = useQueryClient();
  const { data } = useSyncStatus();
  const wasRunning = useRef(false);
  const lastFinished = useRef<string | null | undefined>(undefined);
  const lastGoogle = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!data) return;
    const finished = data.lastRun.moodle?.finishedAt ?? null;
    const changed = lastFinished.current !== undefined && finished !== lastFinished.current;
    if ((wasRunning.current && !data.running) || changed) {
      for (const key of DATA_KEYS) void queryClient.invalidateQueries({ queryKey: key });
    }
    const google = data.lastRun.google?.finishedAt ?? null;
    for (const key of keysAfterGoogleRun(lastGoogle.current, google)) void queryClient.invalidateQueries({ queryKey: key });
    wasRunning.current = data.running;
    lastFinished.current = finished;
    lastGoogle.current = google;
  }, [data, queryClient]);
}

export const useDashboard = (opts: { enabled?: boolean } = {}) =>
  useQuery({ queryKey: queryKeys.dashboard, queryFn: getDashboard, enabled: opts.enabled ?? true });

export const useCourses = (scope: 'current' | 'past') =>
  useQuery({ queryKey: queryKeys.courses(scope), queryFn: () => getCourses(scope) });

export const useCourse = (id: string) => useQuery({ queryKey: queryKeys.course(id), queryFn: () => getCourse(id) });

export const useCalendar = (month: string) =>
  useQuery({ queryKey: queryKeys.calendar(month), queryFn: () => getCalendar(month) });

export const useNotifications = (unread: boolean) =>
  useQuery({ queryKey: queryKeys.notifications(unread), queryFn: () => getNotifications(unread), refetchInterval: 60_000 });

export const useHours = () => useQuery({ queryKey: queryKeys.hours, queryFn: getHours });

export const useAcademic = () => useQuery({ queryKey: queryKeys.academic, queryFn: getAcademic });

export const useLinks = () => useQuery({ queryKey: queryKeys.links, queryFn: getLinks });

export const useSettings = () => useQuery({ queryKey: queryKeys.settings, queryFn: getSettings });

/** Teto do polling rápido enquanto conecta (design §12.2 estado 3). */
const CONNECT_POLL_MAX_MS = 5 * 60_000;
let connectingSince: number | null = null;

/** Status da conta Google: a cada 2 s enquanto conecta, por no máximo 5 min; senão a cada 60 s. */
export const useGoogleStatus = () =>
  useQuery({
    queryKey: queryKeys.googleStatus,
    queryFn: getGoogleStatus,
    refetchInterval: (q) => {
      if (!q.state.data?.connecting) {
        connectingSince = null;
        return 60_000;
      }
      connectingSince ??= Date.now();
      return Date.now() - connectingSince < CONNECT_POLL_MAX_MS ? 2000 : 60_000;
    },
  });

/** Estado do servidor na VPS (design §5 da change add-server-status), a cada 60 s. */
export const useServerStatus = () => useQuery({ queryKey: queryKeys.serverStatus, queryFn: getServerStatus, refetchInterval: 60_000 });

export const useNotes = () => useQuery({ queryKey: queryKeys.notes, queryFn: getNotes });

/** Lista da aba E-mail; só busca com o e-mail liberado (sem ele a API responde 409). */
export const useMailMessages = (f: MailListFilters, enabled: boolean) =>
  useQuery({ queryKey: queryKeys.mailMessages(f), queryFn: () => getMailMessages(f), enabled, placeholderData: (prev) => prev });

/** Corpo lido no Gmail na hora de abrir (design D6): fica só no cache em memória, sem nova tentativa automática. */
export const useMailMessage = (id: string | null) =>
  useQuery({ queryKey: queryKeys.mailMessage(id ?? ''), queryFn: () => getMailMessage(id!), enabled: id !== null, retry: false, staleTime: 60_000 });

export const useMailRules = (enabled = true) => useQuery({ queryKey: queryKeys.mailRules, queryFn: getMailRules, enabled });

/** Conversas da aba Chat; só busca com o Chat liberado (sem ele a API responde 409). */
export const useChatSpaces = (enabled: boolean) => useQuery({ queryKey: queryKeys.chatSpaces, queryFn: getChatSpaces, enabled });

/** Intervalo da conversa aberta (design D10): o react-query pausa com a aba do navegador oculta. */
export const CHAT_POLL_MS = 10_000;

/**
 * Mensagens da conversa aberta: a primeira leitura vem do banco; as seguintes, a cada 10 s com a aba visível,
 * pedem `refresh=1` (o servidor busca no Google).
 */
export function useChatMessages(id: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: queryKeys.chatMessages(id ?? ''),
    queryFn: () => getChatMessages(id!, queryClient.getQueryData(queryKeys.chatMessages(id!)) !== undefined),
    enabled: id !== null,
    refetchInterval: CHAT_POLL_MS,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

// ---------- Biblioteca / Pergamum (design §6.2 da change add-library) ----------

export const useLibrarySearch = (q: string) =>
  useInfiniteQuery({
    queryKey: queryKeys.librarySearch(q),
    queryFn: ({ pageParam }) => searchLibrary(q, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore && last.page < 50 ? last.page + 1 : undefined),
    enabled: q.length >= 3,
    placeholderData: (prev) => (q.length >= 3 ? prev : undefined),
    retry: false,
  });

export const useLibraryCopies = (id: string) =>
  useQuery({
    queryKey: queryKeys.libraryCopies(id),
    queryFn: () => getLibraryCopies(id),
    staleTime: 3 * 60_000,
    retry: false,
  });

export const useLibraryBibliography = () =>
  useQuery({
    queryKey: queryKeys.libraryBibliography,
    queryFn: getLibraryBibliography,
    staleTime: 30 * 60_000,
    retry: false,
  });
