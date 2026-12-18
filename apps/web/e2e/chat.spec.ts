// G4.4: aba Chat da Caixa de entrada (design §12.1 e §12.5 da change add-google-workspace-integration).
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { ab, attr, axe, click, count, evalJs, fill, MOCK_URL, open, press, REPO_ROOT, snap, text, theme, upload, viewport, wait } from './support/ab';
import { connectGoogle, googleSyncNow, mockScenario } from './support/fixture';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spaceIds = () => evalJs<string[]>("[...document.querySelectorAll('[data-chat-space]')].map(e => e.getAttribute('data-chat-space'))");
const mockState = async () =>
  (await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { chatCreateCalls: number; chatUploadChunks: number }; googleRequests: string[]; readStateUpdates: { space: string; lastReadTime: string }[] };
const NOTA = join(REPO_ROOT, 'apps/web/e2e/fixtures/nota.txt');

async function until(what: string, check: () => Promise<boolean>, timeoutMs = 8000): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return Date.now() - start;
    await sleep(200);
  }
  throw new Error(`${what} não aconteceu em ${timeoutMs / 1000} s`);
}

async function openChat(query = ''): Promise<void> {
  await open(`/app/caixa/chat${query}`);
  await wait('[data-chat-list]');
  await until('lista de conversas', async () => (await count('[data-chat-space]')) > 0);
}

const threadText = () => evalJs<string>("document.querySelector('[data-chat-thread]')?.innerText ?? ''");

