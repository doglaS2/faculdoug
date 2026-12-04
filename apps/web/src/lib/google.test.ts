import { describe, expect, it } from 'vitest';
import { apiDisabledText, callbackErrorText, connectErrorText, featureScopeWarning, inboxDefaultTab, missingFeaturesText, PASTE_CALLBACK_TEXT, RECONNECT_REQUIRED_TEXT, showPasteField } from './google';

describe('textos da seção Conta Google (design §12.2)', () => {
  it('connectError', () => {
    expect(connectErrorText('access_denied')).toBe('Você cancelou a conexão.');
    expect(connectErrorText('admin_policy_enforced')).toBe('A Unipampa bloqueou este app para a sua conta.');
    expect(connectErrorText('org_internal')).toBe('A Unipampa bloqueou este app para a sua conta.');
    expect(connectErrorText('state_mismatch')).toBe('Não deu para conectar. Tente de novo.');
  });

  it('API desligada só com error_code api_disabled:<feature>', () => {
    expect(apiDisabledText('api_disabled:agenda')).toBe('A API Google Calendar não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
    expect(apiDisabledText('api_disabled:email')).toBe('A API Gmail não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
    expect(apiDisabledText('api_disabled:chat')).toBe('A API Google Chat não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
    expect(apiDisabledText('network')).toBeNull();
    expect(apiDisabledText('api_disabled:outra')).toBeNull();
    expect(apiDisabledText(null)).toBeNull();
  });

  it('funcionalidades novas', () => {
    expect(missingFeaturesText(['email'])).toBe('Há funcionalidades novas. Reconecte para liberar: E-mail.');
    expect(missingFeaturesText(['email', 'chat'])).toBe('Há funcionalidades novas. Reconecte para liberar: E-mail, Chat.');
  });

  it('G5: People desligada, rótulo de pessoas e o aviso de reconexão de quem conectou antes da G5', () => {
    expect(apiDisabledText('api_disabled:pessoas')).toBe('A API People não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
    expect(missingFeaturesText(['pessoas'])).toBe('Há funcionalidades novas. Reconecte para liberar: Nomes e fotos no Chat.');
    expect(missingFeaturesText(['email', 'chat', 'pessoas'])).toBe('Há funcionalidades novas. Reconecte para liberar: E-mail, Chat, Nomes e fotos no Chat.');
    expect(featureScopeWarning({ connected: true, missingFeatures: ['pessoas'] }, 'pessoas')).toBe(
      'Reconecte sua conta Google em Configurações para liberar os nomes e as fotos do Chat.',
    );
  });
});

describe('aviso de reconexão e de funcionalidade sem escopo (design §5.3 e §12.2 item 5)', () => {
  it('texto do token revogado', () => {
    expect(RECONNECT_REQUIRED_TEXT).toBe('Sua conta Google desconectou. Reconecte para voltar a sincronizar.');
  });

  it('Agenda sem escopo com a conta conectada mostra o aviso', () => {
    expect(featureScopeWarning({ connected: true, missingFeatures: ['agenda'] }, 'agenda')).toBe(
      'Reconecte sua conta Google em Configurações para liberar a Agenda.',
    );
  });

  it('sem conta não mostra nada, mesmo com agenda em missingFeatures', () => {
    expect(featureScopeWarning({ connected: false, missingFeatures: ['agenda'] }, 'agenda')).toBeNull();
    expect(featureScopeWarning(undefined, 'agenda')).toBeNull();
  });

  it('com a Agenda concedida não mostra nada', () => {
    expect(featureScopeWarning({ connected: true, missingFeatures: [] }, 'agenda')).toBeNull();
    expect(featureScopeWarning({ connected: true, missingFeatures: ['email'] }, 'agenda')).toBeNull();
  });
});

describe('inboxDefaultTab', () => {
  it('/app/caixa abre o E-mail, ou o Chat quando só o Chat está concedido', () => {
    expect(inboxDefaultTab({ grantedFeatures: ['agenda', 'email', 'chat'] })).toBe('/app/caixa/email');
    expect(inboxDefaultTab({ grantedFeatures: ['agenda', 'chat'] })).toBe('/app/caixa/chat');
    expect(inboxDefaultTab({ grantedFeatures: [] })).toBe('/app/caixa/email');
    expect(inboxDefaultTab(undefined)).toBe('/app/caixa/email');
  });
});

describe('conexão Google colando o endereço (design §6 da change add-vps-hosting)', () => {
  it('showPasteField: só no modo paste e enquanto connecting', () => {
    expect(showPasteField({ connectMode: 'loopback', connecting: true })).toBe(false);
    expect(showPasteField({ connectMode: 'loopback', connecting: false })).toBe(false);
    expect(showPasteField({ connectMode: 'paste', connecting: false })).toBe(false);
    expect(showPasteField({ connectMode: 'paste', connecting: true })).toBe(true);
    expect(showPasteField(undefined)).toBe(false);
  });

  it('textos da tela', () => {
    expect(PASTE_CALLBACK_TEXT).toBe('Depois de autorizar, o Google abre uma página que não carrega. Copie o endereço dessa página e cole aqui.');
    expect(callbackErrorText('invalid_callback_url')).toBe('Esse endereço não é o da página de retorno. Copie o endereço inteiro, que começa com http://127.0.0.1.');
    expect(callbackErrorText('no_connect_in_progress')).toBe('A conexão expirou. Clique em Conectar de novo.');
    expect(callbackErrorText('outro')).toBe('Não deu para concluir a conexão. Tente de novo.');
    expect(callbackErrorText(null)).toBe('Não deu para concluir a conexão. Tente de novo.');
  });
});
