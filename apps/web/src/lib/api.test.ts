// Tratamento global da sessão (design §12.1 da change add-multi-user-sessions).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onAuthFailure } from './api';
import { queryKeys } from './queries';
import { queryClient } from './query-client';

afterEach(() => vi.restoreAllMocks());

describe('onAuthFailure', () => {
  it('401 not_authenticated e 403 terms_required invalidam a sessão', () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    onAuthFailure(401, 'not_authenticated');
    onAuthFailure(403, 'terms_required');
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenNthCalledWith(1, { queryKey: queryKeys.session });
    expect(spy).toHaveBeenNthCalledWith(2, { queryKey: queryKeys.session });
  });

  it('401 invalid_credentials e outros erros não invalidam', () => {
    const spy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    onAuthFailure(401, 'invalid_credentials');
    onAuthFailure(403, 'forbidden');
    onAuthFailure(500, 'internal');
    onAuthFailure(401, null);
    expect(spy).not.toHaveBeenCalled();
  });
});