describe('Caixa de entrada: aba Chat', () => {
  it('4 conversas por última atividade, com a DM antiga por último; a DM aparece como "Colega Fictício"; abas E-mail e Chat', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    await openChat();
    expect(await spaceIds()).toEqual(['dm-colega', 'grupo-es', 'monitoria-calc', 'dm-antiga']);
    expect(await text('[data-chat-space="dm-colega"] [data-chat-space-name]')).toBe('Colega Fictício');
    expect(await text('[data-chat-space="grupo-es"] [data-chat-space-name]')).toBe('Trabalho de ES');
    expect(await text('[data-chat-space="monitoria-calc"] [data-chat-space-name]')).toBe('Monitoria de Cálculo');
    expect(await evalJs<string[]>("[...document.querySelectorAll('[role=tab]')].map(e => e.textContent.trim())")).toEqual(['E-mail', 'Chat']);
    expect(await evalJs<string | null>("document.querySelector('[data-inbox-tab=chat]').getAttribute('aria-selected')")).toBe('true');
    await axe();
  });

  it('G5: foto na DM do Colega Fictício, inicial "C" na DM antiga (lista e cabeçalho), grupos e espaços com o ícone; axe e screenshots', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    await openChat();
    expect(await attr('[data-chat-space="dm-colega"] img[data-chat-avatar]', 'src')).toMatch(/^data:image\/png;base64,/);
    expect(await attr('[data-chat-space="dm-colega"] img[data-chat-avatar]', 'alt')).toBe('');
    expect(await count('[data-chat-space="dm-colega"] [data-chat-avatar-initial]')).toBe(0);
    expect(await text('[data-chat-space="dm-antiga"] [data-chat-space-name]')).toBe('Colega Dois');
    expect(await attr('[data-chat-space="dm-antiga"] [data-chat-avatar-initial]', 'data-chat-avatar-initial')).toBe('C');
    expect(await text('[data-chat-space="dm-antiga"] [data-chat-avatar-initial]')).toBe('C');
    expect(await count('[data-chat-space="dm-antiga"] img[data-chat-avatar]')).toBe(0);
    expect(await evalJs<string>("document.querySelector('[data-chat-space=\"dm-antiga\"]').innerText")).toContain('Colega Dois: Mandei o relatório por e-mail.');
    for (const id of ['grupo-es', 'monitoria-calc']) {
      expect(await count(`[data-chat-space="${id}"] [data-chat-avatar], [data-chat-space="${id}"] [data-chat-avatar-initial]`)).toBe(0);
    }
    const box = await evalJs<{ w: number; h: number; radius: string }>(
      "(() => { const e = document.querySelector('[data-chat-space=\"dm-colega\"] img[data-chat-avatar]'); const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, radius: getComputedStyle(e).borderRadius }; })()",
    );
    expect(box.w).toBe(36);
    expect(box.h).toBe(36);
    expect(box.radius).not.toBe('0px');
    await axe();
    await click('[data-chat-space="dm-antiga"]');
    await wait('[data-chat-thread="dm-antiga"] [data-chat-message]');
    expect(await attr('[data-chat-thread="dm-antiga"] header [data-chat-avatar-initial]', 'data-chat-avatar-initial')).toBe('C');
    expect(await evalJs<number>("document.querySelector('[data-chat-thread=\"dm-antiga\"] header [data-chat-avatar-initial]').getBoundingClientRect().width")).toBe(36);
    expect(await threadText()).toContain('Mandei o relatório por e-mail.');
    await axe();
    await click('[data-chat-space="dm-colega"]');
    await wait('[data-chat-thread="dm-colega"] header img[data-chat-avatar]');
    expect(await attr('[data-chat-thread="dm-colega"] header img[data-chat-avatar]', 'src')).toMatch(/^data:image\/png;base64,/);
    await open('/app/caixa/chat?space=dm-antiga');
    await wait('[data-chat-thread="dm-antiga"] header [data-chat-avatar-initial]');
    await snap('google-caixa-chat-pessoas');
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await open('/app/caixa/chat?space=dm-antiga');
      await wait('[data-chat-thread="dm-antiga"] header [data-chat-avatar-initial]');
      await axe();
    }
  });

  it('mensagens próprias à direita, agrupadas por dia, e <b>oi</b> mostrado como texto; links em nova aba', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat('?space=dm-colega');
    await wait('[data-chat-thread="dm-colega"] [data-chat-message]');
    const mine = await evalJs<{ align: string; text: string }[]>(
      "[...document.querySelectorAll('[data-chat-mine]')].map(e => ({ align: getComputedStyle(e).alignItems, text: e.querySelector('[data-chat-bubble]').innerText }))",
    );
    expect(mine).toHaveLength(1);
    expect(['flex-end', 'flow-end']).toContain(mine[0]!.align);
    expect(mine[0]!.text).toContain('Pode ser às 10h.');
    expect(['flex-start', 'flow-start']).toContain(await evalJs<string>("getComputedStyle(document.querySelector('[data-chat-message]:not([data-chat-mine])')).alignItems"));
    expect(await count('[data-chat-day]')).toBeGreaterThan(0);
    await click('[data-chat-space="grupo-es"]');
    await wait('[data-chat-thread="grupo-es"] [data-chat-message]');
    expect(await threadText()).toContain('<b>oi</b>');
    expect(await evalJs<number>("document.querySelectorAll('[data-chat-thread] b').length")).toBe(0);
    expect(await evalJs<{ href: string; target: string; rel: string } | null>(
      "(() => { const a = document.querySelector('[data-chat-thread] a[href^=\"https://exemplo.org\"]'); return a && { href: a.getAttribute('href'), target: a.target, rel: a.rel }; })()",
    )).toEqual({ href: 'https://exemplo.org/diagrama', target: '_blank', rel: 'noopener noreferrer' });
    // anexos de g4 (add-chat-mail-attachments §11.4): o PDF com "Baixar" no menu, a imagem carregada e o Drive como link
    await wait('[data-attachment-kind="image"] img');
    expect(await text('[data-chat-thread]')).toContain('rascunho.pdf');
    expect(await attr('[data-attachment-kind="pdf"] [data-attachment-menu]', 'aria-label')).toBe('Mais opções para rascunho.pdf');
    await evalJs("document.querySelector('[data-attachment-kind=\"pdf\"] [data-attachment-menu]').focus()");
    await press('Enter');
    await wait('[role="menu"] [data-attachment-download]');
    expect(await attr('[role="menu"] [data-attachment-download]', 'aria-label')).toBe('Baixar rascunho.pdf');
    await press('Escape');
    expect(await attr('[data-attachment-kind="image"] img', 'src')).toMatch(/^blob:/);
    expect(await evalJs<boolean>("document.querySelector('[data-attachment-kind=\"image\"] img').naturalWidth === 1")).toBe(true);
    expect(await evalJs<{ href: string; text: string } | null>(
      "(() => { const a = [...document.querySelectorAll('[data-chat-thread] a')].find((x) => x.textContent.includes('Abrir no Drive')); return a && { href: a.getAttribute('href'), text: a.textContent.trim() }; })()",
    )).toEqual({ href: 'https://drive.google.com/file/d/mock-drive-1/view', text: 'Abrir no Drive' });
    await axe();
    await snap('google-caixa-chat');
    await axe();
  });

  it('google-new-chat aparece em até 12 s com a conversa aberta, sem recarregar', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat('?space=dm-colega');
    await wait('[data-chat-thread="dm-colega"] [data-chat-message]');
    await evalJs('(window.__semReload = true, true)');
    await mockScenario('google-new-chat');
    const took = await until('mensagem nova na conversa aberta', async () => (await threadText()).includes('Chegou a nota da prova!'), 12000);
    expect(took).toBeLessThanOrEqual(12000);
    expect(await evalJs<boolean>('window.__semReload === true')).toBe(true);
  });

  it('Enter envia ("Enviando…" e depois normal, com requestId no mock); Shift+Enter quebra linha', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat('?space=dm-colega');
    await wait('[data-chat-input]');
    await mockScenario('slow');
    await fill('[data-chat-input]', 'Chego em 5 min');
    await press('Enter');
    await wait('[data-chat-pending="sending"]');
    expect(await text('[data-chat-pending="sending"]')).toContain('Enviando…');
    expect(await evalJs<string>("document.querySelector('[data-chat-input]').value")).toBe('');
    await until('balão normal', async () => (await count('[data-chat-pending]')) === 0 && (await threadText()).includes('Chego em 5 min'), 15000);
    const s = await mockState();
    expect(s.counters.chatCreateCalls).toBe(1);
    expect(s.googleRequests.filter((r) => r.includes('/messages?requestId='))).toHaveLength(1);
    // Shift+Enter quebra a linha sem enviar
    await fill('[data-chat-input]', 'linha 1');
    await press('Shift+Enter');
    await ab(['type', '[data-chat-input]', 'linha 2']);
    expect(await evalJs<string>("document.querySelector('[data-chat-input]').value")).toBe('linha 1\nlinha 2');
    expect((await mockState()).counters.chatCreateCalls).toBe(1);
    await press('Enter');
    await until('segundo envio', async () => (await mockState()).counters.chatCreateCalls === 2, 15000);
  });

  it('o badge de não vistas some ao abrir a conversa; a notificação abre a conversa', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await sleep(1100); // timestamps em segundos: a mensagem nova fica depois da primeira busca
    await mockScenario('google-new-chat');
    await googleSyncNow();
    await openChat();
    await wait('[data-chat-space="dm-colega"] [data-chat-unseen]');
    expect(await text('[data-chat-space="dm-colega"] [data-chat-unseen]')).toContain('1');
    await open('/app/notificacoes');
    await wait('[data-notification-id]');
    const id = await evalJs<string | null>(
      "[...document.querySelectorAll('[data-notification-id]')].find(e => e.textContent.includes('Colega Fictício no Chat'))?.getAttribute('data-notification-id') ?? null",
    );
    expect(id).not.toBeNull();
    await click(`[data-notification-id="${id}"]`);
    await wait('[data-chat-thread="dm-colega"]');
    expect(await evalJs<string>('location.pathname + location.search')).toBe('/app/caixa/chat?space=dm-colega');
    await until('badge some', async () => (await count('[data-chat-space="dm-colega"] [data-chat-unseen]')) === 0);
    await sleep(500);
    expect(await count('[data-chat-space="dm-colega"] [data-chat-unseen]')).toBe(0);
  });

  it('add-chat-read-sync: mensagem já lida no Google Chat oficial não conta nem notifica', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await sleep(1100); // timestamps em segundos: a mensagem nova fica depois da primeira busca
    await mockScenario('google-new-chat');
    await mockScenario('google-chat-read-elsewhere');
    await googleSyncNow();
    await openChat();
    await wait('[data-chat-space="dm-colega"]');
    expect(await count('[data-chat-space="dm-colega"] [data-chat-unseen]')).toBe(0);
    await open('/app/notificacoes');
    await sleep(800);
    expect(await evalJs<string>('document.body.innerText')).not.toContain('Colega Fictício no Chat');
  });

  it('add-chat-read-sync: abrir a conversa marca como lida no Google uma vez só', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await sleep(1100);
    await mockScenario('google-new-chat');
    await googleSyncNow();
    const dmUpdates = async () => (await mockState()).readStateUpdates.filter((u) => u.space === 'spaces/dm-colega').length;
    await openChat();
    await click('[data-chat-space="dm-colega"]');
    await wait('[data-chat-thread="dm-colega"]');
    await until('PATCH do estado de leitura', async () => (await dmUpdates()) === 1);
    await openChat('?space=dm-colega');
    await wait('[data-chat-thread="dm-colega"]');
    await sleep(1500);
    expect(await dmUpdates()).toBe(1);
  });

  it('abaixo de 1024 px a conversa abre por cima, com "Voltar"', async () => {
    await viewport(800, 900);
    await connectGoogle();
    await openChat();
    await click('[data-chat-space="dm-colega"]');
    await wait('[data-chat-thread="dm-colega"]');
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-chat-thread]').parentElement).position")).toBe('fixed');
    await axe();
    await snap('google-caixa-chat-mobile');
    await click('[data-chat-back]');
    await sleep(300);
    expect(await count('[data-chat-thread]')).toBe(0);
  });

  it('anexo sem texto: nota.txt pelo clipe vira chip, sobe em 1 bloco e a mensagem mostra o anexo só com "Baixar"', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat('?space=dm-colega');
    await wait('[data-chat-input]');
    await upload('[data-chat-file]', NOTA);
    await wait('[data-chat-attachment-chip]');
    expect(await text('[data-chat-attachment-chip]')).toContain('nota.txt');
    expect(await attr('[data-chat-send]', 'disabled')).toBeNull();
    await click('[data-chat-send]');
    await until('mensagem com o anexo', async () => (await count('[data-chat-pending]')) === 0 && (await count('[data-chat-mine] [data-attachment]')) > 0, 15000);
    expect(await count('[data-chat-attachment-chip]')).toBe(0);
    const card = '[data-chat-mine] [data-attachment]';
    expect(await text(card)).toContain('nota.txt');
    expect(await attr(card, 'data-attachment-kind')).toBe('none');
    // txt não tem "Ver" nem "Ouvir": só "Baixar", no menu de três pontinhos
    expect(await count(`${card} [data-attachment-view]`)).toBe(0);
    expect(await attr(`${card} [data-attachment-menu]`, 'aria-label')).toBe('Mais opções para nota.txt');
    await evalJs(`document.querySelector('${card} [data-attachment-menu]').focus()`);
    await press('Enter');
    await wait('[role="menu"] [data-attachment-download]');
    expect(await attr('[role="menu"] [data-attachment-download]', 'aria-label')).toBe('Baixar nota.txt');
    await press('Escape');
    expect((await mockState()).counters.chatUploadChunks).toBe(1);
    await axe();
  });

  it('google-chat-upload-reject: o balão mostra "O Google recusou este arquivo." e "Descartar" o remove', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat('?space=dm-colega');
    await wait('[data-chat-input]');
    await mockScenario('google-chat-upload-reject');
    await upload('[data-chat-file]', NOTA);
    await wait('[data-chat-attachment-chip]');
    await click('[data-chat-send]');
    await wait('[data-chat-discard]');
    expect(await text('[data-chat-pending="failed"]')).toContain('O Google recusou este arquivo.');
    await click('[data-chat-discard]');
    await until('balão removido', async () => (await count('[data-chat-pending]')) === 0);
    expect((await mockState()).counters.chatCreateCalls).toBe(0);
  });
});
