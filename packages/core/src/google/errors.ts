// Erros da integração Google (design §5.4, §7 e §16 da change add-google-workspace-integration).

/** Refresh recusado (`invalid_grant`) ou 401 depois de um refresh: pausa o Google até reconectar. */
export class GoogleAuthError extends Error {
  constructor(readonly code: 'reconnect_required') {
    super(code);
    this.name = 'GoogleAuthError';
  }
}

/**
 * Erro de uma API do Google que só pula a funcionalidade:
 * - `scope_missing`: 403 `insufficientPermissions`/`ACCESS_TOKEN_SCOPE_INSUFFICIENT`;
 * - `api_disabled`: 403 `accessNotConfigured`/`SERVICE_DISABLED`;
 * - `rate_limited`: 429 (ou 403 de limite) depois das 3 novas tentativas;
 * - `server_error`: 5xx (tratado como falha transitória, igual à rede);
 * - `unexpected_status`: outro 4xx, ou corpo que não é JSON.
 */
export class GoogleApiError extends Error {
  constructor(
    readonly code: 'scope_missing' | 'api_disabled' | 'rate_limited' | 'server_error' | 'unexpected_status',
    readonly status: number,
  ) {
    super(code);
    this.name = 'GoogleApiError';
  }
}

/** Falha na troca do código ou no `id_token` (o código vira `connectError`, design §5.2 passo 6). */
export class GoogleOAuthError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'GoogleOAuthError';
  }
}

/** Resposta do Google com formato inesperado (design §16: `parse_google_<feature>`). */
export class GoogleParseError extends Error {
  constructor(readonly what: string) {
    super(`parse_google_${what}`);
    this.name = 'GoogleParseError';
  }
}
