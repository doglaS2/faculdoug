// Páginas do GURI do mock, montadas a partir das fixtures fictícias de fixtures/guri/ com a marcação
// do Apêndice A de design.md. O servidor envia tudo em bytes ISO-8859-1.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { MockState } from './scenarios';

const dir = fileURLToPath(new URL('../fixtures/guri/', import.meta.url));
const read = (name: string) => readFileSync(dir + name, 'utf8');
const json = <T>(name: string): T => JSON.parse(read(name)) as T;
const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''));

export type DiaryStatus = 'presente' | 'justificada' | 'falta';

export interface GuriClassFixture {
  planoId: number;
  componente: string;
  semestre: string;
  chTotal: number;
  ano: number;
  diary: { presente: number; justificada: number; falta: number };
}

export interface HoursRequestFixture {
  codigo: string;
  titulo: string;
  cargaSolicitada: string;
  status: string;
  cargaAprovada: string;
}

/** Cada grupo carrega as próprias solicitações, como a `tr.content-row` do GURI real. */
export interface HoursFixture {
  groups: { grupo: string; chSolicitada: string; chAprovada: string; periodo: string; requests: HoursRequestFixture[] }[];
}

/** Turmas do cenário `default` (design.md §9). */
export const guriClasses = (): GuriClassFixture[] => json<GuriClassFixture[]>('classes.json');
export const guriHours = (): HoursFixture => json<HoursFixture>('hours.json');

/** Turma que ganha 1 falta no cenário `new-absence` e turma que ganha 2 no `attendance-risk`. */
export const NEW_ABSENCE_PLANO = 100101;
export const ATTENDANCE_RISK_PLANO = 100103;
/** Termo atual selecionado em `meusHorarios`. */
export const CURRENT_TERM = { year: 2026, semestre: '102' } as const;

const ALT: Record<DiaryStatus, { img: string; alt: string }> = {
  presente: { img: 'ok_16.png', alt: 'Presença' },
  justificada: { img: 'ok_16_disabled.png', alt: 'Falta Justificada' },
  falta: { img: 'delete_16.png', alt: 'Falta' },
};

/** Entidades combinantes, como o GURI real (Apêndice A): o parser normaliza com NFC. */
const FIRST_CONTENT = '[Ambos] Apresentac&#807;a&#771;o do plano de ensino.';

