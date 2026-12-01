// Textos da seção Conta Google (design §12.2 da change add-google-workspace-integration).
import type { GoogleFeature } from '@faculdoug/core';

export const README_GOOGLE_URL = 'https://github.com/doglaS2/faculdoug#conta-google';

export const FEATURE_LABEL: Record<GoogleFeature, string> = { agenda: 'Agenda', email: 'E-mail', chat: 'Chat' };

const API_NAME: Record<GoogleFeature, string> = { agenda: 'Google Calendar', email: 'Gmail', chat: 'Google Chat' };

/** Mensagem do `connectError` (item 7). */
export function connectErrorText(code: string): string {
  if (code === 'access_denied') return 'Você cancelou a conexão.';
  if (code === 'admin_policy_enforced' || code === 'org_internal') return 'A Unipampa bloqueou este app para a sua conta.';
  return 'Não deu para conectar. Tente de novo.';
}

/** Aviso de API desligada no projeto do aluno, a partir do último `errorCode` (item 6). */
export function apiDisabledText(errorCode: string | null | undefined): string | null {
  const m = /^api_disabled:(agenda|email|chat)$/.exec(errorCode ?? '');
  return m ? `A API ${API_NAME[m[1] as GoogleFeature]} não está ativada no seu projeto. Veja o passo 3 do README.` : null;
}

/** Aviso de funcionalidades novas (item 5): "Há funcionalidades novas. Reconecte para liberar: {lista}." */
export const missingFeaturesText = (missing: GoogleFeature[]): string =>
  `Há funcionalidades novas. Reconecte para liberar: ${missing.map((f) => FEATURE_LABEL[f]).join(', ')}.`;
