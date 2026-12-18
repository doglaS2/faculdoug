// G1.7: seção Conta Google, banner de reconexão e desconexão (design §12.2 da change add-google-workspace-integration);
// conexão de um clique pelo cliente Web do servidor (design §12.3 e §17.2 da change add-multi-user-sessions).
import { formatTz } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, MOCK_URL, open, snap, text, theme, viewport, wait } from './support/ab';
import { apiFetch, connectGoogle, getGoogleStatus, googleSyncNow, mockScenario, putMockGoogleClient } from './support/fixture';

const SECTION = '[data-settings-section="google"]';

async function openSettings(): Promise<void> {
  await open('/app/configuracoes');
  await wait(`${SECTION} [data-google-state]`);
}

/** Espera a volta do Google: `[data-google-result]` na tela e `?google=` já fora da URL. */
async function waitGoogleResult(): Promise<string> {
  await wait('[data-google-result]');
  expect(await evalJs<string>('location.pathname + location.search')).toBe('/app/configuracoes');
  return text('[data-google-result]');
}

/** Volta do Google com sucesso: o card conectado, sem a caixa de resultado repetida, e `?google=` fora da URL. */
async function waitConnected(): Promise<void> {
  await wait('[data-google-state="connected"]');
  expect(await evalJs<string>('location.pathname + location.search')).toBe('/app/configuracoes');
  expect(await count('[data-google-result]')).toBe(0);
}

async function googleEventsCount(): Promise<number> {
  const months = await Promise.all(
    [0, 1].map(async (i) => {
      // mês atual e o seguinte em São Paulo, por aritmética de calendário (sem fuso)
      const [y, m] = formatTz(new Date(), 'yyyy-MM').split('-').map(Number) as [number, number];
      const idx = y * 12 + (m - 1) + i;
      const month = `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
      const res = await apiFetch(`/api/calendar?month=${month}`);
      return ((await res.json()) as { days: { events: unknown[] }[] }).days.reduce((n, day) => n + day.events.length, 0);
    }),
  );
  return months[0]! + months[1]!;
}

describe('Conta Google em Configurações', () => {
  it('o E2E usa o mock do Google em 127.0.0.1 (nunca o Google real)', async () => {
    await putMockGoogleClient();
    const res = await apiFetch('/api/google/connect', { method: 'POST' });
    const { authUrl } = (await res.json()) as { authUrl: string };
    expect(authUrl.startsWith(`${MOCK_URL}/google/oauth/auth?`)).toBe(true);
    expect(new URL(authUrl).hostname).toBe('127.0.0.1');
    expect(new URL(authUrl).searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4317/api/google/callback');
  });

  it('sem cliente no servidor: o texto do admin; com o cliente, um clique conecta e volta conectado', async () => {
    await viewport(1440, 900);
    await theme('light');
    await openSettings();
    expect(await attr(`${SECTION} [data-google-state]`, 'data-google-state')).toBe('no-client');
    expect(await text(`${SECTION} [data-google-state="no-client"]`)).toBe('O administrador ainda não configurou o Google neste servidor.');
    expect(await count('[data-google-connect]')).toBe(0);
    await snap('google-configuracoes-sem-cliente', { settleMs: 600 });

    await putMockGoogleClient();
    await openSettings();
    await wait('[data-google-state="ready"]');
    expect(await text('[data-google-connect]')).toBe('Conectar Google');
    await click('[data-google-connect]');
    await waitConnected();
    expect(await text('[data-google-email]')).toBe('Conectado como aluno.teste@unipampa.edu.br');
    expect(await count('[data-google-missing]')).toBe(0);
    // o resultado é lido uma vez: recarregar não o mostra de novo
    await openSettings();
    expect(await count('[data-google-result]')).toBe(0);
  });

  it('google-denied volta com "Conexão cancelada." e o botão de conectar', async () => {
    await viewport(1440, 900);
    await mockScenario('google-denied');
    await putMockGoogleClient();
    await openSettings();
    await click('[data-google-connect]');
    expect(await waitGoogleResult()).toBe('Conexão cancelada.');
    expect(await attr(`${SECTION} [data-google-state]`, 'data-google-state')).toBe('ready');
    expect((await getGoogleStatus()).connected).toBe(false);
  });

  it('google-revoked: banner no shell, notificação uma vez e "Abrir Configurações"', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await mockScenario('google-revoked');
    await googleSyncNow();
    await open('/app');
    await wait('[data-shell-banner="google-reconnect"]');
    expect(await text('[data-shell-banner="google-reconnect"]')).toContain('Sua conta Google desconectou. Conecte de novo em Configurações.');
    const res = await apiFetch('/api/notifications?unread=0');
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

    // o botão roda o mesmo fluxo de conectar: vai ao Google (mock) e volta conectado
    await click('[data-google-reconnect-required] button');
    await waitConnected();
    await googleSyncNow();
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
      /Desconectar a conta Google\?\s+Os eventos, e-mails e conversas guardados no faculdoug serão apagados\./,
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
    expect(s.grantedFeatures).toEqual(['agenda', 'email', 'chat', 'conversas', 'leitura']);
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

  it('add-chat-read-sync: a chave "Marcar como lida no Google" começa ligada, desligar persiste; sem leitura, ela some', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openSettings();
    const sw = `${SECTION} [data-google-chat-mark-read-switch]`;
    await wait(sw);
    expect(await text(`${SECTION} [data-google-chat-mark-read]`)).toContain('A outra pessoa pode ver no Google Chat que você visualizou a conversa.');
    expect(await attr(sw, 'aria-checked')).toBe('true');
    await click(sw);
    for (let i = 0; i < 40 && (await getGoogleStatus()).chatMarkRead; i++) await new Promise((r) => setTimeout(r, 100));
    expect((await getGoogleStatus()).chatMarkRead).toBe(false);
    await openSettings();
    await wait(sw);
    expect(await attr(sw, 'aria-checked')).toBe('false');
    await axe({ include: SECTION });
    await snap('google-configuracoes-leitura', { settleMs: 800 });
  });

  it('add-chat-read-sync: conexão sem leitura (google-no-leitura-scope) pede reconexão e não mostra a chave', async () => {
    await viewport(1440, 900);
    await mockScenario('google-no-leitura-scope');
    await connectGoogle();
    expect((await getGoogleStatus()).missingFeatures).toEqual(['leitura']);
    await openSettings();
    await wait('[data-google-missing]');
    expect(await text('[data-google-missing]')).toContain('Há funcionalidades novas. Reconecte para liberar: Leitura sincronizada no Chat.');
    expect(await count(`${SECTION} [data-google-chat-mark-read]`)).toBe(0);
  });
});
