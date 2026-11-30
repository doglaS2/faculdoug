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
  goalHours?: number;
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
  /** Total aprovado: só dos grupos com meta, quando algum tem meta; senão, de todos. */
  totalApproved: number;
  /** Soma das metas; `null` quando nenhum grupo tem meta (o topo mostra só "{N} h aprovadas"). */
  totalGoal: number | null;
  overallPct: number | null;
}

const TONES: readonly HourTone[] = ['success', 'primary', 'accent2', 'warning', 'muted'];

export function mapHourCategories(data: Pick<HoursResponse, 'groups' | 'targets'>): HourCategorySummary[] {
  return aggregateHourGroups(data.groups).map((g, i) => {
    const goal = data.targets[g.grupo];
    return {
      id: g.grupo,
      name: g.grupo,
      shortLabel: g.grupo,
      approvedHours: g.chAprovada,
      requestedHours: g.chSolicitada,
      // meta 0 conta como sem meta
      goalHours: goal !== undefined && goal > 0 ? goal : undefined,
      tone: TONES[i % TONES.length]!,
    };
  });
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
  const withGoal = categories.filter((c) => c.goalHours !== undefined);
  if (withGoal.length === 0) {
    return { totalApproved: categories.reduce((acc, c) => acc + c.approvedHours, 0), totalGoal: null, overallPct: null };
  }
  const totalApproved = withGoal.reduce((acc, c) => acc + c.approvedHours, 0);
  const totalGoal = withGoal.reduce((acc, c) => acc + c.goalHours!, 0);
  return { totalApproved, totalGoal, overallPct: Math.min(100, Math.round((totalApproved / totalGoal) * 100)) };
}

/** Percentual aprovado/meta do card; `null` sem meta. */
export const categoryPct = (c: HourCategorySummary): number | null =>
  c.goalHours === undefined ? null : Math.min(100, Math.round((c.approvedHours / Math.max(1, c.goalHours)) * 100));

/** Status conhecido do design; desconhecido usa o tom e o ícone de "Em análise". */
export function statusKind(status: string): 'Deferido' | 'Em análise' | 'Indeferido' {
  return status === 'Deferido' || status === 'Indeferido' ? status : 'Em análise';
}
