import type { HoursResponse } from '../api-types';
import { listHourGroups, listHourRequests } from '../db/repositories/guri';
import type { Reader } from './common';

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
  };
}
