// Textos exatos das notificações (design.md §6.12) e as chaves de dedupe (§6.11).
import type { ServerStatus } from '../api-types';
import type { AuthCode } from '../errors';
import type { NewNotification } from '../db/repositories/notifications';
import { formatBytes } from './bytes';
import { formatTz } from './time';

const MODNAME_LABEL: Record<string, string> = {
  assign: 'Tarefa',
  forum: 'Fórum',
  resource: 'Arquivo',
  folder: 'Pasta',
  url: 'Link',
  quiz: 'Questionário',
  page: 'Página',
};

export function modnameLabel(modname: string): string {
  return MODNAME_LABEL[modname] ?? 'Atividade';
}

/** Componentes/tipos de lembrete do próprio Moodle descartados na importação. */
export function isIgnoredMoodleNotification(n: { component: string; eventType: string }): boolean {
  return n.component === 'mod_assign' && ['assign_due_soon', 'assign_due_digest', 'assign_overdue'].includes(n.eventType);
}

/** `0 < delta ≤ 24 h` → `deadline_24h`; `24 h < delta ≤ 72 h` → `deadline_72h`; senão nenhum. */
export function deadlineReminderKind(dueAt: number, now: number): 'deadline_24h' | 'deadline_72h' | null {
  const delta = dueAt - now;
  if (delta > 0 && delta <= 86400) return 'deadline_24h';
  if (delta > 86400 && delta <= 259200) return 'deadline_72h';
  return null;
}

export function deadlineNotification(
  d: { event_id: number; name: string; due_at: number; url: string; course_id: number },
  kind: 'deadline_24h' | 'deadline_72h',
  courseName: string,
  now: number,
): NewNotification {
  return {
    kind,
    title: kind === 'deadline_24h' ? `Vence em menos de 24 h: ${d.name}` : `Vence em até 3 dias: ${d.name}`,
    body: `${courseName} · ${formatTz(d.due_at * 1000, "dd/MM 'às' HH:mm")}`,
    url: d.url,
    course_id: d.course_id,
    dedupe_key: `${kind === 'deadline_24h' ? 'd24' : 'd72'}:${d.event_id}`,
    created_at: now,
  };
}

export function newActivityNotification(
  a: { cmid: number; name: string; modname: string; url: string | null; course_id: number },
  courseName: string,
  now: number,
): NewNotification {
  const isAssign = a.modname === 'assign';
  return {
    kind: isAssign ? 'new_assignment' : 'new_activity',
    title: isAssign ? `Nova tarefa em ${courseName}: ${a.name}` : `Novo em ${courseName}: ${a.name}`,
    body: isAssign ? 'Abra para ver o prazo.' : modnameLabel(a.modname),
    url: a.url,
    course_id: a.course_id,
    dedupe_key: `cm:${a.cmid}`,
    created_at: now,
  };
}

export function feedbackNotification(
  a: { cmid: number; name: string; url: string | null; course_id: number; grade: string | null; hash: string },
  courseName: string,
  now: number,
): NewNotification {
  return {
    kind: 'feedback',
    title: `Feedback do professor: ${a.name}`,
    body: a.grade ? `${courseName} · Nota: ${a.grade}` : courseName,
    url: a.url,
    course_id: a.course_id,
    dedupe_key: `fb:${a.cmid}:${a.hash}`,
    created_at: now,
  };
}

export function moodleNotification(
  n: { id: number; subject: string; text: string; url: string | null },
  now: number,
): NewNotification {
  return {
    kind: 'moodle_notification',
    title: n.subject,
    body: n.text,
    url: n.url,
    course_id: null,
    dedupe_key: `mn:${n.id}`,
    created_at: now,
  };
}

export function syncErrorNotification(source: 'moodle' | 'guri', code: AuthCode, now: number): NewNotification {
  const name = source === 'moodle' ? 'Moodle' : 'GURI';
  const text: Record<AuthCode, { title: string; body: string }> = {
    session_expired: { title: `Sessão do ${name} expirou`, body: 'Entre de novo no faculdoug para voltar a sincronizar.' },
    captcha_required: {
      title: 'GURI pediu captcha',
      body: 'Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo no faculdoug.',
    },
    invalid_credentials: { title: `O ${name} recusou a senha`, body: 'Entre de novo no faculdoug com a senha atual.' },
  };
  return {
    kind: 'sync_error',
    title: text[code].title,
    body: text[code].body,
    url: null,
    course_id: null,
    dedupe_key: `err:${source}:${formatTz(now * 1000, 'yyyy-MM-dd')}`,
    created_at: now,
  };
}

