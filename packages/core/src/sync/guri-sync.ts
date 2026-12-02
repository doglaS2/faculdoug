// Sincronização do GURI, na ordem exata de design.md §6.11 (Fase 2).
import type { DbAdapter } from '../db/adapter';
import { replaceAcademicAttempts, replaceAcademicComponents } from '../db/repositories/academic';
import { listCourses } from '../db/repositories/courses';
import {
  listCourseLinks,
  listGuriClasses,
  replaceAttendance,
  replaceHours,
  upsertCourseLink,
  upsertGuriClass,
  type GuriClassRow,
} from '../db/repositories/guri';
import { setMeta } from '../db/repositories/meta';
import { insertNotification } from '../db/repositories/notifications';
import { attendanceStatus, computeFrequencia } from '../domain/attendance';
import { autoLinks } from '../domain/linking';
import { attendanceRiskNotification, newAbsenceNotification } from '../domain/notification-rules';
import { isSameTerm, termKey, toTerm } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { ParseError } from '../errors';
import { HttpTransportError } from '../http/types';
import type { GuriClient } from '../guri/client';
import { parseCurrentTerm } from '../guri/parsers/current-term';
import { parseDiary } from '../guri/parsers/diary';
import { parseDiaryList } from '../guri/parsers/diary-list';
import { parseHistorico } from '../guri/parsers/historico';
import { parseHours } from '../guri/parsers/hours';
import { parseIntegralizacao } from '../guri/parsers/integralizacao';
import { fetchGuriReport, type GuriReportId } from '../guri/reports';
import type { GuriDiary } from '../guri/types';
import { loadCurrentTerm } from '../queries/common';
import { SyncAborted } from './moodle-sync';

export interface GuriSyncOptions {
  db: DbAdapter;
  guri: GuriClient;
  /** Segundos Unix UTC. */
  now: number;
  credentials: { username: string; password: string };
  signal?: AbortSignal;
}

export interface GuriSyncResult {
  /**
   * Primeira falha parcial (o resto da sincronização seguiu), já como `error_code` de §16:
   * `parse_<página>` para estrutura não reconhecida, `network` para a rede em meusHorarios.
   */
  partialErrorCode: string | null;
  /** Diários com `count_mismatch`; o resumo usou o cabeçalho (design.md §16). */
  countMismatches: number;
}

