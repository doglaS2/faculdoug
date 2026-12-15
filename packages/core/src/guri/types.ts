export interface GuriPage {
  /** URL final, depois dos redirects. */
  url: string;
  /** Corpo decodificado de ISO-8859-1. */
  html: string;
}

/** Turma de `/pta/diario/`. `period` 0 = semestre não reconhecido (`term = null`). */
export interface GuriDiaryListItem {
  planoId: number;
  code: string;
  name: string;
  period: 0 | 1 | 2 | 3;
  chTotal: number;
  year: number;
  term: { year: number; period: 1 | 2 | 3 } | null;
}

export type GuriAttendanceStatus = 'presente' | 'falta' | 'justificada';

export interface GuriAttendanceRecord {
  seq: number;
  /** ISO `yyyy-mm-dd`. */
  date: string;
  modalidade: string | null;
  tipo: string | null;
  conteudo: string | null;
  status: GuriAttendanceStatus;
}

/** `/pta/diario/visualizar/<planoId>` (design.md §6.7). */
export interface GuriDiary {
  aulasLancadas: number;
  presencasMaisJustificadas: number;
  chTotal: number | null;
  records: GuriAttendanceRecord[];
  /** `null` quando a tabela de registros não foi encontrada. */
  presencas: number | null;
  justificadas: number | null;
  faltas: number;
  unknownAltCount: number;
  warnings: 'count_mismatch'[];
}

export interface GuriHourGroup {
  grupo: string;
  chSolicitada: number;
  chAprovada: number;
  periodo: string;
}

export interface GuriHourRequest {
  codigo: string;
  titulo: string;
  cargaSolicitada: number;
  status: string;
  cargaAprovada: number | null;
}

export interface GuriHours {
  groups: GuriHourGroup[];
  requests: GuriHourRequest[];
}

export type AcademicKind = 'cccg' | 'obrigatoria' | 'estagio' | 'tcc' | 'acee' | 'outro';
export type AcademicTotalKey = 'acg' | 'acee' | 'cccg' | 'obrigatorias' | 'tcc' | 'estagio' | 'acev';

/** Linha de componente da Integralização (design.md §4.2 de add-academic-record). */
export interface GuriAcademicComponent {
  code: string;
  name: string;
  kind: AcademicKind;
  ch: number;
  /** Texto da coluna Situação, como o GURI escreve ("Vencido", "Não Vencido", "Matrícula"). */
  situation: string;
  /** Período/Ano ("2. Semestre/2026"); `null` para "Não Consta". */
  termLabel: string | null;
  idealSem: number | null;
}

/** Linha do quadro "Estrutura Curricular": carga exigida e vencida. `key` nula = rótulo não reconhecido. */
export interface GuriAcademicTotal {
  key: AcademicTotalKey | null;
  label: string;
  required: number;
  completed: number;
}

export interface GuriCourseHeader {
  /** Texto do campo `Curso:` com trim. */
  name: string;
  /** Texto do campo `Versão Currículo:` com trim; null se o campo faltar ou vier vazio. */
  curriculumVersion: string | null;
  /** Texto do campo `Código EMEC do curso:` com trim; null se o campo faltar ou vier vazio. */
  emec: string | null;
}

export interface GuriUnknownLabels {
  /** Cabeçalhos de categoria de `#data_table2` que caíram em `outro`. */
  categories: string[];
  /** Rótulos de total com valor exigido que ficaram com `key: null`. */
  totals: string[];
}

export interface GuriIntegralizacao {
  header: GuriCourseHeader | null;
  components: GuriAcademicComponent[];
  totals: GuriAcademicTotal[];
  unknown: GuriUnknownLabels;
}

/** Tentativa do Histórico Escolar (design.md §4.3). `termPeriod` 0 = período especial. */
export interface GuriAcademicAttempt {
  code: string;
  name: string;
  situation: string;
  termYear: number;
  termPeriod: number;
  credits: number | null;
  ch: number;
  grade: number | null;
  /** Nomes da linha de docentes, sem a titulação (design §4 de add-class-schedule). */
  teachers: string[];
}

export type GuriClassKind = 'teorica' | 'pratica' | 'extensao';
/** Uma entrada com horário da grade de Meus Horários (design §3 de add-class-schedule). */
export interface GuriScheduleSlot {
  weekday: 1 | 2 | 3 | 4 | 5 | 6;
  start: string; // HH:MM
  end: string; // HH:MM
  code: string;
  name: string;
  room: string | null;
  kind: GuriClassKind;
  startsOn: string; // yyyy-MM-dd
  endsOn: string; // yyyy-MM-dd
}
