// G1.7: seção Conta Google, banner de reconexão e desconexão (design §12.2 da change add-google-workspace-integration).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatTz } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { ab, APP_URL, attr, axe, click, count, evalJs, fill, MOCK_URL, open, shot, snap, text, theme, upload, viewport, wait } from './support/ab';
import { connectGoogle, getGoogleStatus, googleSyncNow, MOCK_CLIENT_JSON, mockScenario } from './support/fixture';

const SECTION = '[data-settings-section="google"]';
const HEADERS = { Origin: APP_URL, 'X-Faculdoug': '1' };

function clientFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-google-'));
  const path = join(dir, 'cliente-ficticio.json');
  writeFileSync(path, MOCK_CLIENT_JSON);
  return path;
}

async function openSettings(): Promise<void> {
  await open('/app/configuracoes');
  await wait(`${SECTION} [data-google-state]`);
}

/** O agent-browser não abre aba nova: o teste segue o `authUrl` na mesma aba quando quer. */
async function stubWindowOpen(): Promise<void> {
  await evalJs('(window.open = () => null, true)');
}

async function googleEventsCount(): Promise<number> {
  const months = await Promise.all(
    [0, 1].map(async (i) => {
      // mês atual e o seguinte em São Paulo, por aritmética de calendário (sem fuso)
      const [y, m] = formatTz(new Date(), 'yyyy-MM').split('-').map(Number) as [number, number];
      const idx = y * 12 + (m - 1) + i;
      const month = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
      const res = await fetch(`${APP_URL}/api/calendar?month=${month}`, { headers: { 'X-Faculdoug': '1' } });
      return ((await res.json()) as { days: { events: unknown[] }[] }).days.reduce((n, day) => n + day.events.length, 0);
    }),
  );
  return months[0]! + months[1]!;
}

