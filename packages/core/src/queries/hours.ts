import type { HoursResponse, Settings } from '../api-types';
import { listHourGroups, listHourRequests } from '../db/repositories/guri';
import { getMeta, setMeta } from '../db/repositories/meta';
import type { Reader } from './common';

/** `meta.hour_targets`: JSON `{"<grupo>": horas}`; valor inválido vira `{}`. */
export async function loadHourTargets(db: Reader): Promise<Record<string, number>> {
  try {
    const parsed = JSON.parse((await getMeta(db, 'hour_targets')) ?? '{}') as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] >= 0),
    );
  } catch {
    return {};
  }
}

export async function settingsQuery(db: Reader): Promise<Settings> {
  return { hourTargets: await loadHourTargets(db) };
}

/** `PUT /api/settings`: só os campos enviados mudam. */
export async function updateSettings(db: Reader, input: { hourTargets?: Record<string, number> }): Promise<Settings> {
  if (input.hourTargets !== undefined) await setMeta(db, 'hour_targets', JSON.stringify(input.hourTargets));
  return settingsQuery(db);
}

export async function hoursQuery(db: Reader): Promise<HoursResponse> {
  return {
    groups: (await listHourGroups(db)).map((g) => ({
      grupo: g.grupo,
      periodo: g.periodo,
      chSolicitada: g.ch_solicitada,
      chAprovada: g.ch_aprovada,
    })),
    requests: (await listHourRequests(db)).map((r) => ({
      codigo: r.codigo,
      titulo: r.titulo,
      cargaSolicitada: r.carga_solicitada,
      status: r.status,
      cargaAprovada: r.carga_aprovada,
    })),
    targets: await loadHourTargets(db),
  };
}
