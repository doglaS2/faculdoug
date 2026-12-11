// F4.4 e F4.5: dialog de entrega em 4 passos (design.md §12) contra os cenários submission* do mock.
// Toda escrita vai só ao mock; os arquivos são fictícios, gerados no diretório temporário.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ab, APP_URL, attr, axe, click, count, fill, MOCK_URL, open, REPO_ROOT, text, theme, toBrowserPath, upload, viewport, wait } from './support/ab';
import { mockScenario, apiFetch } from './support/fixture';

const CMID = 5011;
const ONLINE_TEXT_CMID = 5031;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let dir: string;
const file = (name: string) => join(dir, name);
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'faculdoug-e2e-entrega-'));
  // PDF fictício de 200 KB (só o cabeçalho é de PDF; o conteúdo é preenchimento).
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n% arquivo de teste\n'), Buffer.alloc(200 * 1024 - 28, 0x20)]);
  for (const n of ['trabalho.pdf', 'versao2.pdf', 'a.pdf', 'b.pdf']) writeFileSync(file(n), pdf);
  writeFileSync(file('trabalho.zip'), Buffer.from('PK\u0003\u0004 arquivo de teste'));
});

async function writes(): Promise<number> {
  const s = (await (await fetch(`${MOCK_URL}/__state`)).json()) as { counters: { writes: number } };
  return s.counters.writes;
}

/** Screenshot do dialog aberto nos dois temas, sem reload (o tema segue `prefers-color-scheme`). */
async function shot(name: string) {
  const out = join(REPO_ROOT, '.e2e-screenshots', `fase-${process.env.FACULDOUG_PHASE ?? '4'}`);
  mkdirSync(out, { recursive: true });
  for (const t of ['light', 'dark'] as const) {
    await theme(t);
    await sleep(400);
    await ab(['screenshot', await toBrowserPath(join(out, `${name}-${t}.png`))]);
  }
  await theme('light');
}

async function openDialog(path = '/app/cadeiras/m101', cmid = CMID) {
  await viewport(1440, 900);
  await theme('light');
  await open(path);
  await wait(`[data-submission-open="${cmid}"]`);
  await click(`[data-submission-open="${cmid}"]`);
  await wait('[data-submission-dialog]');
}

async function choose(name: string) {
  await wait('[data-submission-input]');
  await upload('[data-submission-input]', file(name));
  await wait('[data-submission-chosen]');
}

const step = () => attr('[data-submission-dialog]', 'data-submission-step');
const disabled = async (sel: string) => (await attr(sel, 'disabled')) !== null;

/** Primeiro envio pela API (com confirm=true), para o rascunho já ter arquivo. */
async function submitViaApi(name: string) {
  const fd = new FormData();
  fd.append('confirm', 'true');
  fd.append('file', new File([new Uint8Array(1000)], name, { type: 'application/pdf' }));
  const res = await apiFetch(`/api/assignments/${CMID}/submission`, { method: 'POST', headers: { Origin: APP_URL, 'X-Faculdoug': '1' }, body: fd });
  if (res.status !== 200) throw new Error(`envio via API respondeu ${res.status}`);
}

