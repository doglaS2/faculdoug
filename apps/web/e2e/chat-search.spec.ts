// Busca na aba Chat: filtro, pessoas da Unipampa, DM existente e rascunho (change add-chat-search, design §8.2).
import { describe, expect, it } from 'vitest';
import { axe, click, count, evalJs, fill, MOCK_URL, open, press, shot, snap, text, theme, viewport, wait } from './support/ab';
import { connectGoogle, mockScenario } from './support/fixture';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOVO = '200000000000000000006';
const CONVERSA = '200000000000000000007';
const NO_CONVERSAS_TEXT = 'Reconecte sua conta Google em Configurações para liberar as conversas novas no Chat.';

const mockState = async () =>
  (await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { chatCreateCalls: number; chatSetupCalls: number }; googleRequests: string[] };
const spaceIds = () => evalJs<string[]>("[...document.querySelectorAll('[data-chat-space]')].map(e => e.getAttribute('data-chat-space'))");
const personIds = () => evalJs<string[]>("[...document.querySelectorAll('[data-chat-person]')].map(e => e.getAttribute('data-chat-person'))");
const peopleStatus = () => evalJs<string | null>("document.querySelector('[data-chat-people-status]')?.getAttribute('data-chat-people-status') ?? null");
const search = (q: string) => fill('[data-chat-search]', q);
const here = () => evalJs<string>('location.pathname + location.search');
const directoryCalls = async (prefix: string) => (await mockState()).googleRequests.filter((r) => r.startsWith(`/google/people/v1/people:searchDirectoryPeople?query=${prefix}&`));

async function until(what: string, check: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await sleep(200);
  }
  throw new Error(`${what} não aconteceu em ${timeoutMs / 1000} s`);
}

async function openChat(query = ''): Promise<void> {
  await open(`/app/caixa/chat${query}`);
  await wait('[data-chat-list]');
  await until('lista de conversas', async () => (await count('[data-chat-space]')) > 0);
}

/** "col" e a seção com as pessoas sem DM listadas. */
async function searchCol(): Promise<void> {
  await search('col');
  await until('pessoas da Unipampa', async () => (await count('[data-chat-person]')) > 0);
}

async function openDraftOfNovo(): Promise<void> {
  await searchCol();
  await click(`[data-chat-person="${NOVO}"]`);
  await wait(`[data-chat-draft="${NOVO}"]`);
}

