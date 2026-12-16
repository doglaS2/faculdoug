import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

/** Usuário e senha fictícios numa URL, montados aqui para o secretlint não ler como credencial. */
const USERINFO = ['usuario', 'segredo'].join(':');

/** Lança e devolve a mensagem, para conferir que o valor recebido não aparece nela. */
function errorOf(env: NodeJS.ProcessEnv): string {
  try {
    loadConfig(env);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('loadConfig não lançou');
}

describe('loadConfig: variáveis da VPS (design §2 da change add-vps-hosting)', () => {
  it('sem as variáveis novas: publicOrigin e moodleProxyUrl são null', () => {
    const config = loadConfig({});
    expect(config.publicOrigin).toBeNull();
    expect(config.moodleProxyUrl).toBeNull();
  });

  it('as duas variáveis válidas', () => {
    const config = loadConfig({
      FACULDOUG_PUBLIC_ORIGIN: 'https://faculdoug.exemplo.ts.net',
      MOODLE_PROXY_URL: 'http://127.0.0.1:1056',
    });
    expect(config.publicOrigin).toBe('https://faculdoug.exemplo.ts.net');
    expect(config.moodleProxyUrl).toBe('http://127.0.0.1:1056');
  });

  it('FACULDOUG_MASTER_KEY_FILE vira masterKeyFile; vazio vira null', () => {
    expect(loadConfig({}).masterKeyFile).toBeNull();
    expect(loadConfig({ FACULDOUG_MASTER_KEY_FILE: '' }).masterKeyFile).toBeNull();
    expect(
      loadConfig({ FACULDOUG_MASTER_KEY_FILE: '/run/credentials/faculdoug.service/master-key' })
        .masterKeyFile,
    ).toBe('/run/credentials/faculdoug.service/master-key');
  });

  it('publicOrigin aceita porta e é guardada normalizada por new URL(v).origin', () => {
    expect(loadConfig({ FACULDOUG_PUBLIC_ORIGIN: 'https://FaculDoug.Exemplo.ts.net' }).publicOrigin).toBe(
      'https://faculdoug.exemplo.ts.net',
    );
    expect(
      loadConfig({ FACULDOUG_PUBLIC_ORIGIN: 'https://faculdoug.exemplo.ts.net:8443' }).publicOrigin,
    ).toBe('https://faculdoug.exemplo.ts.net:8443');
    expect(loadConfig({ FACULDOUG_PUBLIC_ORIGIN: 'https://faculdoug.exemplo.ts.net/' }).publicOrigin).toBe(
      'https://faculdoug.exemplo.ts.net',
    );
  });

  it.each([
    'http://faculdoug.exemplo.ts.net/app',
    'http://faculdoug.exemplo.ts.net',
    'https://faculdoug.exemplo.ts.net/app',
    'https://faculdoug.exemplo.ts.net?x=1',
    'https://faculdoug.exemplo.ts.net?',
    'https://faculdoug.exemplo.ts.net#frag',
    `https://${USERINFO}@faculdoug.exemplo.ts.net`,
    'https://faculdoug.exemplo.ts.net/.',
    'https://faculdoug.exemplo.ts.net\\',
    'https://faculdoug.exem\tplo.ts.net',
    'faculdoug.exemplo.ts.net',
    'não é url',
  ])('FACULDOUG_PUBLIC_ORIGIN=%s lança sem o valor na mensagem', (value) => {
    const message = errorOf({ FACULDOUG_PUBLIC_ORIGIN: value });
    expect(message).toBe('FACULDOUG_PUBLIC_ORIGIN inválida');
    expect(message).not.toContain('exemplo');
  });

  it.each([
    'https://127.0.0.1:1056',
    'http://127.0.0.1',
    'http://127.0.0.1:1056/caminho',
    'http://127.0.0.1:1056?x=1',
    'http://127.0.0.1:1056#frag',
    `http://${USERINFO}@127.0.0.1:1056`,
    'http://127.0.0.1:1056/.',
    'http://127.0.0.1:1056\\',
    'socks5://127.0.0.1:1055',
    '127.0.0.1:1056',
  ])('MOODLE_PROXY_URL=%s lança sem o valor na mensagem', (value) => {
    const message = errorOf({ MOODLE_PROXY_URL: value });
    expect(message).toBe('MOODLE_PROXY_URL inválida');
    expect(message).not.toContain('127.0.0.1');
    expect(message).not.toContain('segredo');
  });

  it('MOODLE_PROXY_URL aceita barra final e porta explícita', () => {
    expect(loadConfig({ MOODLE_PROXY_URL: 'http://127.0.0.1:1056/' }).moodleProxyUrl).toBe(
      'http://127.0.0.1:1056',
    );
    expect(loadConfig({ MOODLE_PROXY_URL: 'http://localhost:80' }).moodleProxyUrl).toBe(
      'http://localhost:80',
    );
  });

  it('variável vazia vale como ausente', () => {
    const config = loadConfig({ FACULDOUG_PUBLIC_ORIGIN: '', MOODLE_PROXY_URL: '' });
    expect(config.publicOrigin).toBeNull();
    expect(config.moodleProxyUrl).toBeNull();
  });
});

describe('loadConfig: FACULDOUG_TRUSTED_PROXY_HOPS (design §4.1 da change harden-pentest-findings)', () => {
  it('ausente dá 0', () => {
    expect(loadConfig({}).trustedProxyHops).toBe(0);
  });

  it("'1' dá 1", () => {
    expect(loadConfig({ FACULDOUG_TRUSTED_PROXY_HOPS: '1' }).trustedProxyHops).toBe(1);
  });

  it.each(['4', '-1', 'x', '1.5'])('%s lança FACULDOUG_TRUSTED_PROXY_HOPS inválida', (value) => {
    expect(errorOf({ FACULDOUG_TRUSTED_PROXY_HOPS: value })).toBe('FACULDOUG_TRUSTED_PROXY_HOPS inválida');
  });
});

describe('loadConfig: estado do servidor (design §1 da change add-server-status)', () => {
  it('sem as variáveis novas: deployStateFile e systemdUnit são null, e serverWatch é true', () => {
    const config = loadConfig({});
    expect(config.deployStateFile).toBeNull();
    expect(config.systemdUnit).toBeNull();
    expect(config.serverWatch).toBe(true);
  });

  it('as duas variáveis definidas', () => {
    const config = loadConfig({
      FACULDOUG_DEPLOY_STATE: '/var/lib/faculdoug-deploy/state.json',
      FACULDOUG_SYSTEMD_UNIT: 'faculdoug',
    });
    expect(config.deployStateFile).toBe('/var/lib/faculdoug-deploy/state.json');
    expect(config.systemdUnit).toBe('faculdoug');
  });

  it('variável vazia vale como ausente', () => {
    const config = loadConfig({ FACULDOUG_DEPLOY_STATE: '', FACULDOUG_SYSTEMD_UNIT: '' });
    expect(config.deployStateFile).toBeNull();
    expect(config.systemdUnit).toBeNull();
  });

  it('FACULDOUG_SYSTEMD_UNIT aceita os caracteres de nome de unidade', () => {
    expect(loadConfig({ FACULDOUG_SYSTEMD_UNIT: 'faculdoug@1.service' }).systemdUnit).toBe(
      'faculdoug@1.service',
    );
    expect(loadConfig({ FACULDOUG_SYSTEMD_UNIT: 'Faculdoug_app-2' }).systemdUnit).toBe('Faculdoug_app-2');
  });

  it.each(['faculdoug; rm', '-x', '--help', 'faculdoug unit', 'faculdoug/../x', '.faculdoug', 'faculdoug\n'])(
    'FACULDOUG_SYSTEMD_UNIT=%j lança sem o valor na mensagem',
    (value) => {
      const message = errorOf({ FACULDOUG_SYSTEMD_UNIT: value });
      expect(message).toBe('FACULDOUG_SYSTEMD_UNIT inválida');
      expect(message).not.toContain(value.trim());
    },
  );

  it('FACULDOUG_SERVER_WATCH=off desliga o vigia; outro valor mantém ligado', () => {
    expect(loadConfig({ FACULDOUG_SERVER_WATCH: 'off' }).serverWatch).toBe(false);
    expect(loadConfig({ FACULDOUG_SERVER_WATCH: 'on' }).serverWatch).toBe(true);
    expect(loadConfig({ FACULDOUG_SERVER_WATCH: '' }).serverWatch).toBe(true);
  });
});

describe('loadConfig: cardápio do RU (design §4 da change add-ru-menu)', () => {
  it('padrão de 6 horas (21600000 ms) e aceita inteiro positivo', () => {
    expect(loadConfig({}).ruMenuSyncIntervalMs).toBe(21_600_000);
    expect(loadConfig({ FACULDOUG_RU_MENU_SYNC_INTERVAL_MS: '5000' }).ruMenuSyncIntervalMs).toBe(5000);
  });

  it.each(['', '0', '-1', '-21600000', '1.5', 'NaN', 'abc'])(
    'FACULDOUG_RU_MENU_SYNC_INTERVAL_MS=%j inválido volta ao padrão de 6 horas',
    (value) => {
      expect(loadConfig({ FACULDOUG_RU_MENU_SYNC_INTERVAL_MS: value }).ruMenuSyncIntervalMs).toBe(21_600_000);
    },
  );
});

describe('loadConfig: Pergamum (design §4.1 e §8 da change add-library)', () => {
  it('usa https://unipampa.pergamum.com.br/ por padrão e garante barra final', () => {
    expect(loadConfig({}).pergamumBaseUrl).toBe('https://unipampa.pergamum.com.br/');
    expect(loadConfig({ PERGAMUM_BASE_URL: '' }).pergamumBaseUrl).toBe('https://unipampa.pergamum.com.br/');
    expect(loadConfig({ PERGAMUM_BASE_URL: 'http://127.0.0.1:4400/pergamum' }).pergamumBaseUrl).toBe(
      'http://127.0.0.1:4400/pergamum/',
    );
    expect(loadConfig({ PERGAMUM_BASE_URL: 'http://127.0.0.1:4400/pergamum/' }).pergamumBaseUrl).toBe(
      'http://127.0.0.1:4400/pergamum/',
    );
  });
});

describe('loadConfig: Web Push (design §4.2 e §5.2 da change add-push-notifications)', () => {
  const ORIGIN = 'https://faculdoug.exemplo.ts.net';

  it('sem as variáveis, o push fica desligado', () => {
    expect(loadConfig({})).toMatchObject({ vapidKeyFile: null, pushTestOrigin: null });
  });

  it('a chave exige a origem pública', () => {
    expect(() =>
      loadConfig({ FACULDOUG_VAPID_KEY_FILE: '/run/credentials/faculdoug.service/vapid-key' }),
    ).toThrow('FACULDOUG_VAPID_KEY_FILE exige FACULDOUG_PUBLIC_ORIGIN');
    expect(
      loadConfig({ FACULDOUG_VAPID_KEY_FILE: '/x/vapid-key', FACULDOUG_PUBLIC_ORIGIN: ORIGIN }).vapidKeyFile,
    ).toBe('/x/vapid-key');
  });

  it('origem de teste só em http://127.0.0.1:<porta>', () => {
    expect(loadConfig({ FACULDOUG_PUSH_TEST_ORIGIN: 'http://127.0.0.1:4400' }).pushTestOrigin).toBe(
      'http://127.0.0.1:4400',
    );
  });

  it.each([
    'http://exemplo.org:4400',
    'https://127.0.0.1:4400',
    'http://127.0.0.1',
    'http://127.0.0.1:4400/',
    'http://localhost:4400',
    'http://127.0.0.1:0',
    'http://127.0.0.1:70000',
  ])('FACULDOUG_PUSH_TEST_ORIGIN=%j derruba a subida', (value) => {
    expect(() => loadConfig({ FACULDOUG_PUSH_TEST_ORIGIN: value })).toThrow(
      'FACULDOUG_PUSH_TEST_ORIGIN inválida',
    );
  });
});
