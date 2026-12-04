// Textos da seção Conta Google (design §12.2 da change add-google-workspace-integration).
import type { GoogleFeature, GoogleStatus } from '@faculdoug/core';

export const GUIDE_GOOGLE_URL = 'https://github.com/doglaS2/faculdoug/blob/main/docs/guia-de-configuracao.md#conta-google';

export const FEATURE_LABEL: Record<GoogleFeature, string> = { agenda: 'Agenda', email: 'E-mail', chat: 'Chat', pessoas: 'Nomes e fotos no Chat' };

const API_NAME: Record<GoogleFeature, string> = { agenda: 'Google Calendar', email: 'Gmail', chat: 'Google Chat', pessoas: 'People' };

/** Mensagem do `connectError` (item 7). */
export function connectErrorText(code: string): string {
  if (code === 'access_denied') return 'Você cancelou a conexão.';
  if (code === 'admin_policy_enforced' || code === 'org_internal') return 'A Unipampa bloqueou este app para a sua conta.';
  return 'Não deu para conectar. Tente de novo.';
}

/** Aviso de API desligada no projeto do aluno, a partir do último `errorCode` (item 6). */
export function apiDisabledText(errorCode: string | null | undefined): string | null {
  const m = /^api_disabled:(agenda|email|chat|pessoas)$/.exec(errorCode ?? '');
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

// ---- Conexão colando o endereço (design §6 da change add-vps-hosting) ----

export const PASTE_CALLBACK_TEXT = 'Depois de autorizar, o Google abre uma página que não carrega. Copie o endereço dessa página e cole aqui.';

/** O campo para colar aparece só no modo `paste` (servidor com origem pública) e enquanto a conexão está em andamento. */
export function showPasteField(status: Pick<GoogleStatus, 'connectMode' | 'connecting'> | undefined): boolean {
  return status?.connectMode === 'paste' && status.connecting;
}

/** Erro de `POST /api/google/connect/callback`, pelo código da API. */
export function callbackErrorText(code: string | null): string {
  if (code === 'invalid_callback_url') return 'Esse endereço não é o da página de retorno. Copie o endereço inteiro, que começa com http://127.0.0.1.';
  if (code === 'no_connect_in_progress') return 'A conexão expirou. Clique em Conectar de novo.';
  return 'Não deu para concluir a conexão. Tente de novo.';
}
