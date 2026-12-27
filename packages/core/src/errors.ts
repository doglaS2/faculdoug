import { HttpTransportError } from './http/types';

/** Códigos que pausam uma fonte de sincronização (design.md §6.11). */
export type AuthCode = 'invalid_credentials' | 'captcha_required' | 'session_expired';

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

/**
 * `requireloginerror` numa chamada AJAX de uma cadeira: com a sessão viva, o Moodle recusou o acesso à cadeira
 * (matrícula suspensa ou encerrada, cadeira oculta). Não é sessão expirada: a sincronização pula só essa cadeira.
 */
export class MoodleCourseDenied extends MoodleAjaxError {
  constructor(readonly courseId: number) {
    super('requireloginerror');
    this.name = 'MoodleCourseDenied';
  }
}

export function isAuthCode(code: string): code is AuthCode {
  return code === 'invalid_credentials' || code === 'captcha_required' || code === 'session_expired';
}

/** A página ou resposta não tem a estrutura esperada (design.md §16: `error_code='parse_<página>'`). */
export class ParseError extends Error {
  constructor(readonly page: string) {
    super(`parse_${page}`);
    this.name = 'ParseError';
  }
}

/** Códigos de falha da entrega de trabalho (design.md §12). */
export type SubmissionErrorCode =
  | 'unsupported'
  | 'invalid_file'
  | 'too_many_files'
  | 'statement_required'
  | 'upload_failed'
  | 'not_persisted'
  | 'submit_unavailable'
  | 'not_submitted'
  /** Rede, timeout, sessão ou página sem estrutura no meio do fluxo; `step` diz onde. */
  | 'step_failed';

/** Passo do fluxo de §12 em que a entrega falhou (§16: "erro mostrado com o passo"). */
export type SubmissionStep = 'validate' | 'delete' | 'upload' | 'save' | 'verify' | 'submit';

export class SubmissionError extends Error {
  constructor(
    readonly code: SubmissionErrorCode,
    readonly step: SubmissionStep,
    /** Mensagem devolvida pelo Moodle (ex.: o `error` do upload), quando houver. */
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = 'SubmissionError';
  }
}

/**
 * Status inesperado do Pergamum (design §1 da change add-library): 403, 5xx, 409 inesperado ou 200 não JSON.
 * A rota trata 5xx e 200 não JSON como Pergamum fora do ar e os 4xx como erro do app.
 */
export class PergamumStatusError extends Error {
  constructor(readonly status: number) {
    super(`pergamum_status_${status}`);
    this.name = 'PergamumStatusError';
  }
}

/**
 * O corpo de um upload do Chat teve mais ou menos bytes que o `content-length` declarado (change
 * add-chat-mail-attachments §5.4). Mensagem fixa, sem números nem nomes.
 */
export class AttachmentLengthMismatch extends Error {
  constructor() {
    super('attachment_length_mismatch');
    this.name = 'AttachmentLengthMismatch';
  }
}

/** Por que o GURI foi dado como fora do ar. Nunca carrega HTML, URL nem dado do aluno. */
export type GuriUnavailableReason = 'status' | 'empty' | 'maintenance' | 'timeout' | 'network';

/**
 * O GURI está fora do ar (ele cai de madrugada e em alguns fins de semana): 5xx, corpo vazio, página de
 * manutenção ou HTML que não é do GURI, timeout ou rede. Estende `HttpTransportError` para quem já trata
 * falha de transporte continuar tratando; na sincronização vira `error_code='guri_unavailable'`.
 */
export class GuriUnavailable extends HttpTransportError {
  constructor(readonly reason: GuriUnavailableReason) {
    super('network', 'guri_unavailable');
    this.name = 'GuriUnavailable';
  }
}
