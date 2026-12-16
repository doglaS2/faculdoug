// Sincronização do GURI, na ordem exata de design.md §6.11 (Fase 2).
import type { DbAdapter, DbTx } from '../db/adapter';
import { ACADEMIC_ATTEMPTS_SYNCED_AT, listAcademicAttempts, replaceAcademicAttempts, replaceAcademicComponents } from '../db/repositories/academic';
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
import { getMeta, setMeta } from '../db/repositories/meta';
import { getPushActive, insertPushEvent } from '../db/repositories/push';
import { replaceScheduleSlots } from '../db/repositories/schedule';
import { findCurriculum, gradeCodes } from '../curricula/index';
import { insertNotification } from '../db/repositories/notifications';
import { attendanceStatus, computeFrequencia } from '../domain/attendance';
import { classifyHourGroup } from '../domain/hour-groups';
import { autoLinks } from '../domain/linking';
import { attendanceRiskNotification, newAbsenceNotification } from '../domain/notification-rules';
import { isSameTerm, termKey, toTerm } from '../domain/semester';
import { displayCourseName } from '../domain/text';
import { GuriUnavailable, ParseError, SessionExpired } from '../errors';
import { HttpTransportError } from '../http/types';
import { isGuriUnavailablePage, type GuriClient } from '../guri/client';
import { parseCurrentTerm } from '../guri/parsers/current-term';
import { parseDiary } from '../guri/parsers/diary';
import { parseDiaryList } from '../guri/parsers/diary-list';
import { parseHistorico } from '../guri/parsers/historico';
import { parseHours } from '../guri/parsers/hours';
import { capLabels, parseIntegralizacao } from '../guri/parsers/integralizacao';
import { parseSchedule } from '../guri/parsers/schedule';
import { fetchGuriReport, type GuriReportId } from '../guri/reports';
import type { GuriAcademicAttempt, GuriCourseHeader, GuriDiary } from '../guri/types';
import { loadCurrentTerm } from '../queries/common';
import { SyncAborted } from './moodle-sync';

export interface GuriSyncOptions {
  db: DbAdapter;
  guri: GuriClient;
  /** Segundos Unix UTC. */
  now: number;
  signal?: AbortSignal;
}

export interface GuriSyncResult {
  /**
   * Primeira falha parcial (o resto da sincronização seguiu), já como `error_code` de §16:
   * `parse_<página>` para estrutura não reconhecida, `guri_unavailable` para o GURI fora do ar em meusHorarios
   * e `network` para outra falha de transporte ali.
   */
  partialErrorCode: string | null;
  /** Diários com `count_mismatch`; o resumo usou o cabeçalho (design.md §16). */
  countMismatches: number;
  /** Cabeçalho da Integralização parseada nesta execução; `null` se falhou ou não tinha cabeçalho (design.md §5.6 de add-multi-course-curricula). */
  course: GuriCourseHeader | null;
  /** Currículo casado com a Integralização desta execução; `null` se não casou ou se o relatório falhou. */
  curriculum: GuriCurriculumMatch | null;
  unknownLabels: GuriUnknownLabelsResult;
}

export interface GuriCurriculumMatch {
  slug: string;
  matchedBy: 'emec' | 'codes';
}

/** Rótulos do GURI não reconhecidos nesta execução (cada lista passou por `capLabels`). */
export interface GuriUnknownLabelsResult {
  categories: string[];
  totals: string[];
  hourGroups: string[];
  /** Integralização parseada nesta execução sem o campo `Curso:`. */
  missingHeader: boolean;
}

