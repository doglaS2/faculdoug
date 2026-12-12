// G3.2: compositor de e-mail (design §11 e §12.4 da change add-google-workspace-integration).
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, fill, MOCK_URL, open, press, REPO_ROOT, shot, snap, text, theme, upload, viewport, wait } from './support/ab';
import { connectGoogle, mockScenario } from './support/fixture';

const M = (n: number) => `18f00000000000${n.toString(16).padStart(2, '0')}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface SentMail {
  id: string;
  threadId: string | null;
  headers: Record<string, string>;
  subject: string;
  body: string;
  attachments: { filename: string; contentType: string; size: number; sha256: string }[];
}
const FIXTURE = (name: string) => join(REPO_ROOT, 'apps/web/e2e/fixtures', name);
const mockState = async () => (await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { gmailSendCalls: number }; gmailSent: SentMail[]; googleRequests: string[] };

async function until(what: string, check: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await sleep(150);
  }
  throw new Error(`${what} não aconteceu em ${timeoutMs / 1000} s`);
}

async function openInbox(query = ''): Promise<void> {
  await open(`/app/caixa/email${query}`);
  await wait('[data-mail-toolbar]');
}

describe('Caixa de entrada: envio de e-mail', () => {
  it('"Escrever" e enviar: o mock recebe os campos do raw e aparece o toast "E-mail enviado."', async () => {
    await viewport(1440, 900);
    await theme('light');
    await connectGoogle();
    await openInbox();
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    expect(await count('[data-mail-composer-cc]')).toBe(0);
    await click('[data-mail-composer-add-cc]');
    await fill('[data-mail-composer-to]', 'ana.exemplo@unipampa.edu.br; colega@unipampa.edu.br');
    await fill('[data-mail-composer-cc]', 'monitor@exemplo.org');
    await fill('[data-mail-composer-subject]', 'Dúvida sobre a Lista 3');
    await fill('[data-mail-composer-body]', 'Oi, professora!\nPosso entregar na sexta?');
    await axe();
    await shot('google-caixa-escrever-light.png');
    await click('[data-mail-composer-send]');
    await until('toast', async () => (await evalJs<string>('document.body.innerText')).includes('E-mail enviado.'));
    expect(await count('[data-mail-composer]')).toBe(0);
    const s = await mockState();
    expect(s.counters.gmailSendCalls).toBe(1);
    expect(s.gmailSent[0]).toMatchObject({
      threadId: null,
      subject: 'Dúvida sobre a Lista 3',
      body: 'Oi, professora!\r\nPosso entregar na sexta?',
      headers: { From: 'aluno.teste@unipampa.edu.br', To: 'ana.exemplo@unipampa.edu.br, colega@unipampa.edu.br', Cc: 'monitor@exemplo.org' },
    });
  });

  it('"Responder" pré-preenche Para, "Re: " e a citação; o envio vai na mesma thread com In-Reply-To', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox(`?id=${M(8)}`);
    await wait('[data-mail-reply]');
    await click('[data-mail-reply]');
    await wait('[data-mail-composer="reply"]');
    expect(await evalJs<string>("document.querySelector('[data-mail-composer-to]').value")).toBe('bruno.exemplo@unipampa.edu.br');
    expect(await evalJs<string>("document.querySelector('[data-mail-composer-subject]').value")).toBe('Re: Dúvida sobre a prova');
    const body = await evalJs<string>("document.querySelector('[data-mail-composer-body]').value");
    expect(body).toMatch(/^\n\nEm \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}, Prof\. Bruno Exemplo escreveu:\n> Oi!\n> A prova cobre os capítulos 1 a 4\.\n> Abraço,\n> Bruno & equipe$/);
    expect(await count('[data-mail-composer-cc]')).toBe(0);
    await evalJs(
      "(() => { const t = document.querySelector('[data-mail-composer-body]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'Obrigado!' + t.value); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()",
    );
    await click('[data-mail-composer-send]');
    await until('envio', async () => (await mockState()).counters.gmailSendCalls === 1);
    const sent = (await mockState()).gmailSent[0]!;
    expect(sent.threadId).toBe(M(8));
    expect(sent.subject).toBe('Re: Dúvida sobre a prova');
    expect(sent.headers.To).toBe('bruno.exemplo@unipampa.edu.br');
    expect(sent.headers['In-Reply-To']).toBe('<duvida-8@mock.exemplo>');
    expect(sent.headers.References).toBe('<anterior-8@mock.exemplo> <duvida-8@mock.exemplo>');
    expect(sent.body.startsWith('Obrigado!\r\n\r\nEm ')).toBe(true);
    await until('toast', async () => (await evalJs<string>('document.body.innerText')).includes('E-mail enviado.'));
  });

  it('"Responder a todos": Cc com os destinatários originais, sem o próprio e-mail e sem duplicatas', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox(`?id=${M(8)}`);
    await wait('[data-mail-reply-all]');
    await click('[data-mail-reply-all]');
    await wait('[data-mail-composer="replyAll"]');
    expect(await evalJs<string>("document.querySelector('[data-mail-composer-cc]').value")).toBe('colega@unipampa.edu.br');
    await click('[data-mail-composer-send]');
    await until('envio', async () => (await mockState()).counters.gmailSendCalls === 1);
    expect((await mockState()).gmailSent[0]!.headers.Cc).toBe('colega@unipampa.edu.br');
  });

  it('"fulano@" em Para mostra "E-mail inválido: fulano@" e bloqueia Enviar', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await fill('[data-mail-composer-to]', 'fulano@');
    await fill('[data-mail-composer-subject]', 'Oi');
    await fill('[data-mail-composer-body]', 'Teste');
    expect(await text('[data-mail-composer-invalid]')).toBe('E-mail inválido: fulano@');
    expect(await evalJs<boolean>("document.querySelector('[data-mail-composer-send]').disabled")).toBe(true);
    await fill('[data-mail-composer-to]', 'fulano@exemplo.org');
    expect(await count('[data-mail-composer-invalid]')).toBe(0);
    expect(await evalJs<boolean>("document.querySelector('[data-mail-composer-send]').disabled")).toBe(false);
  });

  it('"Enviar" fica desabilitado durante o envio e um clique a mais não envia de novo', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await mockScenario('slow');
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await fill('[data-mail-composer-to]', 'ana.exemplo@unipampa.edu.br');
    await fill('[data-mail-composer-subject]', 'Clique duplo');
    await fill('[data-mail-composer-body]', 'Uma vez só.');
    // dois cliques seguidos no mesmo tique: o segundo encontra o botão desabilitado
    await evalJs("(() => { const b = document.querySelector('[data-mail-composer-send]'); b.click(); b.click(); return true; })()");
    expect(await evalJs<boolean>("document.querySelector('[data-mail-composer-send]').disabled")).toBe(true);
    await until('toast', async () => (await evalJs<string>('document.body.innerText')).includes('E-mail enviado.'), 15000);
    expect((await mockState()).counters.gmailSendCalls).toBe(1);
  });

  it('falha no envio mostra a mensagem, mantém o texto e não reenvia sozinho', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await mockScenario('google-gmail-down');
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await fill('[data-mail-composer-to]', 'ana.exemplo@unipampa.edu.br');
    await fill('[data-mail-composer-subject]', 'Vai falhar');
    await fill('[data-mail-composer-body]', 'Meu texto importante.');
    await click('[data-mail-composer-send]');
    await wait('[data-mail-composer-error]');
    expect(await text('[data-mail-composer-error]')).toBe('Não consegui enviar. Seu texto continua aqui; tente de novo.');
    expect(await evalJs<string>("document.querySelector('[data-mail-composer-body]').value")).toBe('Meu texto importante.');
    expect(await evalJs<string>("document.querySelector('[data-mail-composer-subject]').value")).toBe('Vai falhar');
    await sleep(3000);
    const state = await mockState();
    expect(state.gmailSent).toEqual([]);
    // O mock registra a requisição antes de derrubar a conexão: exatamente uma tentativa prova que não houve reenvio.
    expect(state.googleRequests.filter((r) => r.endsWith('/messages/send'))).toHaveLength(1);
    await axe();
  });

  it('"Descartar" com texto digitado pede "Descartar este e-mail?"; sem texto fecha direto', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await click('[data-mail-composer-discard]');
    await sleep(300);
    expect(await count('[data-mail-composer]')).toBe(0);
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await fill('[data-mail-composer-body]', 'rascunho');
    await click('[data-mail-composer-discard]');
    await wait('[role="alertdialog"]');
    expect(await text('[role="alertdialog"]')).toContain('Descartar este e-mail?');
    await press('Escape');
    await sleep(300);
    expect(await evalJs<string>("document.querySelector('[data-mail-composer-body]').value")).toBe('rascunho');
    await click('[data-mail-composer-discard]');
    await wait('[data-mail-composer-confirm-discard]');
    await click('[data-mail-composer-confirm-discard]');
    await sleep(300);
    expect(await count('[data-mail-composer]')).toBe(0);
    expect((await mockState()).counters.gmailSendCalls).toBe(0);
  });

  it('compositor nos dois temas e leitura com os botões de resposta', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox(`?id=${M(8)}`);
    await wait('[data-mail-reply]');
    expect(await text('[data-mail-reply]')).toBe('Responder');
    expect(await text('[data-mail-reply-all]')).toBe('Responder a todos');
    expect(await attr('[data-mail-compose]', 'type')).toBe('button');
    await snap('google-caixa-email-resposta');
    await theme('dark');
    await openInbox(`?id=${M(8)}`);
    await wait('[data-mail-reply]');
    await click('[data-mail-reply]');
    await wait('[data-mail-composer="reply"]');
    await sleep(300);
    await axe();
    await shot('google-caixa-responder-dark.png');
    await theme('light');
    await openInbox(`?id=${M(8)}`);
    await wait('[data-mail-reply]');
    await click('[data-mail-reply]');
    await wait('[data-mail-composer="reply"]');
    await sleep(300);
    await shot('google-caixa-responder-light.png');
  });

  it('anexar nota.txt e pixel.png: chips, linha de uso e o mock recebe os dois anexos', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await fill('[data-mail-composer-to]', 'ana.exemplo@unipampa.edu.br');
    await fill('[data-mail-composer-subject]', 'Arquivos da lista');
    await upload('[data-mail-composer-file]', FIXTURE('nota.txt'), FIXTURE('pixel.png'));
    await until('dois chips', async () => (await count('[data-mail-composer-attachment]')) === 2);
    expect(await text('[data-mail-composer-usage]')).toBe('106 B de 25 MB');
    expect(await attr('[data-mail-composer-send]', 'disabled')).toBeNull();
    await axe();
    await click('[data-mail-composer-send]');
    await until('toast', async () => (await evalJs<string>('document.body.innerText')).includes('E-mail enviado.'), 15000);
    const s = await mockState();
    expect(s.gmailSent).toHaveLength(1);
    expect(s.gmailSent[0]!.attachments.map((a) => a.filename)).toEqual(['nota.txt', 'pixel.png']);
  });

  it('google-gmail-send-reject: mostra "O Gmail recusou um dos anexos. Remova-o e tente de novo." e o segundo clique envia', async () => {
    await viewport(1440, 900);
    await connectGoogle();
    await openInbox();
    await click('[data-mail-compose]');
    await wait('[data-mail-composer="new"]');
    await fill('[data-mail-composer-to]', 'ana.exemplo@unipampa.edu.br');
    await fill('[data-mail-composer-subject]', 'Com anexo');
    await upload('[data-mail-composer-file]', FIXTURE('nota.txt'));
    await wait('[data-mail-composer-attachment]');
    await mockScenario('google-gmail-send-reject');
    await click('[data-mail-composer-send]');
    await wait('[data-mail-composer-error]');
    expect(await text('[data-mail-composer-error]')).toBe('O Gmail recusou um dos anexos. Remova-o e tente de novo.');
    expect((await mockState()).gmailSent).toHaveLength(0);
    await click('[data-mail-composer-send]');
    await until('envio', async () => (await mockState()).gmailSent.length === 1, 15000);
  });
});
