import { describe, expect, it } from 'vitest';
import { apiDisabledText, connectErrorText, missingFeaturesText } from './google';

describe('textos da seção Conta Google (design §12.2)', () => {
  it('connectError', () => {
    expect(connectErrorText('access_denied')).toBe('Você cancelou a conexão.');
    expect(connectErrorText('admin_policy_enforced')).toBe('A Unipampa bloqueou este app para a sua conta.');
    expect(connectErrorText('org_internal')).toBe('A Unipampa bloqueou este app para a sua conta.');
    expect(connectErrorText('state_mismatch')).toBe('Não deu para conectar. Tente de novo.');
  });

  it('API desligada só com error_code api_disabled:<feature>', () => {
    expect(apiDisabledText('api_disabled:agenda')).toBe('A API Google Calendar não está ativada no seu projeto. Veja o passo 3 do README.');
    expect(apiDisabledText('api_disabled:email')).toBe('A API Gmail não está ativada no seu projeto. Veja o passo 3 do README.');
    expect(apiDisabledText('api_disabled:chat')).toBe('A API Google Chat não está ativada no seu projeto. Veja o passo 3 do README.');
    expect(apiDisabledText('network')).toBeNull();
    expect(apiDisabledText(null)).toBeNull();
  });

  it('funcionalidades novas', () => {
    expect(missingFeaturesText(['email'])).toBe('Há funcionalidades novas. Reconecte para liberar: E-mail.');
    expect(missingFeaturesText(['email', 'chat'])).toBe('Há funcionalidades novas. Reconecte para liberar: E-mail, Chat.');
  });
});
