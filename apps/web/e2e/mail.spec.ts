// G2.4: Caixa de entrada, aba E-mail (design §12.1, §12.2 e §12.4 da change add-google-workspace-integration).
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, fill, MOCK_URL, open, press, reload, shot, snap, text, theme, viewport, wait } from './support/ab';
import { connectGoogle, googleSyncNow, mockScenario, apiFetch } from './support/fixture';
import { SCROLLBAR, scrollbarOf } from './support/scrollbar';

const M = (n: number) => `18f00000000000${n.toString(16).padStart(2, '0')}`;
const NEW_MAIL = M(10);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const counters = async () => ((await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { gmailModifyCalls: number } }).counters;
const items = () => evalJs<string[]>("[...document.querySelectorAll('[data-mail-item]')].map(e => e.getAttribute('data-mail-item'))");
const subjects = () => evalJs<string[]>("[...document.querySelectorAll('[data-mail-item] [data-mail-subject]')].map(e => e.textContent)");
const chipCount = (id: string) => text(`[data-mail-filter="${id}"] [data-mail-count]`);

/** Espera a lista assentar num número de itens (o filtro e a busca refazem a consulta). */
async function waitItems(n: number, timeoutMs = 8000): Promise<string[]> {
  const start = Date.now();
  let last: string[] = [];
  while (Date.now() - start < timeoutMs) {
    last = await items();
    if (last.length === n) return last;
    await sleep(150);
  }
  throw new Error(`lista com ${last.length} itens, esperado ${n}`);
}

/** Abre o menu "Mais ações" da barra do leitor (Radix abre pelo teclado, como no menu do anexo do Chat). */
async function openMoreActions(): Promise<void> {
  await wait('[data-mail-more]');
  await evalJs("document.querySelector('[data-mail-more]').focus()");
  await press('Enter');
  await wait('[role="menu"] [data-mail-classify]');
}

async function openInbox(query = ''): Promise<void> {
  await open(`/app/caixa/email${query}`);
  await wait('[data-mail-toolbar]');
}

