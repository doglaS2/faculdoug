import { ParseError } from '../errors';
import type { GuriClient } from './client';

/** 4 = Histórico Escolar, 5 = Integralização. */
export type GuriReportId = 4 | 5;

const REPORT_PAGE = { 4: 'historico', 5: 'integralizacao' } as const;

/**
 * Prazo do GET que entrega o relatório. O GURI gera o relatório nessa chamada e já levou de 85 s a 95 s
 * (medido em 04/12/2026), acima dos 45 s das outras páginas.
 */
export const GURI_REPORT_TIMEOUT_MS = 180_000;

/**
 * Gera um relatório da página Relatórios do GURI e devolve o HTML dele (design.md §4.1 de
 * add-academic-record): POST em `geraRelatorio`, que responde um JSON com o `redirect`, e GET nele.
 * O `redirect` só é seguido dentro de `<base>pta/relatorios/visualizaRelatorio/`. Ele carrega a
 * matrícula, então nunca entra em erro nem em log.
 */
export async function fetchGuriReport(guri: GuriClient, n: GuriReportId): Promise<string> {
  const form = () => {
    const f = new FormData();
    f.append('hdnRelatorio', String(n));
    if (n === 5) for (const v of ['1', '2', '3']) f.append('chkIntegral[]', v);
    return f;
  };
  const res = await guri.postForm('pta/relatorios/geraRelatorio', form);
  let redirect: unknown;
  try {
    redirect = (JSON.parse(res.html) as { redirect?: unknown } | null)?.redirect;
  } catch {
    redirect = undefined;
  }
  if (typeof redirect !== 'string' || !redirect.startsWith(guri.url('pta/relatorios/visualizaRelatorio/'))) {
    throw new ParseError(REPORT_PAGE[n]);
  }
  return (await guri.pageAt(redirect, GURI_REPORT_TIMEOUT_MS)).html;
}
