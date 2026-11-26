import { useQuery } from '@tanstack/react-query';
import { getSession, getSyncStatus } from './api';

export const queryKeys = {
  session: ['session'] as const,
  syncStatus: ['sync-status'] as const,
};

export const useSession = () => useQuery({ queryKey: queryKeys.session, queryFn: getSession });

export const useSyncStatus = () =>
  useQuery({ queryKey: queryKeys.syncStatus, queryFn: getSyncStatus, refetchInterval: 60_000 });
