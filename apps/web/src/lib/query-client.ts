// Cliente do React Query compartilhado (design §12.1 da change add-multi-user-sessions): o `api.ts` invalida a sessão
// por ele quando a API responde 401 not_authenticated ou 403 terms_required.
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});
