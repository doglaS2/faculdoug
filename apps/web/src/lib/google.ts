// Textos da seção Conta Google (design §12.2 da change add-google-workspace-integration).
import type { GoogleFeature, GoogleStatus } from '@faculdoug/core';

export const FEATURE_LABEL: Record<GoogleFeature, string> = { agenda: 'Agenda', email: 'E-mail', chat: 'Chat', pessoas: 'Nomes e fotos no Chat', conversas: 'Conversas novas no Chat', leitura: 'Leitura sincronizada no Chat' };

const API_NAME: Record<GoogleFeature, string> = { agenda: 'Google Calendar', email: 'Gmail', chat: 'Google Chat', pessoas: 'People', conversas: 'Google Chat', leitura: 'Google Chat' };

/** Sem cliente OAuth no servidor (design §12.3 da change add-multi-user-sessions). */
export const NO_CLIENT_TEXT = 'O administrador ainda não configurou o Google neste servidor.';

const CONNECT_RESULT_TEXT: Record<string, string> = {
  conectado: 'Conta Google conectada.',
  cancelado: 'Conexão cancelada.',
  bloqueado: 'A Unipampa bloqueou este app para a sua conta.',
  erro: 'Não consegui conectar. Tente de novo.',
};

/** Texto do `?google=<resultado>` da volta do Google (design §12.3); valor desconhecido ou ausente, `null`. */
export function connectResultText(result: string | null): string | null {
  return result !== null && Object.hasOwn(CONNECT_RESULT_TEXT, result) ? CONNECT_RESULT_TEXT[result]! : null;
}

/** Aviso de API desligada no projeto do aluno, a partir do último `errorCode` (item 6). */
export function apiDisabledText(errorCode: string | null | undefined): string | null {
  const m = /^api_disabled:(agenda|email|chat|pessoas|conversas|leitura)$/.exec(errorCode ?? '');
  return m ? `A API ${API_NAME[m[1] as GoogleFeature]} não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.` : null;
}

/** Aviso de funcionalidades novas (item 5): "Há funcionalidades novas. Reconecte para liberar: {lista}." */
export const missingFeaturesText = (missing: GoogleFeature[]): string =>
  `Há funcionalidades novas. Reconecte para liberar: ${missing.map((f) => FEATURE_LABEL[f]).join(', ')}.`;

/** Token revogado ou expirado, com `problem = 'reconnect_required'` (item 5). */
export const RECONNECT_REQUIRED_TEXT = 'Sua conta Google desconectou. Reconecte para voltar a sincronizar.';

const FEATURE_ARTICLE: Record<GoogleFeature, string> = {
  agenda: 'a Agenda',
  email: 'o E-mail',
  chat: 'o Chat',
  pessoas: 'os nomes e as fotos do Chat',
  conversas: 'as conversas novas no Chat',
  leitura: 'a leitura sincronizada do Chat',
};

/**
 * Aviso da tela de uma funcionalidade sem escopo (design §5.3): só com a conta conectada e a funcionalidade
 * em `missingFeatures` (implementada e não concedida). Sem conta, ou com a funcionalidade concedida, nada.
 */
export function featureScopeWarning(status: Pick<GoogleStatus, 'connected' | 'missingFeatures'> | undefined, feature: GoogleFeature): string | null {
  if (!status?.connected || !status.missingFeatures.includes(feature)) return null;
  return `Reconecte sua conta Google em Configurações para liberar ${FEATURE_ARTICLE[feature]}.`;
}

/** `/app/caixa`: aba E-mail, ou Chat quando só o Chat está concedido (design §12.1). */
export function inboxDefaultTab(status: Pick<GoogleStatus, 'grantedFeatures'> | undefined): '/app/caixa/email' | '/app/caixa/chat' {
  const granted = status?.grantedFeatures ?? [];
  return granted.includes('chat') && !granted.includes('email') ? '/app/caixa/chat' : '/app/caixa/email';
}