/** Frequência para texto, em pt-BR com 1 casa ("86,4"). */
export function formatFrequencia(freq: number | null): string {
  return (freq ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export interface GuriNotificationTarget {
  planoId: number;
  courseName: string;
  /** Cadeira do Moodle vinculada, quando houver. */
  moodleCourseId: number | null;
}

/** Rota interna do detalhe: `m<moodleId>` com vínculo, senão `g<planoId>`. */
const detailUrl = (t: GuriNotificationTarget) => `/app/cadeiras/${t.moodleCourseId !== null ? `m${t.moodleCourseId}` : `g${t.planoId}`}`;

export function newAbsenceNotification(t: GuriNotificationTarget, faltas: number, freq: number | null, now: number): NewNotification {
  return {
    kind: 'new_absence',
    title: `Falta registrada em ${t.courseName}`,
    body: `Frequência até agora: ${formatFrequencia(freq)}%`,
    url: detailUrl(t),
    course_id: t.moodleCourseId,
    dedupe_key: `abs:${t.planoId}:${faltas}`,
    created_at: now,
  };
}

export function attendanceRiskNotification(
  t: GuriNotificationTarget,
  status: 'atencao' | 'risco',
  freq: number | null,
  now: number,
): NewNotification {
  return {
    kind: 'attendance_risk',
    title: status === 'atencao' ? `Frequência em atenção em ${t.courseName}` : `Frequência em risco em ${t.courseName}`,
    body: `${formatFrequencia(freq)}% · o mínimo é 75%`,
    url: detailUrl(t),
    course_id: t.moodleCourseId,
    dedupe_key: `risk:${t.planoId}:${status}`,
    created_at: now,
  };
}

/** `sync_error` do Google (design §8 da change add-google-workspace-integration). */
export function googleSyncErrorNotification(now: number): NewNotification {
  return {
    kind: 'sync_error',
    title: 'Sua conta Google desconectou',
    body: 'Conecte de novo em Configurações.',
    url: '/app/configuracoes',
    course_id: null,
    dedupe_key: `err:google:${formatTz(now * 1000, 'yyyy-MM-dd')}`,
    created_at: now,
  };
}

/** Corta em `max` caracteres, com "…" no fim quando passa (design §8). */
export function truncateText(s: string, max = 140): string {
  const chars = Array.from(s);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : s;
}

/** `mail_new` (design §8): abre a mensagem dentro do app. */
export function mailNewNotification(m: { id: string; from_name: string; subject: string }, now: number): NewNotification {
  return {
    kind: 'mail_new',
    title: `E-mail de ${m.from_name}`,
    body: truncateText(m.subject),
    url: `/app/caixa/email?id=${encodeURIComponent(m.id)}`,
    course_id: null,
    dedupe_key: `mail:${m.id}`,
    created_at: now,
  };
}

/**
 * `chat_message` (design §8): uma por conversa e por execução, com o dedupe da última mensagem nova; com mais de
 * uma nova, o corpo traz a contagem.
 */
export function chatMessageNotification(
  c: { last: { name: string; sender_name: string; text: string }; count: number; displayName: string; spaceId: string },
  now: number,
): NewNotification {
  return {
    kind: 'chat_message',
    title: `${c.last.sender_name} no Chat`,
    body: c.count > 1 ? `${c.count} mensagens novas em ${c.displayName}` : truncateText(c.last.text),
    url: `/app/caixa/chat?space=${encodeURIComponent(c.spaceId)}`,
    course_id: null,
    dedupe_key: `chat:${c.last.name}`,
    created_at: now,
  };
}

/** `calendar_invite` (design §8): `url` é o `html_link` já filtrado por `https:`, senão o Calendário. */
export function calendarInviteNotification(
  e: { id: string; title: string; all_day: number; start_at: number | null; start_date: string | null; organizer_name: string | null; html_link: string | null },
  now: number,
): NewNotification {
  const from = `de ${e.organizer_name ?? 'alguém'}`;
  const when =
    e.all_day === 1 && e.start_date
      ? `${e.start_date.slice(8, 10)}/${e.start_date.slice(5, 7)} · dia inteiro`
      : formatTz((e.start_at ?? now) * 1000, 'dd/MM HH:mm');
  return {
    kind: 'calendar_invite',
    title: `Convite: ${e.title}`,
    body: `${when} · ${from}`,
    url: e.html_link ?? '/app/calendario',
    course_id: null,
    dedupe_key: `inv:${e.id}`,
    created_at: now,
  };
}

// ---------- server_alert (design §4 da change add-server-status) ----------

type EnabledServerStatus = Extract<ServerStatus, { enabled: true }>;

const SERVER_ALERT = { kind: 'server_alert', url: '/app/configuracoes', course_id: null } as const;
/** Dia de `now` (segundos) no fuso de São Paulo, para os avisos que se repetem uma vez por dia. */
const tzDay = (now: number) => formatTz(now * 1000, 'yyyy-MM-dd');
const tzWhen = (iso: string) => formatTz(Date.parse(iso), "dd/MM 'às' HH:mm");
const shortSha = (sha: string) => sha.slice(0, 7);

/** Uma implantação falhou: um aviso por commit. */
export function deployFailedNotification(d: { failedSha: string; step: string | null }, now: number): NewNotification {
  const sha = shortSha(d.failedSha);
  return {
    ...SERVER_ALERT,
    title: 'Atualização automática falhou',
    body:
      d.step === 'interrupted'
        ? `A atualização para o commit ${sha} foi interrompida. O servidor tentou voltar para a versão anterior.`
        : `O commit ${sha} falhou em ${d.step ?? 'um passo desconhecido'}. O servidor tentou voltar para a versão anterior.`,
    dedupe_key: `deploy:${d.failedSha}`,
    created_at: now,
  };
}

/** O último backup tem mais de 26 h, ou não existe: um aviso por dia. */
export function backupStaleNotification(lastAt: string | null, now: number): NewNotification {
  return {
    ...SERVER_ALERT,
    title: 'Backup do banco atrasado',
    body: lastAt === null ? 'Nenhum backup encontrado.' : `O último backup é de ${tzWhen(lastAt)}.`,
    dedupe_key: `backup:${tzDay(now)}`,
    created_at: now,
  };
}

/** Disco com 90% ou mais: um aviso por dia; abaixo disso, `null`. */
export function diskFullNotification(r: { diskUsed: number; diskTotal: number }, now: number): NewNotification | null {
  if (r.diskTotal <= 0 || r.diskUsed / r.diskTotal < 0.9) return null;
  return {
    ...SERVER_ALERT,
    title: 'Disco do servidor quase cheio',
    body: `O disco está com ${Math.round((r.diskUsed / r.diskTotal) * 100)}% usados (${formatBytes(r.diskUsed)} de ${formatBytes(r.diskTotal)}).`,
    dedupe_key: `disk:${tzDay(now)}`,
    created_at: now,
  };
}

/** O processo atual nasceu de um reinício automático: um aviso por processo; sem reinício, `null`. */
export function appRestartNotification(a: { restarts: number; startedAt: string }, now: number): NewNotification | null {
  if (a.restarts <= 0) return null;
  const times = a.restarts === 1 ? '1 vez' : `${a.restarts} vezes`;
  return {
    ...SERVER_ALERT,
    title: 'O app reiniciou sozinho',
    body:
      `O faculdoug parou e o servidor o reiniciou sozinho às ${tzWhen(a.startedAt)}. ` +
      `Isso já aconteceu ${times} desde o último início manual. Uma causa comum é falta de memória.`,
    dedupe_key: `restart:${Math.floor(Date.parse(a.startedAt) / 1000)}`,
    created_at: now,
  };
}

/** Os avisos que o estado do servidor pede agora; a deduplicação fica com a chave de cada um. */
export function serverAlertNotifications(status: ServerStatus, now: number): NewNotification[] {
  if (!status.enabled) return [];
  const s: EnabledServerStatus = status;
  const out: (NewNotification | null)[] = [
    s.deploy?.state === 'failed' && s.deploy.failedSha !== null ? deployFailedNotification({ failedSha: s.deploy.failedSha, step: s.deploy.step }, now) : null,
    s.backup?.stale ? backupStaleNotification(s.backup.lastAt, now) : null,
    s.resources ? diskFullNotification(s.resources, now) : null,
    s.app ? appRestartNotification(s.app, now) : null,
  ];
  return out.filter((n): n is NewNotification => n !== null);
}
