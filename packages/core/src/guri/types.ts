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