export async function syncGuri(opts: GuriSyncOptions): Promise<GuriSyncResult> {
  const { db, guri, now, signal } = opts;
  const check = () => {
    if (signal?.aborted) throw new SyncAborted();
  };
  // Última página lida por `page()`; `null` depois de um relatório, que tem HTML próprio, sem o título do GURI.
  let lastPage: string | null = null;
  const page = async (path: string): Promise<string> => {
    check();
    lastPage = null;
    const p = await guri.page(path);
    check();
    lastPage = p.html;
    return p.html;
  };
  const report = async (n: GuriReportId): Promise<string> => {
    check();
    lastPage = null;
    const html = await fetchGuriReport(guri, n);
    check();
    return html;
  };
  // Leitura que falhou numa página que não é do GURI (manutenção, HTML de outro servidor): o GURI está fora do ar.
  const unavailableOr = (err: unknown): unknown =>
    err instanceof ParseError && lastPage !== null && isGuriUnavailablePage(lastPage) ? new GuriUnavailable('maintenance') : err;
  let partialErrorCode: string | null = null;
  const partial = (err: unknown) => {
    const e = unavailableOr(err);
    if (!(e instanceof ParseError)) throw e;
    partialErrorCode ??= `parse_${e.page}`;
  };

  // 1. Sessão: sem sessão salva não há o que sincronizar (o login só acontece em POST /api/session).
  check();
  if (!guri.hasSession) throw new SessionExpired();
  check();

  // 2. Termo atual e grade semanal (design §5 de add-class-schedule), lidos da mesma página e de forma
  // independente. Se a leitura falhar (rede ou estrutura), cada um mantém o valor anterior e segue.
  let term: ReturnType<typeof parseCurrentTerm> = null;
  let horarios: string | null = null;
  try {
    horarios = await page('/pta/painel/meusHorarios/');
  } catch (err) {
    if (!(err instanceof HttpTransportError)) throw err;
    partialErrorCode ??= err instanceof GuriUnavailable ? 'guri_unavailable' : 'network';
  }
  if (horarios !== null) term = parseCurrentTerm(horarios);
  if (horarios !== null && term === null && isGuriUnavailablePage(horarios)) throw new GuriUnavailable('maintenance');
  if (term) {
    await db.transaction(async (tx) => {
      await setMeta(tx, 'current_term', termKey(term));
      await setMeta(tx, 'current_term_source', 'guri');
    });
  } else {
    partialErrorCode ??= 'parse_meus_horarios';
  }
  if (horarios !== null) {
    try {
      const slots = parseSchedule(horarios);
      await db.transaction((tx) => replaceScheduleSlots(tx, slots, now));
    } catch (err) {
      partial(err);
    }
  }

  // 3. Turmas de todos os semestres (upsert que preserva a frequência).
  const listHtml = await page('/pta/diario/');
  let list: ReturnType<typeof parseDiaryList>;
  try {
    list = parseDiaryList(listHtml);
  } catch (err) {
    throw unavailableOr(err);
  }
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
  const unknownLabels: GuriUnknownLabelsResult = { categories: [], totals: [], hourGroups: [], missingHeader: false };
  try {
    const hours = parseHours(await page('/pta/aproveitamento'));
    await db.transaction((tx) => replaceHours(tx, hours));
    unknownLabels.hourGroups = capLabels(hours.groups.map((g) => g.grupo).filter((g) => classifyHourGroup(g) === null));
  } catch (err) {
    partial(err);
  }

  // 5b. Histórico acadêmico (design.md §10 de add-academic-record): cada relatório substitui o seu
  // retrato; se um falha, o retrato anterior dele fica e o outro segue.
  let course: GuriCourseHeader | null = null;
  let curriculum: GuriCurriculumMatch | null = null;
  try {
    const integ = parseIntegralizacao(await report(5));
    await db.transaction((tx) => replaceAcademicComponents(tx, integ, now));
    course = integ.header;
    const match = findCurriculum(integ.header, gradeCodes(integ.components));
    curriculum = match && { slug: match.curriculum.slug, matchedBy: match.matchedBy };
    unknownLabels.categories = integ.unknown.categories;
    unknownLabels.totals = integ.unknown.totals;
    unknownLabels.missingHeader = integ.header === null;
  } catch (err) {
    partial(err);
  }
  try {
    const hist = parseHistorico(await report(4));
    const pushActive = await getPushActive(db);
    await db.transaction(async (tx) => {
      if (pushActive) await recordGuriGradeEvents(tx, hist, now);
      await replaceAcademicAttempts(tx, hist, now);
    });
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

  return { partialErrorCode, countMismatches, course, curriculum, unknownLabels };
}

/**
 * Eventos de nota do GURI (add-push-notifications §6.3), antes de o Histórico ser substituído: só com o
 * Histórico já lido antes (mesmo vazio), para cada tentativa com nota que é nova ou mudou. O valor da nota
 * nunca entra no evento nem na chave.
 */
async function recordGuriGradeEvents(tx: DbTx, attempts: GuriAcademicAttempt[], now: number): Promise<void> {
  if ((await getMeta(tx, ACADEMIC_ATTEMPTS_SYNCED_AT)) === null) return;
  const key = (code: string, year: number, period: number) => `${code}:${year}:${period}`;
  const previous = new Map((await listAcademicAttempts(tx)).map((a) => [key(a.code, a.term_year, a.term_period), a.grade]));
  for (const a of attempts) {
    if (a.grade === null) continue;
    const k = key(a.code, a.termYear, a.termPeriod);
    const before = previous.get(k);
    if (before !== undefined && before !== null && before === a.grade) continue;
    await insertPushEvent(tx, {
      kind: 'grade',
      dedupe_key: `grade:g:${k}:${now}`,
      data_json: JSON.stringify({ source: 'guri', code: a.code, name: a.name }),
      created_at: now,
    });
  }
}
