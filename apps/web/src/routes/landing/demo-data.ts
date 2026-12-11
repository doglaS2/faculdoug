// Dados fictícios da prévia da landing (design.md §13.4 item 7): aluna "Ana" e cadeiras inventadas. Nada aqui
// vem do Moodle, do GURI ou do banco local; a prévia só mostra recursos que o app tem.

export const demoStudent = { firstName: 'Ana' } as const;

/** "Disciplinas da Grade" vira as cadeiras do semestre com a frequência até agora. */
export interface DemoCourse {
  name: string;
  faltas: number;
  aulasLancadas: number;
  frequencia: number;
  status: 'Em dia' | 'Atenção' | 'Em risco';
  color: string;
}

export const demoCourses: DemoCourse[] = [
  { name: 'Análise e Projeto de Software', faltas: 2, aulasLancadas: 34, frequencia: 94, status: 'Em dia', color: 'bg-lavender-500' },
  { name: 'Programação Orientada a Objetos', faltas: 4, aulasLancadas: 40, frequencia: 90, status: 'Em dia', color: 'bg-emerald-500' },
  { name: 'Projeto Integrador IV', faltas: 6, aulasLancadas: 36, frequencia: 83, status: 'Atenção', color: 'bg-amber-500' },
];

/** "Progresso da Graduação" vira "Horas complementares": horas aprovadas por grupo. */
export interface DemoHourGroup {
  grupo: string;
  aprovadas: number;
  stroke: string;
  dot: string;
}

export const demoHourGroups: DemoHourGroup[] = [
  { grupo: 'ACG', aprovadas: 120, stroke: '#10B981', dot: 'bg-emerald-500' },
  { grupo: 'ACEE', aprovadas: 60, stroke: '#0131CD', dot: 'bg-lavender-500' },
  { grupo: 'Pesquisa', aprovadas: 30, stroke: '#38BDF8', dot: 'bg-sky-400' },
];

export const demoHoursRequested = 240;

/** "Horários da Semana" vira "Próximos prazos": as tarefas do Moodle de cada dia da semana. */
export interface DemoDeadlineChip {
  short: string;
  title: string;
  time: string;
  tone: 'lavender' | 'emerald' | 'amber';
}

export const demoDeadlinesByDay: { label: string; items: DemoDeadlineChip[] }[] = [
  { label: 'SEG', items: [{ short: 'APS', title: 'Diagrama de Classes (UML)', time: '23:59', tone: 'lavender' }] },
  { label: 'TER', items: [] },
  {
    label: 'QUA',
    items: [
      { short: 'POO', title: 'Lista 3 — Herança e Exceções', time: '23:59', tone: 'emerald' },
      { short: 'RP IV', title: 'Relatório Parcial', time: '18:00', tone: 'amber' },
    ],
  },
  { label: 'QUI', items: [{ short: 'APS', title: 'Casos de Uso', time: '23:59', tone: 'lavender' }] },
  { label: 'SEX', items: [{ short: 'RP IV', title: 'Apresentação da Sprint', time: '19:00', tone: 'amber' }] },
];

/** Calendário da semana: prazos do Moodle e anotações com data, como no Calendário do app. */
export interface DemoCalendarEvent {
  id: string;
  subject: string;
  title: string;
  time: string;
  tag: 'Moodle' | 'Anotação';
  done: boolean;
}

export const demoWeekCalendar: { id: string; label: string; num: string; events: DemoCalendarEvent[] }[] = [
  {
    id: 'seg',
    label: 'SEG',
    num: '24',
    events: [
      { id: 'e1', subject: 'Análise e Projeto de Software', title: 'Entrega Diagrama de Classes (UML)', time: '23:59', tag: 'Moodle', done: false },
      { id: 'e2', subject: 'Programação Orientada a Objetos', title: 'Revisar polimorfismo e interfaces', time: 'anotação', tag: 'Anotação', done: false },
    ],
  },
  {
    id: 'ter',
    label: 'TER',
    num: '25',
    events: [{ id: 'e3', subject: 'Projeto Integrador IV', title: 'Levar o roteiro do checkpoint', time: 'anotação', tag: 'Anotação', done: false }],
  },
  {
    id: 'qua',
    label: 'QUA',
    num: '26',
    events: [
      { id: 'e4', subject: 'Programação Orientada a Objetos', title: 'Lista 3 — Herança e Exceções', time: '23:59', tag: 'Moodle', done: true },
      { id: 'e5', subject: 'Projeto Integrador IV', title: 'Envio do Relatório Parcial', time: '18:00', tag: 'Moodle', done: false },
    ],
  },
  {
    id: 'qui',
    label: 'QUI',
    num: '27',
    events: [{ id: 'e6', subject: 'Análise e Projeto de Software', title: 'Revisão de Casos de Uso', time: '23:59', tag: 'Moodle', done: false }],
  },
  {
    id: 'sex',
    label: 'SEX',
    num: '28',
    events: [{ id: 'e7', subject: 'Projeto Integrador IV', title: 'Apresentação da Sprint', time: '19:00', tag: 'Moodle', done: false }],
  },
];

export const CLONE_COMMAND = 'git clone https://github.com/doglaS2/faculdoug.git';
export const REPO_URL = 'https://github.com/doglaS2/faculdoug';
