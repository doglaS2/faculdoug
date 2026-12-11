// Leitura do JSON do cliente OAuth Web sem origem pública (design §4.6 da change add-multi-user-sessions).
import { describe, expect, it } from 'vitest';
import { parseClientJson } from './credentials';

const client = (redirectUris: string[]) =>
  JSON.stringify({ web: { client_id: 'abc.apps.googleusercontent.com', client_secret: 'segredo', redirect_uris: redirectUris } });

describe('parseClientJson sem publicOrigin', () => {
  it('aceita um cliente com algum redirect terminado em /api/google/callback', () => {
    expect(parseClientJson(client(['https://outro.exemplo/x', 'http://127.0.0.1:4317/api/google/callback']), null)).toEqual({
      clientId: 'abc.apps.googleusercontent.com',
      clientSecret: 'segredo',
    });
  });

  it('rejeita um cliente sem nenhum redirect para /api/google/callback', () => {
    expect(parseClientJson(client(['http://127.0.0.1:4317/oauth/callback']), null)).toBeNull();
  });
});
