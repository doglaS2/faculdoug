// Mapeamento de GET /api/hours para as props do design de Horas (design.md §13.4 item 1, "Horas").
import type { HoursResponse } from '@faculdoug/core';
import { aggregateHourGroups } from './format';

export type HourTone = 'success' | 'primary' | 'accent2' | 'warning' | 'muted';

export interface HourCategorySummary {
  id: string;
  name: string;
  shortLabel: string;
  approvedHours: number;
  requestedHours: number;
  tone: HourTone;
}

export interface HourRequestItem {
  code: string;
  title: string;
  requestedHours: number;
  approvedHours: number;
  status: string;
}

export interface HoursSummary {
  /** Total aprovado de todos os grupos. */
  totalApproved: number;
}

const TONES: readonly HourTone[] = ['success', 'primary', 'accent2', 'warning', 'muted'];

export function mapHourCategories(data: Pick<HoursResponse, 'groups'>): HourCategorySummary[] {
  return aggregateHourGroups(data.groups).map((g, i) => ({
    id: g.grupo,
    name: g.grupo,
    shortLabel: g.grupo,
    approvedHours: g.chAprovada,
    requestedHours: g.chSolicitada,
    tone: TONES[i % TONES.length]!,
  }));
}

export function mapHourRequests(data: Pick<HoursResponse, 'requests'>): HourRequestItem[] {
  return data.requests.map((r) => ({
    code: r.codigo,
    title: r.titulo,
    requestedHours: r.cargaSolicitada,
    approvedHours: r.cargaAprovada ?? 0,
    status: r.status,
  }));
}

export function summarizeHours(categories: HourCategorySummary[]): HoursSummary {
  return { totalApproved: categories.reduce((acc, c) => acc + c.approvedHours, 0) };
}

/** Status conhecido do design; desconhecido usa o tom e o ícone de "Em análise". */
export function statusKind(status: string): 'Deferido' | 'Em análise' | 'Indeferido' {
  return status === 'Deferido' || status === 'Indeferido' ? status : 'Em análise';
}