describe('Caixa de entrada: busca no Chat', () => {
  it('1. filtro sem acento e sem caixa, filtro vazio e volta à lista inteira', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat();
    await search('dois');
    await until('filtro "dois"', async () => (await spaceIds()).length === 1);
    expect(await spaceIds()).toEqual(['dm-antiga']);
    await search('ficticio');
    await until('filtro "ficticio"', async () => (await spaceIds()).join() === 'dm-colega');
    await search('zzz');
    await wait('[data-chat-filter-empty]');
    expect(await text('[data-chat-filter-empty]')).toBe('Nenhuma conversa com esse nome.');
    await until('seção vazia', async () => (await peopleStatus()) === 'empty');
    expect(await text('[data-chat-people-status="empty"]')).toBe('Ninguém encontrado no diretório da Unipampa.');
    await axe();
    await search('');
    await until('lista inteira', async () => (await spaceIds()).length === 4);
    expect(await spaceIds()).toEqual(['dm-colega', 'grupo-es', 'monitoria-calc', 'dm-antiga']);
    expect(await count('[data-chat-people]')).toBe(0);
    await axe();
  });

  it('2. pessoas: dica com 2 letras, "col" lista 006 e 007 com uma só consulta ao diretório', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat();
    await search('co');
    await until('dica', async () => (await peopleStatus()) === 'hint');
    expect(await text('[data-chat-people-status="hint"]')).toBe('Digite 3 letras ou mais para procurar pessoas da Unipampa.');
    await searchCol();
    expect(await personIds()).toEqual([NOVO, CONVERSA]);
    expect(await text(`[data-chat-person="${NOVO}"] [data-chat-person-name]`)).toBe('Colega Novo Exemplo');
    expect(await text(`[data-chat-person="${NOVO}"] [data-chat-person-email]`)).toBe('colega.novo@unipampa.edu.br');
    expect(await text(`[data-chat-person="${CONVERSA}"] [data-chat-person-name]`)).toBe('Colega Com Conversa');
    expect(await text(`[data-chat-person="${CONVERSA}"] [data-chat-person-email]`)).toBe('colega.conversa@unipampa.edu.br');
    expect(await directoryCalls('col')).toHaveLength(1);
    expect(await directoryCalls('co')).toHaveLength(0);
    await axe();
    // a busca fica só no estado da tela: a captura é feita sem recarregar, nos dois temas
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await until(`tema ${t}`, async () => (await evalJs<boolean>("document.documentElement.classList.contains('dark')")) === (t === 'dark'));
      await sleep(300);
      await axe();
      await shot(`chat-busca-${t}.png`);
    }
  });

  it('3. DM que só existe no Google abre pela busca e a pessoa sai da seção', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await mockScenario('google-remote-dm');
    await openChat();
    await searchCol();
    await click(`[data-chat-person="${CONVERSA}"]`);
    await wait('[data-chat-thread="dm-remota"]');
    expect(await here()).toBe('/app/caixa/chat?space=dm-remota');
    await until('mensagem do colega', async () => (await evalJs<string>("document.querySelector('[data-chat-thread]').innerText")).includes('Oi, achei você pelo diretório.'));
    // com "col" ainda no campo: a conversa entra na lista filtrada e 007 sai da seção
    expect(await evalJs<string>("document.querySelector('[data-chat-search]').value")).toBe('col');
    await until('conversa na lista', async () => (await spaceIds()).includes('dm-remota'));
    expect(await text('[data-chat-space="dm-remota"] [data-chat-space-name]')).toBe('Colega Com Conversa');
    await until('seção sem 007', async () => (await personIds()).length > 0 && !(await personIds()).includes(CONVERSA));
    expect(await personIds()).toEqual([NOVO]);
  });

  it('4. rascunho: nada é criado antes do envio; Enter cria a conversa e envia', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat();
    await openDraftOfNovo();
    expect(await here()).toBe(`/app/caixa/chat?pessoa=${NOVO}`);
    expect(await text('[data-chat-draft-email]')).toBe('colega.novo@unipampa.edu.br');
    expect(await text('[data-chat-draft-empty]')).toBe('Vocês ainda não têm uma conversa no Chat. Ela começa quando você enviar a primeira mensagem.');
    expect(await count('[data-chat-attach]')).toBe(0);
    expect(await count('[data-chat-record]')).toBe(0);
    await axe();
    let s = await mockState();
    expect([s.counters.chatSetupCalls, s.counters.chatCreateCalls]).toEqual([0, 0]);
    await fill('[data-chat-input]', 'Oi! Você tem o material da monitoria?');
    await press('Enter');
    await wait('[data-chat-thread="dm-criada-1"]');
    expect(await here()).toBe('/app/caixa/chat?space=dm-criada-1');
    await until('balão próprio', async () => (await count('[data-chat-thread="dm-criada-1"] [data-chat-mine]')) === 1);
    expect(await evalJs<string>("document.querySelector('[data-chat-thread=\"dm-criada-1\"] [data-chat-mine]').innerText")).toContain('Oi! Você tem o material da monitoria?');
    await until('conversa na lista', async () => (await count('[data-chat-space="dm-criada-1"]')) === 1);
    expect(await text('[data-chat-space="dm-criada-1"] [data-chat-space-name]')).toBe('Colega Novo Exemplo');
    s = await mockState();
    expect([s.counters.chatSetupCalls, s.counters.chatCreateCalls]).toEqual([1, 1]);
    await until('seção sem 006', async () => (await personIds()).length > 0 && !(await personIds()).includes(NOVO));
    await snap('chat-rascunho');
  });

  it('4b. A2: enviar no rascunho de A e abrir o de B antes da resposta deixa B aberto', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openChat();
    await openDraftOfNovo();
    // segura o envio do primeiro rascunho até o teste liberar
    await evalJs(
      "(() => { const real = window.fetch; let release; window.__releaseDm = new Promise((r) => { release = r; }); window.__doRelease = () => release(); window.fetch = async (input, init) => { const url = typeof input === 'string' ? input : input.url; if (url.endsWith('/api/chat/direct-messages') && init && init.method === 'POST') await window.__releaseDm; return real(input, init); }; return true; })()",
    );
    await fill('[data-chat-input]', 'Oi! Você tem o material da monitoria?');
    await press('Enter');
    await wait('[data-chat-pending="sending"]');
    await click(`[data-chat-person="${CONVERSA}"]`);
    await wait(`[data-chat-draft="${CONVERSA}"]`);
    await evalJs('(window.__doRelease(), true)');
    await until('conversa nova na lista', async () => (await count('[data-chat-space="dm-criada-1"]')) === 1);
    await sleep(500);
    expect(await here()).toBe(`/app/caixa/chat?pessoa=${CONVERSA}`);
    expect(await count(`[data-chat-draft="${CONVERSA}"]`)).toBe(1);
    expect(await evalJs<string>("document.querySelector('section[aria-label=\"Conversa\"]').innerText")).not.toContain('Conversa não encontrada.');
    const s = await mockState();
    expect([s.counters.chatSetupCalls, s.counters.chatCreateCalls]).toEqual([1, 1]);
  });

  it('5. o Google recusa a conversa: aviso e "Descartar" volta ao texto vazio', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await mockScenario('google-chat-setup-reject');
    await openChat();
    await openDraftOfNovo();
    await fill('[data-chat-input]', 'Oi');
    await press('Enter');
    await wait('[data-chat-discard]');
    expect(await evalJs<string>("document.querySelector('[data-chat-pending]').innerText")).toContain('O Google não deixou começar uma conversa com essa pessoa.');
    await axe();
    await click('[data-chat-discard]');
    await wait('[data-chat-draft-empty]');
    expect(await count('[data-chat-pending]')).toBe(0);
  });

  it('6. sem conversas: o rascunho mostra o aviso, a DM existente abre e Configurações pede reconexão', async () => {
    await viewport(1440, 900);
    await mockScenario('google-no-conversas-scope');
    await connectGoogle();
    await mockScenario('google-remote-dm');
    await openChat();
    await openDraftOfNovo();
    await wait('[data-chat-draft-scope]');
    expect(await text('[data-chat-draft-scope]')).toContain(NO_CONVERSAS_TEXT);
    expect(await count('[data-chat-input]')).toBe(0);
    await axe();
    await click(`[data-chat-person="${CONVERSA}"]`);
    await wait('[data-chat-thread="dm-remota"]');
    await open('/app/configuracoes');
    await wait('[data-google-missing]');
    expect(await text('[data-google-missing]')).toContain('Há funcionalidades novas. Reconecte para liberar: Conversas novas no Chat.');
  });

  it('7. sem pessoas: o filtro funciona, a seção pede reconexão e o diretório não é consultado', async () => {
    await viewport(1440, 900);
    await mockScenario('google-no-people-scope');
    await connectGoogle();
    await openChat();
    await search('col');
    await until('aviso de reconexão', async () => (await peopleStatus()) === 'scope');
    expect(await spaceIds()).toEqual(['dm-colega', 'dm-antiga']);
    expect(await text('[data-chat-people-status="scope"]')).toContain('Reconecte sua conta Google em Configurações para procurar pessoas da Unipampa.');
    await sleep(600);
    expect((await mockState()).googleRequests.some((r) => r.includes('searchDirectoryPeople'))).toBe(false);
    await axe();
  });

  it('8. falhas: abrir a conversa mostra o toast sem mudar a URL; a busca mostra o erro da seção', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await mockScenario('google-chat-find-down');
    await openChat();
    await searchCol();
    await click(`[data-chat-person="${NOVO}"]`);
    await wait('[data-sonner-toast]');
    expect(await evalJs<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(e => e.textContent).join(' | ')")).toContain(
      'Não consegui abrir a conversa. Tente de novo em instantes.',
    );
    expect(await here()).toBe('/app/caixa/chat');
    await mockScenario('google-people-disabled');
    await search('colega');
    await until('erro da seção', async () => (await peopleStatus()) === 'error');
    expect(await text('[data-chat-people-status="error"]')).toBe('Não consegui procurar agora. Tente de novo em instantes.');
  });

  it('9. celular: o rascunho abre por cima com "Voltar", e a busca continua no campo', async () => {
    await viewport(390, 844);
    await connectGoogle();
    await openChat();
    await openDraftOfNovo();
    expect(await evalJs<string>("getComputedStyle(document.querySelector('[data-chat-draft]').parentElement).position")).toBe('fixed');
    await axe();
    await click('[data-chat-back]');
    await until('rascunho fecha', async () => (await count('[data-chat-draft]')) === 0);
    expect(await here()).toBe('/app/caixa/chat');
    expect(await evalJs<string>("document.querySelector('[data-chat-search]').value")).toBe('col');
    expect(await personIds()).toContain(NOVO);
    await axe();
  });
});
