import { ParseError } from '../../errors';
import type { GuriAcademicAttempt } from '../types';
import { cleanText, decimalIn, load } from './util';

/** "2024/1" vira `{2024, 1}`; qualquer outro valor ("2026/P") é período especial: `{ano, 0}`. */
export function parseTermCode(s: string): { year: number; period: number } | null {
  const m = /^(\d{4})\/([12])$/.exec(s);
  if (m) return { year: Number(m[1]), period: Number(m[2]) };
  const year = /^\d{4}/.exec(s);
  return year ? { year: Number(year[0]), period: 0 } : null;
}

/** "DOCENTE FICTÍCIA DOIS (Mestre)" vira "DOCENTE FICTÍCIA DOIS". */
const stripTitle = (s: string): string => s.replace(/\s*\([^()]*\)\s*$/, '').trim();

/**
 * Relatório Histórico Escolar (`visualizaRelatorio/4/...`), design.md §4.3 de add-academic-record.
 * As tabelas do GURI não são fechadas direito, então o parser não depende de aninhamento: percorre
 * os `tr` na ordem do documento. Docentes são lidos (design §4 de add-class-schedule); o tipo de CH nunca é lido.
 */
export function parseHistorico(html: string): GuriAcademicAttempt[] {
  const $ = load(html);
  const attempts: GuriAcademicAttempt[] = [];
  // Estado da varredura: esperando a linha de dados do componente, o cabeçalho "Período" ou os dados dele.
  // Depois dos dados do período vêm, opcionalmente, a linha "Docente (Titulação)" e uma linha por docente.
  let step: 'idle' | 'component' | 'periodHeader' | 'periodData' | 'afterPeriod' | 'teachers' = 'idle';
  let head: { code: string; name: string; situation: string } | null = null;
  let last: GuriAcademicAttempt | null = null;

  for (const tr of $('tr').toArray()) {
    const cells = $(tr)
      .children('td')
      .toArray()
      .map((td) => cleanText($(td).text()));
    if (cells[0] === 'Código' && cells[1] === 'Atividade') {
      // Abre uma tentativa; uma anterior sem a linha de período é descartada.
      step = 'component';
      head = null;
      last = null;
      continue;
    }
    if (step === 'teachers') {
      if (cells.length === 4 && cells[0] !== '' && last) {
        const name = stripTitle(cells[0]!);
        if (!last.teachers.includes(name)) last.teachers.push(name);
      } else {
        step = 'idle';
      }
    } else if (step === 'afterPeriod' && cells[0]?.startsWith('Docente')) {
      step = 'teachers';
    } else if (step === 'component' && cells.length >= 3) {
      head = { code: cells[0]!, name: cells[1]!, situation: cells[2]! };
      step = 'periodHeader';
    } else if (step === 'periodHeader' && cells[0] === 'Período') {
      step = 'periodData';
    } else if (step === 'periodData' && cells.length === 4 && head) {
      const term = parseTermCode(cells[0]!);
      const ch = decimalIn(cells[2]!);
      step = 'idle';
      if (term && ch !== null) {
        last = {
          ...head,
          termYear: term.year,
          termPeriod: term.period,
          credits: /^\d+$/.test(cells[1]!) ? Number(cells[1]) : null,
          ch: Math.round(ch),
          grade: decimalIn(cells[3]!),
          teachers: [],
        };
        attempts.push(last);
        step = 'afterPeriod';
      }
      head = null;
    }
  }

  if (attempts.length === 0 && !$.root().text().includes('Histórico Escolar'))
    throw new ParseError('historico');
  return attempts;
}
