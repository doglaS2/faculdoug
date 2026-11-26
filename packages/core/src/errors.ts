/** Códigos que pausam uma fonte de sincronização (design.md §6.11). */
export type AuthCode = 'invalid_credentials' | 'captcha_required';

/** `login_unexpected` não é `AuthCode`: não pausa a fonte e é tratado como erro de rede. */
export type AuthErrorCode = AuthCode | 'login_unexpected';

export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(code);
    this.name = 'AuthError';
  }
}

export class SessionExpired extends Error {
  constructor() {
    super('session_expired');
    this.name = 'SessionExpired';
  }
}

export class MoodleAjaxError extends Error {
  constructor(readonly errorcode: string) {
    super(errorcode);
    this.name = 'MoodleAjaxError';
  }
}

export function isAuthCode(code: string): code is AuthCode {
  return code === 'invalid_credentials' || code === 'captcha_required';
}

/** A página ou resposta não tem a estrutura esperada (design.md §16: `error_code='parse_<página>'`). */
export class ParseError extends Error {
  constructor(readonly page: string) {
    super(`parse_${page}`);
    this.name = 'ParseError';
  }
}
