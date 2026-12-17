import { describe, expect, it } from 'vitest';
import { apiDisabledText, connectResultText, featureScopeWarning, inboxDefaultTab, missingFeaturesText, NO_CLIENT_TEXT, RECONNECT_REQUIRED_TEXT } from './google';

describe('textos da seção Conta Google (design §12.2)', () => {
  it('resultado da volta do Google (?google=) e o estado sem cliente (design §12.3 da change add-multi-user-sessions)', () => {
    expect(connectResultText('conectado')).toBe('Conta Google conectada.');
    expect(connectResultText('cancelado')).toBe('Conexão cancelada.');
    expect(connectResultText('bloqueado')).toBe('A Unipampa bloqueou este app para a sua conta.');
    expect(connectResultText('erro')).toBe('Não consegui conectar. Tente de novo.');
    expect(connectResultText('outro')).toBeNull();
    expect(connectResultText('toString')).toBeNull();
    expect(connectResultText(null)).toBeNull();
    expect(NO_CLIENT_TEXT).toBe('O administrador ainda não configurou o Google neste servidor.');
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

  it('add-chat-read-sync: rótulo de leitura e a API desligada', () => {
    expect(missingFeaturesText(['leitura'])).toBe('Há funcionalidades novas. Reconecte para liberar: Leitura sincronizada no Chat.');
    expect(apiDisabledText('api_disabled:leitura')).toBe('A API Google Chat não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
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

describe('bloco conversas (add-chat-search §2)', () => {
  it('reconexão, aviso do rascunho e API desligada', () => {
    expect(missingFeaturesText(['conversas'])).toBe('Há funcionalidades novas. Reconecte para liberar: Conversas novas no Chat.');
    expect(featureScopeWarning({ connected: true, missingFeatures: ['conversas'] }, 'conversas')).toBe(
      'Reconecte sua conta Google em Configurações para liberar as conversas novas no Chat.',
    );
    expect(featureScopeWarning({ connected: true, missingFeatures: [] }, 'conversas')).toBeNull();
    expect(apiDisabledText('api_disabled:conversas')).toBe('A API Google Chat não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
  });
});