describe('entrega (F4.4)', () => {
  it('fluxo completo: escolher, revisar, enviar, status relido, e o passo 4 exige o checkbox', async () => {
    await mockScenario('submission');
    const writesAtStart = await writes();
    await openDialog();
    await wait('[data-submission-types]');
    expect(await step()).toBe('escolher');
    expect(await text('[data-submission-types]')).toBe('.pdf');
    expect(await text('[data-submission-max]')).toBe('10 MB');
    await axe({ skipContrast: true });
    await shot('entrega-1-escolher');

    await choose('trabalho.pdf');
    expect(await text('[data-submission-chosen]')).toBe('trabalho.pdf · 200 KB');
    await click('[data-submission-next]');
    await wait('[data-submission-send]');
    expect(await step()).toBe('revisar');
    expect(await text('[data-submission-review-file]')).toBe('trabalho.pdf · 200 KB');
    expect(await count('[data-submission-replace]')).toBe(0);
    expect(await writes()).toBe(writesAtStart);
    await axe({ skipContrast: true });
    await shot('entrega-2-revisar');

    await click('[data-submission-send]');
    await wait('[data-submission-result]');
    expect(await step()).toBe('enviar');
    expect(await text('[data-submission-result-files]')).toBe('trabalho.pdf');
    expect(await text('[data-submission-result-status]')).toBe('Rascunho (não enviado)');
    await wait('[data-submission-to-grading]');
    await axe({ skipContrast: true });
    await shot('entrega-3-enviar');

    const writesBefore = await writes();
    await click('[data-submission-to-grading]');
    await wait('[data-submission-grade]');
    expect(await step()).toBe('avaliacao');
    // F4.6: a declaração vem do formulário de confirmação do mock, lida só com GETs.
    await wait('[data-submission-statement-text]');
    expect(await text('[data-submission-statement-text]')).toBe(
      'Este trabalho é de minha autoria, exceto onde reconheci o uso do trabalho de outras pessoas.',
    );
    expect(await writes()).toBe(writesBefore);
    expect(await text('[data-submission-irreversible]')).toBe('Depois de enviado para avaliação, você não poderá alterar o envio.');
    expect(await disabled('[data-submission-grade]')).toBe(true);
    await axe({ skipContrast: true });
    await shot('entrega-4-avaliacao');

    await click('[data-submission-statement]');
    expect(await disabled('[data-submission-grade]')).toBe(false);
    await click('[data-submission-grade]');
    await wait('[data-submission-result]');
    expect(await text('[data-submission-result-status]')).toBe('Enviado para avaliação');
    await shot('entrega-4-avaliacao-resultado');
  });

  it('passo 4: leitura da declaração falhou, mostra o erro e o botão fica desabilitado (F4.6)', async () => {
    await mockScenario('submission');
    await openDialog();
    await choose('trabalho.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-send]');
    await click('[data-submission-send]');
    await wait('[data-submission-to-grading]');
    // Fora dos cenários submission*, a página de status perde o botão action=submit: a leitura dá 409.
    await mockScenario('default');
    const writesBefore = await writes();
    await click('[data-submission-to-grading]');
    await wait('[data-submission-grading="error"]');
    expect(await text('[data-submission-error]')).toContain('Não consegui ler a declaração no Moodle.');
    expect(await disabled('[data-submission-grade]')).toBe(true);
    expect(await count('[data-submission-statement]')).toBe(0);
    expect(await writes()).toBe(writesBefore);
  });

  it('tipo recusado com a mensagem exata, sem nenhuma escrita', async () => {
    await mockScenario('submission');
    const writesBefore = await writes();
    await openDialog();
    await choose('trabalho.zip');
    expect(await text('[data-submission-error]')).toBe('Tipo de arquivo não aceito nesta tarefa.');
    expect(await disabled('[data-submission-next]')).toBe(true);
    expect(await writes()).toBe(writesBefore);
    await shot('entrega-1-tipo-recusado');
  });

  it('aviso de substituição com maxfiles=1 e arquivo existente', async () => {
    await mockScenario('submission');
    await submitViaApi('versao1.pdf');
    await openDialog();
    await choose('versao2.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-replace]');
    expect(await text('[data-submission-replace]')).toBe('O arquivo atual no Moodle será substituído.');
    await shot('entrega-2-revisar-substituicao');
    await click('[data-submission-send]');
    await wait('[data-submission-result]');
    expect(await text('[data-submission-result-files]')).toBe('versao2.pdf');
  });

  it('not_persisted: mostra o erro e não declara sucesso', async () => {
    await mockScenario('submission-not-persisted');
    await openDialog();
    await choose('trabalho.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-send]');
    await click('[data-submission-send]');
    await wait('[data-submission-error]');
    expect(await text('[data-submission-error]')).toContain('not_persisted');
    expect(await count('[data-submission-result]')).toBe(0);
    await shot('entrega-3-erro');
  });

  it('tarefa só com texto online: só "Abrir no Moodle"', async () => {
    await mockScenario('submission');
    await openDialog('/app/cadeiras/m103', ONLINE_TEXT_CMID);
    await wait('[data-submission-unsupported]');
    expect(await count('[data-submission-moodle-link]')).toBe(1);
    expect(await count('[data-submission-input]')).toBe(0);
  });

  it('"Entregar" no card "Vence primeiro": o resultado fica no dialog até fechar, depois o card troca de prazo', async () => {
    await mockScenario('submission-no-drafts');
    await openDialog('/app');
    await choose('trabalho.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-statement]');
    await click('[data-submission-statement]');
    await click('[data-submission-send]');
    await wait('[data-submission-result]');
    await sleep(1500);
    expect(await count('[data-submission-result]')).toBe(1);
    expect(await text('[data-submission-result-status]')).toBe('Enviado para avaliação');
    await click('[data-submission-close]');
    await wait(1000);
    expect(await count(`[data-next-deadline] [data-submission-open="${CMID}"]`)).toBe(0);
  });
});