export async function syncGuri(opts: GuriSyncOptions): Promise<GuriSyncResult> {
  const { db, guri, now, credentials, signal } = opts;
  const check = () => {
    if (signal?.aborted) throw new SyncAborted();
  };
  const page = async (path: string): Promise<string> => {
    check();
    const p = await guri.page(path);
    check();
    return p.html;
  };
  const report = async (n: GuriReportId): Promise<string> => {
    check();
    const html = await fetchGuriReport(guri, n);
    check();
    return html;
  };
  let partialErrorCode: string | null = null;
  const partial = (err: unknown) => {
    if (!(err instanceof ParseError)) throw err;
    partialErrorCode ??= `parse_${err.page}`;
  };

  // 1. Sessão: login só quando ainda não há sessão nesta instância (o PHPSESSID dura 4 h).
  check();
  if (!guri.loggedIn) await guri.login(credentials.username, credentials.password);
  check();

  // 2. Termo atual. Se a leitura falhar (rede ou estrutura), mantém o valor anterior e segue.
  let term: ReturnType<typeof parseCurrentTerm> = null;
  try {
    term = parseCurrentTerm(await page('/pta/painel/meusHorarios/'));
  } catch (err) {
    if (!(err instanceof HttpTransportError)) throw err;
    partialErrorCode ??= 'network';
  }
  if (term) {
    await db.transaction(async (tx) => {
      await setMeta(tx, 'current_term', termKey(term));
      await setMeta(tx, 'current_term_source', 'guri');
    });
  } else {
    partialErrorCode ??= 'parse_meus_horarios';
  }

  // 3. Turmas de todos os semestres (upsert que preserva a frequência).
  const list = parseDiaryList(await page('/pta/diario/'));
  await db.transaction(async (tx) => {
    for (const c of list) {
      await upsertGuriClass(tx, {
        plano_id: c.planoId,
        code: c.code,
        name: c.name,
        term_year: c.year,
        term_period: c.period,
        ch_total: c.chTotal,
        first_synced_at: now,
      });
    }
  });

  // 4. Frequência das turmas do termo atual.
  const current = await loadCurrentTerm(db, now);
  const classes = (await listGuriClasses(db)).filter((c) => isSameTerm(toTerm(c.term_year, c.term_period), current));
  const linkByPlano = new Map(
    (await listCourseLinks(db)).filter((l) => l.guri_plano_id !== null).map((l) => [l.guri_plano_id!, l.moodle_course_id]),
  );
  const diaries: { previous: GuriClassRow; diary: GuriDiary }[] = [];
  for (const c of classes) {
    const html = await page(`/pta/diario/visualizar/${c.plano_id}`);
    try {
      diaries.push({ previous: c, diary: parseDiary(html) });
    } catch (err) {
      partial(err);
    }
  }
  check();
  let countMismatches = 0;
  await db.transaction(async (tx) => {
    for (const { previous, diary } of diaries) {
      if (diary.warnings.includes('count_mismatch')) countMismatches++;
      await replaceAttendance(
        tx,
        previous.plano_id,
        {
          aulas_lancadas: diary.aulasLancadas,
          presencas_mais_justificadas: diary.presencasMaisJustificadas,
          presencas: diary.presencas,
          justificadas: diary.justificadas,
          faltas: diary.faltas,
          attendance_synced_at: now,
        },
        diary.records,
      );
      const target = {
        planoId: previous.plano_id,
        courseName: displayCourseName(previous.name),
        moodleCourseId: linkByPlano.get(previous.plano_id) ?? null,
      };
      const freq = computeFrequencia(diary.aulasLancadas, diary.presencasMaisJustificadas);
      if (previous.faltas !== null && diary.faltas > previous.faltas) {
        await insertNotification(tx, newAbsenceNotification(target, diary.faltas, freq, now));
      }
      // Status anterior só é conhecido depois da primeira leitura da turma.
      if (previous.aulas_lancadas !== null && previous.presencas_mais_justificadas !== null) {
        const before = attendanceStatus(computeFrequencia(previous.aulas_lancadas, previous.presencas_mais_justificadas));
        const after = attendanceStatus(freq);
        if (after !== 'ok' && after !== before) await insertNotification(tx, attendanceRiskNotification(target, after, freq, now));
      }
    }
  });

  // 5. Horas ACG/ACEE: substitui o retrato.
  try {
    const hours = parseHours(await page('/pta/aproveitamento'));
    await db.transaction((tx) => replaceHours(tx, hours));
  } catch (err) {
    partial(err);
  }

  // 5b. Histórico acadêmico (design.md §10 de add-academic-record): cada relatório substitui o seu
  // retrato; se um falha, o retrato anterior dele fica e o outro segue.
  try {
    const integ = parseIntegralizacao(await report(5));
    await db.transaction((tx) => replaceAcademicComponents(tx, integ, now));
  } catch (err) {
    partial(err);
  }
  try {
    const hist = parseHistorico(await report(4));
    await db.transaction((tx) => replaceAcademicAttempts(tx, hist, now));
  } catch (err) {
    partial(err);
  }

  // 6. Vínculos automáticos entre turmas e cadeiras do termo atual. 7. Carimbo.
  const moodleCurrent = (await listCourses(db)).filter((c) => isSameTerm(toTerm(c.term_year, c.term_period), current));
  check();
  await db.transaction(async (tx) => {
    const proposals = autoLinks(
      classes.map((c) => ({ planoId: c.plano_id, name: c.name })),
      moodleCurrent,
      (await listCourseLinks(tx)).map((l) => ({ moodleCourseId: l.moodle_course_id, guriPlanoId: l.guri_plano_id, source: l.source })),
    );
    for (const p of proposals) await upsertCourseLink(tx, { moodle_course_id: p.moodleCourseId, guri_plano_id: p.guriPlanoId, source: 'auto' });
    await setMeta(tx, 'last_guri_sync_at', String(now));
  });

  return { partialErrorCode, countMismatches };
}