describe('Caixa de entrada: aba E-mail', () => {
  it('sem conta: convite para conectar com "Abrir Configurações"; o item da navegação aparece desde a G2', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/caixa');
    await wait('[data-inbox-connect]');
    expect(await evalJs<string>('location.pathname')).toBe('/app/caixa/email');
    expect(await text('[data-inbox-connect]')).toContain('Conecte sua conta Google da Unipampa em Configurações para ver seus e-mails e conversas aqui.');
    expect(await attr('[data-inbox-connect] a', 'href')).toBe('/app/configuracoes');
    expect(await text('[data-inbox-connect] a')).toBe('Abrir Configurações');
    expect(await count('[data-rail-item="/app/caixa"]')).toBe(1);
    await axe();
    await snap('google-caixa-sem-conta');
    await axe();
  });

  it('desempenho como no Início: lista, barra e sidebar sem backdrop-filter sobre o fundo animado; corpo iso-8859-1 do Gmail sem mojibake', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await waitItems(9);
    const filters = await evalJs<string[]>("['[data-mail-list]', '[data-mail-toolbar]', '.glass-sidebar'].map((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).backdropFilter : 'missing'; })");
    expect(filters).toEqual(['none', 'none', 'none']);
    expect(await attr('div[data-screen-fallback]', 'data-screen-fallback')).toBe('');
    // mensagem 5: header iso-8859-1 com o corpo já em UTF-8, como a API do Gmail entrega
    await click(`[data-mail-item="${M(5)}"]`);
    await wait('[data-mail-reader]');
    const body = await evalJs<string>("document.querySelector('[data-mail-reader]').innerText");
    expect(body).toContain('Reunião amanhã às 10h no laboratório.');
    expect(body).not.toMatch(/Ã[-ÿ]/);
    // corpo em HTML acompanha o tema do app, sem alternância: escuro adaptado no tema escuro; claro tingido no claro
    await theme('dark');
    await reload();
    await click(`[data-mail-item="${M(1)}"]`);
    await wait('[data-mail-body]');
    expect(await attr('[data-mail-body]', 'data-mail-look')).toBe('dark');
    expect(await attr('[data-mail-body]', 'srcdoc')).toContain('color-scheme:dark');
    // barras de rolagem no tema: lista pelo estilo computado; corpo pelo srcdoc (o sandbox não deixa ler o documento do iframe)
    expect(await scrollbarOf('[data-mail-list] ul')).toBe(SCROLLBAR.dark);
    expect(await attr('[data-mail-body]', 'srcdoc')).toContain('scrollbar-color:rgb(158 178 232 / 0.4) transparent');
    await sleep(400);
    await shot('google-caixa-leitor-dark.png');
    expect(await count('[data-mail-original]')).toBe(0);
    await theme('light');
    await reload();
    await click(`[data-mail-item="${M(1)}"]`);
    await wait('[data-mail-body]');
    expect(await attr('[data-mail-body]', 'data-mail-look')).toBe('light');
    expect(await scrollbarOf('[data-mail-list] ul')).toBe(SCROLLBAR.light);
    expect(await attr('[data-mail-body]', 'srcdoc')).toContain('scrollbar-color:rgb(65 81 125 / 0.45) transparent');
    expect(await count('[data-mail-original]')).toBe(0);
    await sleep(400);
    await shot('google-caixa-leitor-light.png');
    await axe();
  });

  it('9 itens com contagens; filtros por categoria; subfiltro de cadeira; "Só não lidas"; busca "matricula"', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    expect(await waitItems(9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(M));
    expect(await chipCount('todas')).toBe('9');
    expect(await chipCount('professores')).toBe('2');
    expect(await chipCount('coordenacao')).toBe('2');
    expect(await chipCount('secretaria')).toBe('1');
    expect(await chipCount('outros')).toBe('4');
    expect(await count('[data-mail-item] [data-unread]')).toBe(4);
    // selo da categoria: Professores leva a cadeira
    expect(await text(`[data-mail-item="${M(1)}"] [data-mail-badge]`)).toBe('Estruturas de Dados II');
    expect(await text(`[data-mail-item="${M(3)}"] [data-mail-badge]`)).toBe('Secretaria/Institucional');

    await click('[data-mail-filter="professores"]');
    expect(await waitItems(2)).toEqual([M(1), M(9)]);
    await wait('[data-mail-courses]');
    await click('[data-mail-course="101"]');
    expect(await waitItems(1)).toEqual([M(1)]);
    expect(await subjects()).toEqual(['[447001] Lista 3 de Estruturas de Dados II']);
    await click('[data-mail-course="101"]');
    await waitItems(2);

    await click('[data-mail-filter="coordenacao"]');
    expect(await waitItems(2)).toEqual([M(2), M(7)]);
    await click('[data-mail-unread-only]');
    expect(await waitItems(1)).toEqual([M(2)]);
    await click('[data-mail-unread-only]');
    await click('[data-mail-filter="todas"]');
    await waitItems(9);

    await fill('[data-mail-search]', 'matricula');
    expect(await waitItems(1)).toEqual([M(2)]);
    expect(await subjects()).toEqual(['Ajuste de matrícula']);
    await fill('[data-mail-search]', 'nada-com-isso');
    await wait('[data-mail-empty]');
    expect(await text('[data-mail-empty]')).toBe('Nenhum e-mail aqui.');
    await axe();
  });

  it('o leitor cabe na janela (1440x900, 1366x768 e celular 390x844); a barra de ações fica numa linha só, inteira à vista, e só o corpo rola por dentro', async () => {
    await connectGoogle();
    for (const [w, h] of [[1440, 900], [1366, 768], [390, 844]] as const) {
      await viewport(w, h);
      await openInbox(`?id=${M(1)}`);
      await wait('[data-mail-body]');
      await sleep(300);
      const m = await evalJs<{ pageScroll: number; actionsTop: number; actionsBottom: number; readerBottom: number; vh: number; iframeBottom: number; iframeHeight: number; listBottom: number }>(
        `(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const a = r('[data-mail-actions]'); const f = document.querySelector('[data-mail-body]'); 
          return { pageScroll: document.documentElement.scrollHeight - window.innerHeight, actionsTop: a.top, actionsBottom: a.bottom, readerBottom: r('[data-mail-reader]').bottom, vh: window.innerHeight, iframeBottom: f.getBoundingClientRect().bottom, iframeHeight: f.clientHeight, listBottom: r('[data-mail-list]').bottom }; })()`,
      );
      expect(m.actionsTop).toBeGreaterThanOrEqual(0);
      expect(m.actionsBottom).toBeLessThanOrEqual(m.vh);
      expect(m.readerBottom).toBeLessThanOrEqual(m.vh);
      if (w >= 1024) expect(m.pageScroll).toBeLessThanOrEqual(0);
      // o iframe é sandbox sem mesma origem (não dá para medir o conteúdo): o corpo do mock tem ~1500 px, então o quadro menor que isso rola por dentro
      expect(m.iframeBottom).toBeLessThanOrEqual(m.actionsTop);
      expect(m.iframeHeight).toBeLessThan(1000);
      // uma linha só: os três botões com a mesma altura e o mesmo centro vertical, dentro da largura da janela
      const row = await evalJs<{ tops: number[]; heights: number[]; right: number; vw: number }>(
        `(() => { const rs = ['[data-mail-reply]', '[data-mail-reply-all]', '[data-mail-more]'].map((s) => document.querySelector(s).getBoundingClientRect());
          return { tops: rs.map((r) => Math.round(r.top)), heights: rs.map((r) => Math.round(r.height)), right: Math.max(...rs.map((r) => r.right)), vw: window.innerWidth }; })()`,
      );
      expect(new Set(row.tops).size).toBe(1);
      expect(new Set(row.heights).size).toBe(1);
      expect(row.right).toBeLessThanOrEqual(row.vw);
      for (const sel of ['[data-mail-reply]', '[data-mail-reply-all]', '[data-mail-more]']) {
        expect(await evalJs<boolean>(`(() => { const b = document.querySelector('${sel}').getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; })()`)).toBe(true);
      }
    }
    // e-mail curto: o painel também cabe e as ações seguem à vista
    await viewport(1440, 900);
    await click(`[data-mail-item="${M(4)}"]`);
    await wait('[data-mail-body-text]');
    expect(await evalJs<boolean>("(() => { const b = document.querySelector('[data-mail-actions]').getBoundingClientRect(); return b.bottom <= window.innerHeight && document.documentElement.scrollHeight <= window.innerHeight; })()")).toBe(true);
  });

  it('abrir a não lida tira o ponto, conta 1 modify no mock e a leitura é segura (sandbox, CSP, sem meta refresh); "Mostrar imagens"', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await waitItems(9);
    const before = (await counters()).gmailModifyCalls;
    await click(`[data-mail-item="${M(1)}"]`);
    await wait('[data-mail-body]');
    expect(await text('[data-mail-reader-subject]')).toBe('[447001] Lista 3 de Estruturas de Dados II');
    expect(await evalJs<string>('location.search')).toBe(`?id=${M(1)}`);
    const start = Date.now();
    while ((await count(`[data-mail-item="${M(1)}"] [data-unread]`)) > 0 && Date.now() - start < 5000) await sleep(150);
    expect(await count(`[data-mail-item="${M(1)}"] [data-unread]`)).toBe(0);
    expect(await chipCount('todas')).toBe('9');
    expect((await counters()).gmailModifyCalls).toBe(before + 1);

    expect(await attr('[data-mail-body]', 'sandbox')).toBe('allow-popups allow-popups-to-escape-sandbox');
    const srcdoc = await attr('[data-mail-body]', 'srcdoc');
    expect(srcdoc).toContain("img-src data: cid:;");
    expect(srcdoc).not.toContain('https:;');
    expect(srcdoc).toContain("form-action 'none'");
    expect(srcdoc).not.toContain('http-equiv="refresh"');
    expect(srcdoc).not.toContain('<script');
    // nenhum script do e-mail rodou (nem no app, nem no iframe sem allow-scripts)
    expect(await evalJs<boolean>('window.__pwned === true')).toBe(false);
    await sleep(800);
    expect(await evalJs<string>('location.pathname')).toBe('/app/caixa/email');

    await click('[data-mail-show-images]');
    await sleep(200);
    expect(await attr('[data-mail-body]', 'srcdoc')).toContain('img-src data: cid: https:;');
    expect(await count('[data-mail-show-images]')).toBe(0);

    // reabrir a mesma (já lida) não chama o modify de novo
    await click(`[data-mail-item="${M(4)}"]`);
    await wait('[data-mail-body-text]');
    await click(`[data-mail-item="${M(1)}"]`);
    await wait('[data-mail-body]');
    await sleep(500);
    expect((await counters()).gmailModifyCalls).toBe(before + 1);
    await axe();
    await snap('google-caixa-email');
    // o snap termina no tema escuro: o axe com contraste também roda nele
    await axe();
  });

  it('marcar como lido que falha não tenta de novo sozinho (achado da auditoria G2)', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await waitItems(9);
    await mockScenario('google-gmail-down');
    await click(`[data-mail-item="${M(2)}"]`);
    await wait('[data-mail-reader]');
    await sleep(4000);
    const state = (await (await fetch(`${MOCK_URL}/__state`)).json()) as { googleRequests: string[] };
    expect(state.googleRequests.filter((r) => r.endsWith(`/messages/${M(2)}/modify`))).toHaveLength(1);
    // a lista refeita mostra a mensagem ainda não lida
    expect(await count(`[data-mail-item="${M(2)}"] [data-unread]`)).toBe(1);
  });

  it('anexo listado com "Baixar", que baixa o arquivo sem abrir; e-mail só em HTML com Cc', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox(`?id=${M(3)}`);
    await wait('[data-mail-attachments]');
    expect(await text('[data-mail-attachments]')).toContain('documentos.pdf');
    expect(await text('[data-mail-attachments]')).not.toContain('abrem aqui');
    expect(await attr('[data-mail-attachment-download="0"]', 'aria-label')).toBe('Baixar documentos.pdf');
    // clicar baixa pelo app (mock conta 1 attachments.get) e não mostra erro
    await click('[data-mail-attachment-download="0"]');
    const t0 = Date.now();
    let calls = 0;
    while (Date.now() - t0 < 8000) {
      calls = ((await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { gmailAttachmentCalls: number } }).counters.gmailAttachmentCalls;
      if (calls > 0) break;
      await sleep(200);
    }
    expect(calls).toBe(1);
    expect(await evalJs<string>('document.body.innerText')).not.toContain('Não consegui baixar o anexo');
    // a rota entrega o arquivo como download, nunca para exibir
    const dl = await apiFetch(`/api/mail/messages/${M(3)}/attachments/0`, { headers: { 'X-Faculdoug': '1' } });
    expect(dl.status).toBe(200);
    expect(dl.headers.get('content-type')).toBe('application/octet-stream');
    expect(dl.headers.get('content-disposition')).toContain('attachment; filename="documentos.pdf"');
    expect(await dl.text()).toContain('%PDF-1.4');
    expect(await text('[data-mail-body-text]')).toContain('Faltam documentos no seu cadastro.');
    await openMoreActions();
    expect(await attr('[data-mail-open-gmail]', 'href')).toBe(`https://mail.google.com/mail/?authuser=aluno.teste%40unipampa.edu.br#inbox/${M(3)}`);
    expect(await attr('[data-mail-open-gmail]', 'target')).toBe('_blank');
    await press('Escape');
    await click(`[data-mail-item="${M(8)}"]`);
    await wait('[data-mail-body]');
    expect(await text('[data-mail-reader-cc]')).toBe('colega@unipampa.edu.br, aluno.teste@unipampa.edu.br');
  });

  it('"Classificar remetente…" move o Bruno para Professores · Engenharia de Software I', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox(`?id=${M(8)}`);
    expect(await text(`[data-mail-item="${M(8)}"] [data-mail-badge]`)).toBe('Outros');
    await openMoreActions();
    await click('[data-mail-classify]');
    await wait('[data-mail-classify-dialog]');
    await click('[data-mail-classify-category]');
    await click('[data-mail-classify-dialog] [role="listbox"] [data-option="professores"]');
    await click('[data-mail-classify-course]');
    await click('[data-mail-classify-dialog] [role="listbox"] [data-option="103"]');
    await axe();
    await click('[data-mail-classify-save]');
    const start = Date.now();
    while ((await text(`[data-mail-item="${M(8)}"] [data-mail-badge]`)) !== 'Engenharia de Software I' && Date.now() - start < 8000) await sleep(200);
    expect(await text(`[data-mail-item="${M(8)}"] [data-mail-badge]`)).toBe('Engenharia de Software I');
    expect(await chipCount('professores')).toBe('3');
    const rules = (await (await apiFetch('/api/mail/rules', { headers: { 'X-Faculdoug': '1' } })).json()) as { position: number; field: string; pattern: string }[];
    expect(rules[0]).toMatchObject({ position: 1, field: 'from_email', pattern: 'bruno.exemplo@unipampa.edu.br' });
  });

  it('a sheet de Regras salva e reordena: o aviso do Moodle passa a Professores quando a regra da cadeira vem antes', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await waitItems(9);
    await click('[data-mail-rules-open]');
    await wait('[data-mail-rules] [data-mail-rule="0"]');
    expect(await text('[data-mail-rules]')).toContain('A primeira regra que combinar decide a categoria. As regras que vieram prontas são palpites; ajuste para a sua caixa.');
    expect(await count('[data-mail-rules] [data-mail-rule]')).toBe(7);
    await axe();
    // a regra 1 (remetente contém "moodle") desce para baixo da regra da cadeira
    await click('[data-mail-rule="0"] [data-mail-rule-down]');
    await click('[data-mail-rules-save]');
    await sleep(300);
    const start = Date.now();
    while ((await chipCount('professores')) !== '3' && Date.now() - start < 8000) await sleep(200);
    expect(await chipCount('professores')).toBe('3');
    // o nome vem do Moodle fictício, sem acento
    expect(await text(`[data-mail-item="${M(4)}"] [data-mail-badge]`)).toBe('Calculo Numerico');
    const rules = (await (await apiFetch('/api/mail/rules', { headers: { 'X-Faculdoug': '1' } })).json()) as { position: number; field: string; pattern: string }[];
    expect(rules.slice(0, 2).map((r) => [r.position, r.field, r.pattern])).toEqual([
      [1, 'subject_mentions_course', ''],
      [2, 'from_contains', 'moodle'],
    ]);
    // a sheet nos dois temas
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait('[data-mail-toolbar]');
      await click('[data-mail-rules-open]');
      await wait('[data-mail-rules] [data-mail-rule="0"]');
      // seletor com o visual de Configurações, não o <select> nativo
      expect(await count('[data-mail-rules] select')).toBe(0);
      await click('[data-mail-rule="0"] [data-mail-rule-category]');
      await wait('[data-mail-rule="0"] .glass-select-menu.open [data-option="secretaria"]');
      const menuBg = await evalJs<string>("getComputedStyle(document.querySelector('[data-mail-rule=\"0\"] .glass-select-menu.open')).backgroundColor");
      expect(menuBg).not.toBe('rgba(0, 0, 0, 0)');
      await sleep(400);
      await shot(`google-caixa-regras-${t}.png`);
      await click('[data-mail-rule="0"] [data-option="secretaria"]');
      expect(await text('[data-mail-rule="0"] [data-mail-rule-category]')).toBe('Secretaria/Institucional');
    }
  });

  it('notificação de google-new-mail abre a mensagem dentro do app', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await mockScenario('google-new-mail');
    await googleSyncNow();
    await open('/app/notificacoes');
    await wait('[data-notification-id]');
    const id = await evalJs<string | null>(
      "[...document.querySelectorAll('[data-notification-id]')].find(e => e.textContent.includes('E-mail de Prof. Ana Exemplo'))?.getAttribute('data-notification-id') ?? null",
    );
    expect(id).not.toBeNull();
    await click(`[data-notification-id="${id}"]`);
    await wait('[data-mail-reader-subject]');
    expect(await evalJs<string>('location.pathname + location.search')).toBe(`/app/caixa/email?id=${NEW_MAIL}`);
    expect(await text('[data-mail-reader-subject]')).toBe('[447001] Aula extra');
  });

  it('google-narrow-scope: Configurações pede reconexão para o E-mail e a aba E-mail mostra o aviso', async () => {
    await viewport(1440, 900);
    await mockScenario('google-narrow-scope');
    await connectGoogle();
    await open('/app/configuracoes');
    await wait('[data-google-missing]');
    // com a G5 implementada, o cenário (só a Agenda concedida) deixa faltando o E-mail, o Chat e os nomes e fotos
    expect(await text('[data-google-missing]')).toContain('Há funcionalidades novas. Reconecte para liberar: E-mail, Chat, Nomes e fotos no Chat, Conversas novas no Chat, Leitura sincronizada no Chat.');
    expect(await text('[data-google-missing] [data-google-reconnect]')).toBe('Reconectar');
    await openInboxScope();
    expect(await text('[data-mail-scope]')).toContain('Reconecte sua conta Google em Configurações para liberar o E-mail.');
    expect(await attr('[data-mail-scope] a', 'href')).toBe('/app/configuracoes');
    await axe();
  });

  it('google-api-disabled: Configurações mostra o aviso do passo 3 do guia', async () => {
    await viewport(1440, 900);
    await mockScenario('google-api-disabled');
    await connectGoogle();
    await open('/app/configuracoes');
    await wait('[data-google-notice="api-disabled"]');
    expect(await text('[data-google-notice="api-disabled"]')).toBe('A API Gmail não está ativada no seu projeto. Veja o passo 3 da seção Conta Google do guia de configuração.');
  });

  it('abaixo de 1024 px a leitura abre por cima, com "Voltar"', async () => {
    await viewport(800, 900);
    await connectGoogle();
    await openInbox();
    await waitItems(9);
    expect(await count('[data-mail-reader]')).toBe(0);
    await click(`[data-mail-item="${M(2)}"]`);
    await wait('[data-mail-body-text]');
    const box = await evalJs<{ position: string; top: number; width: number }>(
      "(() => { const s = document.querySelector('[data-mail-reader]').parentElement; const r = s.getBoundingClientRect(); return { position: getComputedStyle(s).position, top: Math.round(r.top), width: Math.round(r.width) }; })()",
    );
    expect(box).toEqual({ position: 'fixed', top: 0, width: 800 });
    expect(await text('[data-mail-back]')).toBe('Voltar');
    await axe();
    await snap('google-caixa-email-mobile');
    await click('[data-mail-back]');
    await sleep(300);
    expect(await count('[data-mail-reader]')).toBe(0);
    expect(await evalJs<string>('location.search')).toBe('');
  });

  it('"Ver" de documentos.pdf abre o PDF num visualizador próprio, a partir de um blob:, com "Abrir em nova aba"', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox(`?id=${M(3)}`);
    await wait('[data-mail-attachments] [data-attachment-view]');
    expect(await text('[data-mail-attachments] [data-attachment-view]')).toBe('Ver');
    await click('[data-mail-attachments] [data-attachment-view]');
    await wait('[data-attachment-preview] iframe');
    expect(await attr('[data-attachment-preview] iframe', 'src')).toMatch(/^blob:/);
    expect(await attr('[data-attachment-preview] iframe', 'title')).toBe('documentos.pdf');
    expect(await count('[data-attachment-viewer] [data-attachment-preview] iframe')).toBe(1);
    expect(await attr('[data-attachment-viewer-newtab]', 'href')).toMatch(/^blob:/);
    expect(await attr('[data-attachment-viewer-newtab]', 'target')).toBe('_blank');
    // o visualizador ocupa quase a janela toda, sem dividir a altura com o corpo do e-mail
    const viewer = await evalJs<{ h: number; vh: number }>("(() => ({ h: document.querySelector('[data-attachment-viewer]').getBoundingClientRect().height, vh: innerHeight }))()");
    expect(viewer.h).toBeGreaterThan(viewer.vh * 0.85);
    await click('[data-attachment-viewer-close]');
    await sleep(300);
    expect(await count('[data-attachment-viewer]')).toBe(0);
  });

  it('google-mail-inline-image: a imagem cid: da mensagem 2 vira data: no corpo e não aparece na lista de anexos', async () => {
    await viewport(1440, 900);
    await mockScenario('google-mail-inline-image');
    await connectGoogle();
    await openInbox(`?id=${M(2)}`);
    await wait('[data-mail-body]');
    const t0 = Date.now();
    let srcdoc = '';
    while (Date.now() - t0 < 8000) {
      srcdoc = await evalJs<string>("document.querySelector('[data-mail-body]').getAttribute('srcdoc') ?? ''");
      if (srcdoc.includes('data:image/png;base64,')) break;
      await sleep(200);
    }
    expect(srcdoc).toContain('data:image/png;base64,');
    expect(srcdoc).not.toContain('cid:logo-mock');
    expect(await count('[data-mail-attachments]')).toBe(0);
  });
});

async function openInboxScope(): Promise<void> {
  await open('/app/caixa/email');
  await wait('[data-mail-scope]');
}
