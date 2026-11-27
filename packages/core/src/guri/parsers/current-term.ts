import type { TermValue } from '../../domain/semester';
import { load } from './util';

const PERIOD: Record<string, 1 | 2 | 3> = { '101': 1, '102': 2, '104': 3 };

/** Termo atual de `/pta/painel/meusHorarios/`: opções selecionadas de `cmbAno` e `cmbSemestre`. */
export function parseCurrentTerm(html: string): TermValue | null {
  const $ = load(html);
  const year = Number($('select#cmbAno option[selected]').first().attr('value'));
  const period = PERIOD[$('select#cmbSemestre option[selected]').first().attr('value') ?? ''];
  if (!Number.isInteger(year) || year <= 0 || period === undefined) return null;
  return { year, period };
}
