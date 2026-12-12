// add-multi-course-curricula (design §8.4): Grade e Horas dos alunos fictícios de cada curso de Alegrete e de um
// curso não reconhecido.
import { describe, expect, it } from 'vitest';
import { attr, axe, click, count, evalJs, open, snap, text, theme, viewport, wait } from './support/ab';
import { COURSE_STUDENTS, loginViaApi, waitSyncIdle } from './support/fixture';

type Aluno = keyof typeof COURSE_STUDENTS;

const nodeState = (id: string) => attr(`[data-course-id="${id}"]`, 'data-node-state');
const attrs = (sel: string, name: string) =>
  evalJs<(string | null)[]>(`[...document.querySelectorAll('${sel}')].map(e => e.getAttribute('${name}'))`);

/** Login do aluno, espera a sincronização e abre a Grade com o quadro na tela. */
async function openGradeAs(aluno: Aluno): Promise<void> {
  const login = await loginViaApi(COURSE_STUDENTS[aluno]);
  expect(login.status).toBe(200);
  await waitSyncIdle();
  await viewport(1440, 900);
  await open('/app/grade');
  await wait('[data-grade-page] [data-course-id]');
}

const CASES: {
  aluno: Aluno;
  badge: string;
  semesters: number;
  boxes: number;
  select: string;
  prereq: string | null;
  shortcuts: string[];
  filters: string[];
}[] = [
  {
    aluno: 'cc',
    badge: 'Ciência da Computação',
    semesters: 9,
    boxes: 43,
    select: 'AL0506',
    prereq: 'AL0493',
    shortcuts: ['AL0493', 'AL0495', 'AL0506'],
    filters: ['all', 'obrigatoria', 'tcc', 'undef'],
  },
  {
    aluno: 'civil',
    badge: 'Engenharia Civil',
    semesters: 10,
    boxes: 74,
    select: 'AL0381',
    prereq: 'AL0375',
    shortcuts: ['AL0375', 'AL0378', 'AL0381'],
    filters: ['all', 'obrigatoria', 'estagio', 'tcc', 'undef'],
  },
  {
    aluno: 'eletrica',
    badge: 'Engenharia Elétrica',
    semesters: 10,
    boxes: 60,
    select: 'AL0009',
    prereq: 'AL0002',
    shortcuts: ['AL0363', 'AL0010', 'AL0413'],
    filters: ['all', 'obrigatoria', 'estagio', 'tcc', 'undef'],
  },
  {
    aluno: 'mecanica',
    badge: 'Engenharia Mecânica',
    semesters: 10,
    boxes: 62,
    select: 'AL0010',
    prereq: 'AL0363',
    shortcuts: ['AL0363', 'AL0010', 'AL0002'],
    filters: ['all', 'obrigatoria', 'estagio', 'tcc', 'undef'],
  },
  {
    aluno: 'telecom',
    badge: 'Engenharia de Telecomunicações',
    semesters: 10,
    boxes: 64,
    select: 'AL0010',
    prereq: 'AL0363',
    shortcuts: ['AL0363', 'AL0010', 'AL0021'],
    filters: ['all', 'obrigatoria', 'estagio', 'tcc', 'undef'],
  },
  {
    aluno: 'desconhecido',
    badge: 'XXXX - CURSO DE BACHARELADO FICTÍCIO',
    semesters: 4,
    boxes: 5,
    select: 'AL9103',
    prereq: null,
    shortcuts: [],
    filters: ['all'],
  },
];

describe('Grade por curso', () => {
  for (const c of CASES) {
    it(`${c.aluno}: selo, colunas, caixas, seleção, atalhos e filtros`, async () => {
      await openGradeAs(c.aluno);
      expect(await text('[data-course-badge]')).toBe(c.badge);
      expect(await count('[data-semester]')).toBe(c.semesters);
      expect(await count('[data-course-id]')).toBe(c.boxes);
      expect(await attrs('[data-quick-select]', 'data-quick-select')).toEqual(c.shortcuts);
      expect(await attrs('[data-area-filter]', 'data-area-filter')).toEqual(c.filters);
      await click(`[data-course-id="${c.select}"]`);
      await wait(`[data-course-id="${c.select}"][data-node-state="Selecionada"]`);
      if (c.prereq !== null) {
        expect(await nodeState(c.prereq)).toBe('Pré-requisito');
      } else {
        expect(await count('[data-course-id][data-node-state]')).toBe(1);
      }

      if (c.aluno === 'civil') {
        // Oferta Ímpar/Par só em ES (decisão 15).
        await click('[data-clear-selection]');
        await click('[data-course-id="AL0381"]');
        await wait('[data-insp-sem]');
        expect(await count('[data-semester-offer]')).toBe(0);
        expect(await text('[data-insp-sem]')).toBe('5º Semestre');
        const impact = await text('[data-insp-impact]');
        expect(impact.endsWith('em cascata.')).toBe(true);
        expect(impact).not.toContain('semestre');

        await open('/app/horas');
        await wait('[data-acg-group="I"]');
        expect(await text('[data-acg-group="I"] [data-acg-group-hours]')).toBe('20 / 7,5 h');
        expect(await text('[data-acg-groups] p')).toContain(
          'Mínimo de 7,5 h nos grupos I, II e IV. O resto, até 75 h, vale de qualquer grupo.',
        );
      }
      if (c.aluno === 'eletrica') {
        await open('/app/horas');
        await wait('[data-graduation-row="acee"]');
        expect(await text('[data-graduation-row="acee"]')).toContain('Extensão – Unipampa Cidadã e na Comunidade (ACEE)');
        expect(await text('[data-graduation-row="acee"] [data-graduation-hours]')).toBe('0 / 80 h');
      }
      if (c.aluno === 'desconhecido') {
        expect(await count('[data-semester-offer]')).toBe(0);
        await open('/app/horas');
        await wait('[data-graduation-total]');
        expect(await count('[data-acg-groups]')).toBe(0);
        expect(await count('[data-graduation-total]')).toBe(1);
      }
    });
  }

  it('civil: screenshot e axe no tema claro', async () => {
    const login = await loginViaApi(COURSE_STUDENTS.civil);
    expect(login.status).toBe(200);
    await waitSyncIdle();
    await viewport(1440, 900);
    await theme('light');
    await open('/app/grade');
    await wait('[data-grade-page]');
    await wait('[data-course-id="AL0381"]');
    await snap('grade-civil', { settleMs: 800 });
    await axe({ skipContrast: true });
  });
});