function dateOf(i: number): string {
  const d = new Date(Date.UTC(2026, 7, 17 + i));
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

export interface DiaryOptions {
  base: string;
  componente: string;
  chTotal: number;
  /** Cabeçalho "Aulas lançadas". */
  aulas: number;
  /** Cabeçalho "Presenças + Aulas recuperadas/Faltas Justificadas". */
  pmj: number;
  /** Uma linha de registro por item; `alt` livre gera uma imagem com outro texto. */
  records: (DiaryStatus | { alt: string })[];
  /** Sem a tabela de registros (estrutura não encontrada). */
  omitRecords?: boolean;
}

export function renderDiary(o: DiaryOptions): string {
  const rows = o.records
    .map((r, i) => {
      const { img, alt } = typeof r === 'string' ? ALT[r] : { img: 'x.png', alt: r.alt };
      const conteudo = i === 0 ? FIRST_CONTENT : `Aula ${i + 1}: conteúdo fictício.`;
      return `  <tr class="${i % 2 === 0 ? 'linha_par' : 'linha_impar'}"><td>${dateOf(i)}</td><td>Presencial</td><td>Aula Teórica</td><td>${conteudo}</td>
    <td style='text-align:center' ><span><img src='${o.base}imgs/${img}' border="0" alt="${alt}" title="${alt}" /></span></td><td></td></tr>`;
    })
    .join('\n');
  const html = fill(read('diario-visualizar.html'), {
    base: o.base,
    componente: o.componente,
    chTeorica: Math.round(o.chTotal / 8),
    chTotal: o.chTotal,
    aulas: o.aulas,
    pmj: o.pmj,
    rows: o.omitRecords ? '' : rows,
  });
  return o.omitRecords ? html.replace(/<tr><th>Data da aula[\s\S]*?<\/table>/, '</table>') : html;
}

export function renderDiaryList(base: string, classes: Pick<GuriClassFixture, 'planoId' | 'componente' | 'semestre' | 'chTotal' | 'ano'>[]): string {
  const rows = classes
    .map(
      (c, i) => `<tr id="linha_${i + 1}" onmouseover="overHighLight('${i + 1}')" onmouseout="outHighLight('#linha_${i + 1}')">
  <td>${c.planoId}</td>
  <td>${c.componente}</td>
  <td>${c.semestre}</td>
  <td class="text-center">${c.chTotal}</td>
  <td class="text-center">${c.ano}</td>
  <td width="30"><center><a class="btn btn-block btn-primary btn-sm" href ="${base}pta/diario/visualizar/${c.planoId}" title="Visualizar" id="bt_down"><i class="fa fa-search"></i> Visualizar</a></center></td>
</tr>`,
    )
    .join('\n');
  return fill(read('diario.html'), { rows });
}

/** Uma entrada de `fixtures/guri/schedule.json` (design §9.1 de add-class-schedule). */
export interface GuriScheduleFixture {
  dia: string;
  horario: string;
  turma: string;
  code: string;
  name: string;
  sala: string;
  label: 'teorica' | 'pratica' | 'extensao';
  labelText: string;
}

export const guriSchedule = (): GuriScheduleFixture[] => json<GuriScheduleFixture[]>('schedule.json');

const SCHEDULE_DAYS = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'] as const;
const SCHEDULE_DAY_MS = 86_400_000;
const brDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Grade de Meus Horários no layout `mh_*` do GURI real (design §3.2 e §9.1 de add-class-schedule):
 * as 6 colunas sempre presentes e o período De/Até em `nowMs` − 60 e + 60 dias.
 */
export function renderSchedule(nowMs: number): string {
  const de = brDate.format(nowMs - 60 * SCHEDULE_DAY_MS);
  const ate = brDate.format(nowMs + 60 * SCHEDULE_DAY_MS);
  const entries = guriSchedule();
  const columns = SCHEDULE_DAYS.map((dia) => {
    const items = entries
      .filter((e) => e.dia === dia)
      .map(
        (e) => `      <div class="mh_cada_materia_horario">
        <div class="mh_header_horario">
          <div class="mh_horario"><span>${e.horario}</span></div>
          <div class="mh_calendario"><div class="mh_periodos"><p>De: ${de}</p><p>Até: ${ate}</p></div></div>
        </div>
        <div class="mh_conteudo_materia">
          <h4 class="mh_titulo_materia">${e.name}</h4>
          <p class="mh_codigo_materia">${e.turma} - ${e.code} | CURSO DE ENGENHARIA DE SOFTWARE | CH: 60.00 h | Hora/Aula: 4 | Créditos: 4</p>
          <p class="mh_codigo_materia">${e.sala}</p>
        </div>
        <p class="mh_label mh_label_${e.label}">${e.labelText}</p>
      </div>`,
      )
      .join('\n');
    return `    <div class="mh_coluna_dia">
      <header class="mh_cabecalho_dia">${dia}</header>
${items}
    </div>`;
  }).join('\n');
  return `<div class="mh_tabela_horarios">\n${columns}\n</div>`;
}

export function renderCurrentTerm(year: number, semestre: string, grade = ''): string {
  const anos = [year, year - 1]
    .map((y) => `<option value="${y}" ${y === year ? "selected='selected'" : ''}>${y}</option>`)
    .join('');
  const semestres = [
    ['101', '1. Semestre'],
    ['102', '2. Semestre'],
    ['104', 'Período Letivo Especial - Inverno'],
  ]
    .map(([v, label]) => `<option value="${v}" ${v === semestre ? "selected='selected'" : ''}>${label}</option>`)
    .join('');
  return fill(read('meus-horarios.html'), { anos, semestres, grade });
}

/**
 * Layout real de `/pta/aproveitamento`: cada grupo é uma linha seguida da `tr.content-row` oculta com
 * a tabela das solicitações dele (design.md §9 de add-academic-record).
 */
export function renderHours(h: HoursFixture): string {
  const request = (r: HoursRequestFixture) =>
    `<tr><td>${r.codigo}</td><td>${r.titulo}</td><td>${r.cargaSolicitada}</td><td>${r.status}</td><td>${r.cargaAprovada}</td><td>Visualizar</td><td>Editar</td><td>Excluir</td></tr>`;
  const groups = h.groups
    .map(
      (g) => `<tr><td>${g.grupo}</td><td>${g.chSolicitada}</td><td>${g.chAprovada}</td><td>${g.periodo}</td><td><button type="button" class="btn btn-primary btn-sm">Solicitações</button></td></tr>
<tr class="content-row" style="display:none;"><td colspan="5"><table class="table">
<tr><th>Código</th><th>Título da Atividade</th><th>Carga Solicitada</th><th>Status</th><th>Carga Aprovada</th><th>Visualizar</th><th>Editar</th><th>Excluir</th></tr>
${g.requests.map(request).join('\n')}
</table></td></tr>`,
    )
    .join('\n');
  return fill(read('aproveitamento.html'), { groups });
}

/** Registros de uma turma: presenças, depois justificadas, depois faltas, mais as faltas do cenário. */
export function classRecords(c: GuriClassFixture, extraFaltas = 0): DiaryStatus[] {
  return [
    ...Array<DiaryStatus>(c.diary.presente).fill('presente'),
    ...Array<DiaryStatus>(c.diary.justificada).fill('justificada'),
    ...Array<DiaryStatus>(c.diary.falta + extraFaltas).fill('falta'),
  ];
}

export function diaryListHtml(base: string): string {
  return renderDiaryList(base, guriClasses());
}

export function diaryHtml(state: MockState, base: string, planoId: number): string | null {
  const c = guriClasses().find((x) => x.planoId === planoId);
  if (!c) return null;
  const records = classRecords(c, state.guri.extraFaltas.get(planoId) ?? 0);
  return renderDiary({
    base,
    componente: c.componente,
    chTotal: c.chTotal,
    aulas: records.length,
    pmj: c.diary.presente + c.diary.justificada,
    records,
  });
}

export function currentTermHtml(nowMs = Date.now()): string {
  return renderCurrentTerm(CURRENT_TERM.year, CURRENT_TERM.semestre, renderSchedule(nowMs));
}

/** `unknownLabels`: cenário `guri-unknown-labels` (design §7.1 de add-multi-course-curricula), com um grupo a mais no fim. */
export function hoursHtml(unknownLabels = false): string {
  const h = guriHours();
  if (unknownLabels) h.groups.push({ grupo: 'Grupo Fictício', chSolicitada: '0h', chAprovada: '0h', periodo: '2026/1', requests: [] });
  return renderHours(h);
}

/** Relatórios de `pta/relatorios/geraRelatorio`: 4 = Histórico Escolar, 5 = Integralização. */
export const GURI_REPORTS = { 4: 'historico.html', 5: 'integralizacao.html' } as const;
export type GuriReportId = keyof typeof GURI_REPORTS;

export const isGuriReport = (n: number): n is GuriReportId => n === 4 || n === 5;

/** Insere `rows` antes do primeiro `</tbody>` depois de `marker`. */
function beforeTbodyEnd(html: string, marker: string, rows: string): string {
  const at = html.indexOf('</tbody>', html.indexOf(marker));
  return html.slice(0, at) + rows + html.slice(at);
}

/**
 * Cenário `guri-unknown-labels` (design §7.1 de add-multi-course-curricula): categoria e total que o
 * parser não reconhece, e cabeçalho sem o par `Curso:`.
 */
function withUnknownLabels(html: string): string {
  const hidden = '<td class="hidden"></td>'.repeat(6);
  let out = beforeTbodyEnd(
    html,
    'id="data_table2"',
    `<tr><td colspan="7"><b>Práticas Fictícias</b></td>${hidden}</tr>\n<tr><td>AL9201</td><td>PRÁTICA FICTÍCIA</td><td>0.00</td><td>0</td><td>Não Vencido</td><td>Não Consta</td><td>1</td></tr>\n`,
  );
  out = beforeTbodyEnd(out, 'id="data_table_estrutura"', '<tr><td>Total Fictício</td><td>10</td><td>0</td></tr>\n');
  return out.replace(/<label>Curso:<\/label><input[^>]*>/, '');
}

/**
 * Relatório fictício. `broken` tira o `#data_table2` da Integralização (cenário `guri-report-broken`);
 * `course` escolhe `integralizacao-<course>.html` (design §7.1 de add-multi-course-curricula);
 * `unknownLabels` aplica o cenário `guri-unknown-labels`. O relatório 4 é o mesmo para todos.
 */
export function reportHtml(n: GuriReportId, broken = false, course: string | null = null, unknownLabels = false): string {
  if (n === 4) return read(GURI_REPORTS[4]);
  let html = read(course === null ? GURI_REPORTS[5] : `integralizacao-${course}.html`);
  if (unknownLabels) html = withUnknownLabels(html);
  return broken ? html.replace('id="data_table2"', 'id="tabela_componentes"') : html;
}

const RU_DAYS: readonly [label: string, slug: string][] = [
  ['Segunda-Feira', 'segunda'],
  ['Terça-Feira', 'terça'],
  ['Quarta-Feira', 'quarta'],
  ['Quinta-Feira', 'quinta'],
  ['Sexta-Feira', 'sexta'],
  ['Sábado', 'sábado'],
];

function spMondayUtc(now: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const dayUtc = Date.UTC(get('year'), get('month') - 1, get('day'));
  const wd = new Date(dayUtc).getUTCDay();
  return dayUtc - ((wd + 6) % 7) * 86_400_000;
}

function brDateUtc(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

/**
 * Página pública `/run/publico/` com cardápio fictício (design §2 e §7 de add-ru-menu):
 * "RU - Bagé" antes e "RU - Alegrete" depois, semana de segunda a sábado em America/Sao_Paulo
 * (no domingo, a semana que terminou no sábado anterior) e linhas sem `</tr>`.
 */
export function ruMenuHtml(now: number): string {
  const monday = spMondayUtc(now);
  const dates = RU_DAYS.map((_, i) => brDateUtc(monday + i * 86_400_000));
  const fromBr = dates[0]!;
  const toBr = dates[5]!;
  const header =
    '<tr><td>Data</td><td>Tipo</td><td>Prato Principal</td><td>Acompanhamento</td><td>Guarnição</td><td>Opção Vegetariana</td><td>Salada</td><td>Sobremesa</td><td>Suco</td>';

  const bageRows = RU_DAYS.map(
    ([label, slug], i) =>
      `<tr><td>${label} <br>${dates[i]}</td><td>Almoço  </td><td>Bagé prato ${slug} almoço</td><td>Bagé arroz ${slug}</td><td>Bagé farofa ${slug}</td><td>Bagé soja\n${slug}</td><td>Bagé salada ${slug}</td><td>Bagé fruta ${slug}</td><td>Bagé suco ${slug}</td>`,
  ).join('\n');

  const alegreteRows: string[] = [];
  RU_DAYS.forEach(([label, slug], i) => {
    const meals: readonly [tipo: string, mealSlug: string][] =
      i === 5
        ? [['Almoço  ', 'almoço']]
        : [
            ['Almoço  ', 'almoço'],
            ['Janta   ', 'janta'],
          ];
    for (const [tipo, mealSlug] of meals) {
      const garnish = i === 2 && mealSlug === 'almoço' ? '' : `Guarnição teste ${slug} ${mealSlug}`;
      alegreteRows.push(
        `<tr><td>${label} <br>${dates[i]}</td><td>${tipo}</td><td>Prato teste ${slug} ${mealSlug}</td><td>Arroz e feijão ${slug}</td><td>${garnish}</td><td>Omelete fictício ou\nPTS ${slug} ${mealSlug}</td><td>Salada teste ${slug}</td><td>Sobremesa teste ${slug}</td><td>Suco teste ${slug}</td>`,
      );
    }
  });

  return `<!DOCTYPE html>
<html lang="pt-br">
<head><meta charset="iso-8859-1"><title>GURI - Cardápios do RU</title></head>
<body>
<table class="center_table">
<tr><td colspan="9"><b>RU - Bagé -  De </b>${fromBr}  <b> a </b>${toBr}</td>
${header}
${bageRows}
</table>
<table class="center_table">
<tr><td colspan="9"><b>RU - Alegrete -  De </b>${fromBr}  <b> a </b>${toBr}</td>
${header}
${alegreteRows.join('\n')}
</table>
</body>
</html>`;
}