describe('Conta Google em Configurações', () => {
  it('o E2E usa o mock do Google em 127.0.0.1 (nunca o Google real)', async () => {
    const put = await fetch(`${APP_URL}/api/google/client`, { method: 'PUT', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ json: MOCK_CLIENT_JSON }) });
    expect(put.status).toBe(204);
    const res = await fetch(`${APP_URL}/api/google/connect`, { method: 'POST', headers: HEADERS });
    const { authUrl } = (await res.json()) as { authUrl: string };
    expect(authUrl.startsWith(`${MOCK_URL}/google/oauth/auth?`)).toBe(true);
    expect(new URL(authUrl).hostname).toBe('127.0.0.1');
    await fetch(`${APP_URL}/api/google/connect/cancel`, { method: 'POST', headers: HEADERS });
  });

  it('sem cliente: texto, passo a passo do guia e upload do JSON fictício; depois conecta', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openSettings();
    expect(await attr(`${SECTION} [data-google-state]`, 'data-google-state')).toBe('no-client');
    expect(await text(SECTION)).toContain(
      'Conecte o e-mail, a agenda e o chat da Unipampa. Primeiro crie seu próprio projeto no Google Cloud seguindo o passo a passo do guia de configuração (uns 10 minutos).',
    );
    expect(await attr('[data-google-guide]', 'href')).toBe('https://github.com/doglaS2/faculdoug/blob/main/docs/guia-de-configuracao.md#conta-google');
    expect(await text('[data-google-load-client]')).toBe('Carregar arquivo do cliente (.json)');
    await snap('google-configuracoes-sem-cliente', { settleMs: 600 });
    await upload('[data-google-client-file]', clientFile());
    await wait('[data-google-state="ready"]');
    expect(await text('[data-google-connect]')).toBe('Conectar conta Google');
    expect(await text('[data-google-change-client]')).toBe('Trocar arquivo do cliente');

    await connectGoogle();
    await openSettings();
    await wait('[data-google-state="connected"]');
    expect(await text('[data-google-email]')).toBe('Conectado como aluno.teste@unipampa.edu.br');
    expect(await text('[data-google-features]')).toContain('Agenda');
    expect(await text('[data-google-last-sync]')).toMatch(/^Última sincronização há /);
    expect(await count('[data-google-missing]')).toBe(0);
  });

  it('arquivo que não é cliente de App para computador mostra o erro e não grava nada', async () => {
    await viewport(1440, 900);
    await openSettings();
    const dir = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-google-'));
    const bad = join(dir, 'web.json');
    writeFileSync(bad, JSON.stringify({ web: { client_id: 'x.apps.googleusercontent.com', client_secret: 'y' } }));
    await upload('[data-google-client-file]', bad);
    await wait('[data-google-notice="file-error"]');
    expect((await getGoogleStatus()) as unknown).toMatchObject({ connected: false });
    expect(await attr(`${SECTION} [data-google-state]`, 'data-google-state')).toBe('no-client');
  });

  it('Conectando: spinner, "Abrir a página do Google" com o authUrl, e a conexão termina por esse link', async () => {
    await viewport(1440, 900);
    await fetch(`${APP_URL}/api/google/client`, { method: 'PUT', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ json: MOCK_CLIENT_JSON }) });
    await openSettings();
    await stubWindowOpen();
    await click('[data-google-connect]');
    await wait('[data-google-state="connecting"]');
    expect(await text('[data-google-state="connecting"]')).toContain('Termine a conexão na aba do Google que abriu…');
    const href = (await attr('[data-google-open-auth]', 'href')) ?? '';
    expect(href.startsWith(`${MOCK_URL}/google/oauth/auth?`)).toBe(true);
    expect(await attr('[data-google-open-auth]', 'target')).toBe('_blank');
    await ab(['open', href]);
    expect(await evalJs<string>('document.body.innerText')).toContain('Conta Google conectada. Pode fechar esta aba e voltar ao FaculDoug.');
    await openSettings();
    await wait('[data-google-state="connected"]');
  });

  it('"Cancelar" durante uma reconexão volta a "Conectado como" com os eventos intactos', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    const before = await googleEventsCount();
    expect(before).toBeGreaterThan(0);
    // reconexão em andamento (o listener fica aberto até cancelar)
    await fetch(`${APP_URL}/api/google/connect`, { method: 'POST', headers: HEADERS });
    await openSettings();
    await wait('[data-google-state="connecting"]');
    await click('[data-google-cancel]');
    await wait('[data-google-state="connected"]');
    expect(await text('[data-google-email]')).toBe('Conectado como aluno.teste@unipampa.edu.br');
    expect(await googleEventsCount()).toBe(before);
  });

  it('google-denied mostra "Você cancelou a conexão."', async () => {
    await viewport(1440, 900);
    await mockScenario('google-denied');
    await fetch(`${APP_URL}/api/google/client`, { method: 'PUT', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ json: MOCK_CLIENT_JSON }) });
    await openSettings();
    await stubWindowOpen();
    await click('[data-google-connect]');
    await wait('[data-google-open-auth]');
    await ab(['open', (await attr('[data-google-open-auth]', 'href')) ?? '']);
    expect(await evalJs<string>('document.body.innerText')).toContain('Você cancelou a conexão. Pode fechar esta aba.');
    await openSettings();
    await wait('[data-google-notice="connect-error"]');
    expect(await text('[data-google-notice="connect-error"]')).toBe('Você cancelou a conexão.');
    expect(await attr(`${SECTION} [data-google-state]`, 'data-google-state')).toBe('ready');
  });

  it('google-revoked: banner no shell, notificação uma vez e "Abrir Configurações"', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await mockScenario('google-revoked');
    await googleSyncNow();
    await open('/app');
    await wait('[data-shell-banner="google-reconnect"]');
    expect(await text('[data-shell-banner="google-reconnect"]')).toContain('Sua conta Google desconectou. Conecte de novo em Configurações.');
    const res = await fetch(`${APP_URL}/api/notifications?unread=0`, { headers: { 'X-Faculdoug': '1' } });
    const list = (await res.json()) as { title: string; url: string | null }[];
    expect(list.filter((n) => n.title === 'Sua conta Google desconectou')).toHaveLength(1);
    await axe({ include: '[data-shell-banner="google-reconnect"]' });
    await click('[data-shell-banner="google-reconnect"] button');
    await wait(SECTION);
    expect(await evalJs<string>('location.pathname')).toBe('/app/configuracoes');
    // os eventos guardados continuam visíveis
    expect(await googleEventsCount()).toBeGreaterThan(0);
  });

  it('google-revoked: a seção mostra o texto de reconexão e "Reconectar"; reconectar tira o banner e mantém os eventos', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    const before = await googleEventsCount();
    expect(before).toBeGreaterThan(0);
    await mockScenario('google-revoked');
    await googleSyncNow();
    await openSettings();
    await wait('[data-google-reconnect-required]');
    expect(await text('[data-google-reconnect-required]')).toContain('Sua conta Google desconectou. Reconecte para voltar a sincronizar.');
    expect(await text('[data-google-reconnect-required] button')).toBe('Reconectar');
    // "Reconectar" no lugar de "Sincronizar agora"
    expect(await count(`${SECTION} [data-google-sync]`)).toBe(0);
    expect(await text('[data-google-email]')).toBe('Conectado como aluno.teste@unipampa.edu.br');
    await snap('google-configuracoes-reconectar', { settleMs: 800 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openSettings();
      await wait('[data-google-reconnect-required]');
      await axe({ include: SECTION });
    }

    // o botão roda o mesmo fluxo de conectar: pede um authUrl novo
    await stubWindowOpen();
    await click('[data-google-reconnect-required] button');
    await wait('[data-google-state="connecting"]');
    await fetch(`${APP_URL}/api/google/connect/cancel`, { method: 'POST', headers: HEADERS });

    await connectGoogle();
    expect((await getGoogleStatus()).problem).toBeNull();
    await open('/app');
    await wait('main');
    // o shell já leu o status Google (1 s basta com o servidor local)
    await wait(1000);
    expect(await count('[data-shell-banner="google-reconnect"]')).toBe(0);
    await openSettings();
    await wait('[data-google-sync]');
    expect(await count('[data-google-reconnect-required]')).toBe(0);
    expect(await googleEventsCount()).toBe(before);
  });

  it('Desconectar pede confirmação, revoga no mock e tira os eventos do Calendário', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openSettings();
    await wait('[data-google-state="connected"]');
    await click('[data-google-disconnect]');
    await wait('[data-google-confirm-disconnect]');
    expect(await evalJs<string>("document.querySelector('[role=alertdialog]').innerText")).toMatch(
      /Desconectar a conta Google\?\s+Os eventos, e-mails e conversas guardados neste computador serão apagados\./,
    );
    const revokes = ((await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { googleRevokes: number } }).counters.googleRevokes;
    await click('[data-google-confirm-disconnect]');
    await wait('[data-google-state="ready"]');
    const after = ((await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { googleRevokes: number } }).counters.googleRevokes;
    expect(after).toBe(revokes + 1);
    expect((await getGoogleStatus()).connected).toBe(false);
    expect(await googleEventsCount()).toBe(0);
  });

  it('G5: conexão anterior à G5 (google-no-people-scope) pede reconexão para os nomes e fotos; a aba Chat continua listando', async () => {
    await viewport(1440, 900);
    await mockScenario('google-no-people-scope');
    await connectGoogle();
    const s = await getGoogleStatus();
    expect(s.grantedFeatures).toEqual(['agenda', 'email', 'chat']);
    expect(s.missingFeatures).toEqual(['pessoas']);
    await openSettings();
    await wait('[data-google-missing]');
    expect(await text('[data-google-missing]')).toContain('Há funcionalidades novas. Reconecte para liberar: Nomes e fotos no Chat.');
    expect(await text('[data-google-missing] [data-google-reconnect]')).toBe('Reconectar');
    await axe({ include: SECTION });
    await snap('google-configuracoes-pessoas', { settleMs: 800 });
    // sem pessoas, nenhuma chamada a participantes nem à People API; a aba Chat lista as quatro conversas
    const state = (await (await fetch(`${MOCK_URL}/__state`)).json()) as { googleRequests: string[] };
    expect(state.googleRequests.some((r) => r.includes('/members') || r.startsWith('/google/people/'))).toBe(false);
    await open('/app/caixa/chat');
    await wait('[data-chat-list]');
    await wait('[data-chat-space="dm-antiga"]');
    expect(await count('[data-chat-space]')).toBe(4);
    expect(await text('[data-chat-space="dm-antiga"] [data-chat-space-name]')).toBe('Colega Dois');
    expect(await count('[data-chat-scope]')).toBe(0);
  });

  it('G5: google-people-disabled mostra o aviso da API People do passo 3 do guia', async () => {
    await viewport(1440, 900);
    await mockScenario('google-people-disabled');
    await connectGoogle();
    await openSettings();
    await wait('[data-google-notice="api-disabled"]');
    expect(await text('[data-google-notice="api-disabled"]')).toBe('A API People não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
  });

  describe('conexão colando o endereço (design §6 da change add-vps-hosting)', () => {
    const PASTE_TEXT = 'Depois de autorizar, o Google abre uma página que não carrega. Copie o endereço dessa página e cole aqui.';
    const INVALID_TEXT = 'Esse endereço não é o da página de retorno. Copie o endereço inteiro, que começa com http://127.0.0.1.';
    const EXPIRED_TEXT = 'A conexão expirou. Clique em Conectar de novo.';

    /** Abre Configurações, clica em Conectar e devolve o endereço que o Google (mock) mandaria abrir e não carrega. */
    async function startPasteConnect(): Promise<string> {
      await fetch(`${APP_URL}/api/google/client`, { method: 'PUT', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ json: MOCK_CLIENT_JSON }) });
      await openSettings();
      await stubWindowOpen();
      await click('[data-google-connect]');
      await wait('[data-google-callback-url]');
      const authUrl = (await attr('[data-google-open-auth]', 'href')) ?? '';
      const res = await fetch(authUrl, { redirect: 'manual' });
      return res.headers.get('location') ?? '';
    }

    it('com a origem pública do E2E, o modo é paste e o campo aparece só enquanto conecta', async () => {
      await viewport(1440, 900);
      expect((await getGoogleStatus()).connectMode).toBe('paste');
      await fetch(`${APP_URL}/api/google/client`, { method: 'PUT', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ json: MOCK_CLIENT_JSON }) });
      await openSettings();
      await wait('[data-google-state="ready"]');
      expect(await count('[data-google-callback-url]')).toBe(0);
    });

    it('cola o endereço, conclui a conexão pelo mock, com axe com contraste e screenshots nos dois temas', async () => {
      await viewport(1440, 900);
      const pasted = await startPasteConnect();
      expect(pasted).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?code=mock-code-\d+&state=/);
      expect(await text('[data-google-state="connecting"]')).toContain(PASTE_TEXT);
      expect(await text('label[for="google-callback-url"]')).toBe('Endereço da página');
      expect(await text('[data-google-callback-submit]')).toBe('Concluir conexão');
      await snap('google-colar-endereco', { settleMs: 800 });
      for (const t of ['light', 'dark'] as const) {
        await theme(t);
        await openSettings();
        await wait('[data-google-callback-url]');
        await axe({ include: SECTION });
      }
      await openSettings();
      await wait('[data-google-callback-url]');
      await fill('[data-google-callback-url]', pasted);
      await click('[data-google-callback-submit]');
      await wait('[data-google-state="connected"]');
      expect(await text('[data-google-email]')).toBe('Conectado como aluno.teste@unipampa.edu.br');
      expect(await count('[data-google-callback-error]')).toBe(0);
    });

    it('os dois textos de erro: endereço errado mantém a conexão; conexão expirada pede Conectar de novo', async () => {
      await viewport(1440, 900);
      const pasted = await startPasteConnect();
      const wrong = new URL(pasted);
      wrong.port = String(Number(wrong.port) === 65535 ? 65534 : Number(wrong.port) + 1);
      await fill('[data-google-callback-url]', wrong.toString());
      await click('[data-google-callback-submit]');
      await wait('[data-google-callback-error]');
      expect(await text('[data-google-callback-error]')).toBe(INVALID_TEXT);
      expect(await attr('[data-google-callback-url]', 'aria-invalid')).toBe('true');
      expect((await getGoogleStatus()).connecting).toBe(true);
      for (const t of ['light', 'dark'] as const) {
        await theme(t);
        await shot(`google-colar-endereco-erro-${t}.png`);
        await axe({ include: SECTION });
      }

      // Conexão expirada: o status da página fica congelado em "conectando" para o campo não sumir antes do envio,
      // e a conexão é cancelada no servidor.
      await evalJs(`(() => {
        const real = window.fetch.bind(window);
        window.fetch = (input, init) => (String(input).includes('/api/google/status') ? new Promise(() => undefined) : real(input, init));
        return true;
      })()`);
      await fetch(`${APP_URL}/api/google/connect/cancel`, { method: 'POST', headers: HEADERS });
      await fill('[data-google-callback-url]', pasted);
      await click('[data-google-callback-submit]');
      await wait(`[data-google-callback-error]`);
      await expect.poll(() => text('[data-google-callback-error]'), { timeout: 10000 }).toBe(EXPIRED_TEXT);
      await openSettings();
      await wait('[data-google-state="ready"]');
      expect((await getGoogleStatus()).connected).toBe(false);
    });
  });

  it('axe com contraste na seção, axe da tela e screenshots nos dois temas', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openSettings();
    await wait('[data-google-state="connected"]');
    const shots = await snap('google-configuracoes', { settleMs: 800 });
    expect(shots).toHaveLength(2);
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openSettings();
      await wait('[data-google-state="connected"]');
      await axe({ skipContrast: true });
      await axe({ include: SECTION });
    }
    await viewport(390, 844);
    await openSettings();
    await snap('google-configuracoes-390', { settleMs: 800 });
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await openSettings();
      await wait('[data-google-state="connected"]');
      await axe({ include: SECTION });
    }
  });
});