describe('variantes do spike (F4.5)', () => {
  it('no-drafts: declaração no Revisar, "Enviar" desabilitado até marcar, e o envio já conta como entregue', async () => {
    await mockScenario('submission-no-drafts');
    await openDialog();
    await choose('trabalho.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-statement]');
    expect(await text('[data-submission-statement-text]')).toBe(
      'Este trabalho é de minha autoria, exceto onde reconheci o uso do trabalho de outras pessoas.',
    );
    expect(await text('[data-submission-counts]')).toBe('Este envio já conta como entregue.');
    expect(await disabled('[data-submission-send]')).toBe(true);
    await axe({ skipContrast: true });
    await shot('entrega-2-revisar-declaracao');
    await click('[data-submission-statement]');
    expect(await disabled('[data-submission-send]')).toBe(false);
    await click('[data-submission-send]');
    await wait('[data-submission-result]');
    expect(await text('[data-submission-result-status]')).toBe('Enviado para avaliação');
    expect(await count('[data-submission-to-grading]')).toBe(0);
    await shot('entrega-3-enviar-declaracao');
  });

  it('no-drafts com a declaração sem texto: o Revisar mostra o erro e "Enviar" fica desabilitado', async () => {
    await mockScenario('submission-no-drafts-no-text');
    const writesBefore = await writes();
    await openDialog();
    await choose('trabalho.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-error]');
    expect(await text('[data-submission-error]')).toBe(
      'O Moodle exige uma declaração, mas não consegui ler o texto dela. Envie pela página da tarefa.',
    );
    expect(await count('[data-submission-statement]')).toBe(0);
    expect(await disabled('[data-submission-send]')).toBe(true);
    expect(await writes()).toBe(writesBefore);
    await shot('entrega-2-revisar-declaracao-ilegivel');
  });

  it('multi: qualquer tipo, aviso de adição para nome novo e de substituição para o mesmo nome', async () => {
    await mockScenario('submission-multi');
    await openDialog();
    await wait('[data-submission-types]');
    expect(await text('[data-submission-types]')).toBe('Qualquer tipo de arquivo');
    await choose('b.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-replace]');
    expect(await text('[data-submission-replace]')).toBe('O arquivo será adicionado aos que já estão no Moodle.');
    await shot('entrega-2-revisar-adicao');
    await click('[data-submission-send]');
    await wait('[data-submission-result]');
    expect(await text('[data-submission-result-files]')).toBe('a.pdf, b.pdf');
    // F4.6: sem declaração no formulário de confirmação, o passo 4 não tem checkbox.
    await click('[data-submission-to-grading]');
    await wait('[data-submission-grade]');
    await wait('[data-submission-grading="ready"]');
    expect(await count('[data-submission-statement]')).toBe(0);
    expect(await disabled('[data-submission-grade]')).toBe(false);
    await click('[data-submission-close-grading]');

    await click(`[data-submission-open="${CMID}"]`);
    await wait('[data-submission-dialog]');
    await choose('a.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-replace]');
    expect(await text('[data-submission-replace]')).toBe('O arquivo "a.pdf" no Moodle será substituído.');
  });

  it('sessão expirada no envio: re-login no diálogo e o envio continua com o mesmo arquivo', async () => {
    await mockScenario('submission');
    await openDialog();
    await choose('trabalho.pdf');
    await click('[data-submission-next]');
    await wait('[data-submission-send]');
    await fetch(`${MOCK_URL}/__scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'expired-session' }),
    });
    await fetch(`${MOCK_URL}/__scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'submission' }),
    });
    await click('[data-submission-send]');
    await wait('[data-submission-reauth]');
    expect(await text('[data-submission-reauth-username]')).toBe('0000000000');
    await fill('[data-submission-reauth-password]', 'senha-teste');
    await click('[data-submission-reauth-submit]');
    await wait('[data-submission-result]');
    expect(await text('[data-submission-result-files]')).toContain('trabalho.pdf');
  });
});
