// DTOs da API local, compartilhados com o front (design.md §7.4).
import type { AuthCode } from './errors';
import type { GoogleFeature } from './google/oauth';
import type { PushPrefs } from './push/types';

export type ISO = string;

export interface Term {
  year: number;
  period: 1 | 2 | 3;
  label: string;
}
export interface Deadline {
  eventId: number;
  cmid: number | null;
  courseId: number;
  courseName: string;
  courseColor: number;
  name: string;
  modname: string;
  dueAt: ISO;
  overdue: boolean;
  submitted: boolean | null;
  url: string;
}
export interface Notification {
  id: number;
  kind: string;
  title: string;
  body: string;
  url: string | null;
  courseId: number | null;
  createdAt: ISO;
  readAt: ISO | null;
}
export interface AttendanceSummary {
  guriPlanoId: number;
  courseName: string;
  aulasLancadas: number;
  presencas: number | null;
  justificadas: number | null;
  faltas: number;
  frequencia: number | null;
  status: 'ok' | 'atencao' | 'risco';
}
export interface CourseCard {
  id: string;
  moodleCourseId: number | null;
  guriPlanoId: number | null;
  name: string;
  color: number;
  term: Term | null;
  moodleUrl: string | null;
  pendingCount: number;
  attendance: AttendanceSummary | null;
  badges: 'sem-moodle'[];
}
export interface Activity {
  cmid: number;
  name: string;
  modname: string;
  url: string | null;
  isNew: boolean;
}
export interface AssignmentStatus {
  cmid: number;
  name: string;
  submissionStatus: string | null;
  gradingStatus: string | null;
  dueText: string | null;
  timeRemainingText: string | null;
  files: string[];
  grade: string | null;
  feedbackText: string | null;
  submitted: boolean;
  checkedAt: ISO;
}
export interface Note {
  id: number;
  text: string;
  color: 'amarelo' | 'rosa' | 'lilas' | 'verde' | 'azul' | 'pessego';
  x: number;
  y: number;
  z: number;
  courseId: number | null;
  dueDate: string | null;
  pinned: boolean;
  /** Marcado como feito no "Calendário da Semana" do Início (M5, design.md §11 e §13.4 item 12). */
  done: boolean;
  createdAt: ISO;
  updatedAt: ISO;
}
/** POST exige text, color, x, y; PATCH aceita qualquer subconjunto; z é calculado pelo servidor. */
export interface NoteInput {
  text?: string;
  color?: Note['color'];
  x?: number;
  y?: number;
  courseId?: number | null;
  dueDate?: string | null;
  pinned?: boolean;
  done?: boolean;
}
export interface GuriClassRef {
  planoId: number;
  code: string;
  name: string;
  term: Term | null;
}
export interface MoodleCourseRef {
  id: number;
  name: string;
  term: Term | null;
}
export interface LinkRow {
  moodleCourseId: number;
  moodleName: string;
  guriPlanoId: number | null;
  guriName: string | null;
  source: 'auto' | 'manual' | 'none';
}
export interface LinksResponse {
  links: LinkRow[];
  guriUnlinked: GuriClassRef[];
  moodleUnlinked: MoodleCourseRef[];
}
export interface HourGroup {
  grupo: string;
  periodo: string;
  chSolicitada: number;
  chAprovada: number;
}
export interface HourRequest {
  codigo: string;
  titulo: string;
  cargaSolicitada: number;
  status: string;
  cargaAprovada: number | null;
}
export interface HoursResponse {
  groups: HourGroup[];
  requests: HourRequest[];
}
export interface WhatsAppState {
  state: 'disconnected' | 'qr' | 'connecting' | 'connected';
  qrDataUrl: string | null;
  destination: string | null;
  enabled: boolean;
}

export interface AuthProblemState {
  moodle: AuthCode | null;
  guri: AuthCode | null;
}

export interface HealthResponse {
  ok: true;
  app: 'faculdoug';
  version: string;
}

export type SourceLogin = 'ok' | 'invalid_credentials' | 'captcha_required' | 'unavailable';

export interface SessionResponse {
  authenticated: boolean;
  username?: string;
  firstName?: string;
  /** `false` quando a conta aceitou uma versão antiga dos termos (design §8.2 da change add-multi-user-sessions). */
  termsAccepted?: boolean;
  termsVersion: string;
  authProblem: AuthProblemState;
}

export interface SessionCreated {
  authenticated: true;
  firstName: string | null;
  sources: { moodle: SourceLogin; guri: SourceLogin };
}

export type SessionError = 'invalid_credentials' | 'captcha_required' | 'unipampa_unreachable' | 'invalid_body';

export interface SyncRun {
  startedAt: ISO;
  finishedAt: ISO | null;
  ok: boolean | null;
  errorCode: string | null;
}

export interface SyncStatus {
  running: boolean;
  lastRun: { moodle?: SyncRun; guri?: SyncRun; google?: SyncRun };
  nextRunAt: ISO | null;
  authProblem: AuthProblemState;
}

export interface DashboardResponse {
  firstName: string | null;
  term: Term;
  nextDeadline: Deadline | null;
  upcoming: Deadline[];
  attendance: AttendanceSummary[];
  recent: Notification[];
  pinnedNotes: Note[];
}

export interface AttendanceRecord {
  date: string;
  modalidade: string | null;
  tipo: string | null;
  conteudo: string | null;
  status: string;
}

export interface CourseDetail {
  course: CourseCard;
  sections: { id: number; title: string; activities: Activity[] }[];
  assignments: AssignmentStatus[];
  attendance: { summary: AttendanceSummary; records: AttendanceRecord[] } | null;
  notes: Note[];
}

export interface RuMeal {
  meal: 'lunch' | 'dinner';
  main: string | null;
  sides: string | null;
  garnish: string | null;
  vegetarian: string | null;
  salad: string | null;
  dessert: string | null;
  juice: string | null;
}

/** Aula da grade semanal do GURI num dia do calendário (design §7 de add-class-schedule). */
export type ClassKind = 'teorica' | 'pratica' | 'extensao';
export interface ClassTeacher { name: string; email: string | null }
export interface ClassSession {
  code: string;
  name: string;
  start: string; // HH:MM
  end: string; // HH:MM
  room: string | null;
  kind: ClassKind;
  teachers: ClassTeacher[];
}

export interface CalendarResponse {
  scheduleSynced: boolean;
  days: {
    date: string;
    deadlines: Deadline[];
    notes: Note[];
    events: GoogleEvent[];
    meals: RuMeal[];
    classes: ClassSession[];
    /** Tarefas próprias do quadro com prazo no dia (add-task-board §7). */
    tasks: BoardCalendarTask[];
  }[];
}

/** `GET /api/google/status` (design §10 da change add-google-workspace-integration). */
export interface GoogleStatus {
  client: 'missing' | 'present';
  connected: boolean;
  email: string | null;
  problem: 'reconnect_required' | null;
  implementedFeatures: GoogleFeature[];
  grantedFeatures: GoogleFeature[];
  missingFeatures: GoogleFeature[];
  /** Chave "Marcar como lida no Google ao abrir a conversa" (change add-chat-read-sync §5.2). */
  chatMarkRead: boolean;
  lastRun: SyncRun | null;
}

/** Estado da atualização automática da VPS (design §2.1 da change add-server-status). */
export type DeployState = 'ok' | 'deploying' | 'failed' | 'unknown';

/** `GET /api/server/status` (design §2.5 da change add-server-status). Bytes em número; datas em ISO. */
export type ServerStatus =
  | { enabled: false }
  | {
      enabled: true;
      deploy: { state: DeployState; failedSha: string | null; step: string | null; at: string | null } | null;
      resources: {
        cpuPercent: number;
        cores: number;
        memUsed: number;
        memTotal: number;
        diskUsed: number;
        diskTotal: number;
      } | null;
      app: { restarts: number; startedAt: string } | null;
    };

/** Evento do Google Agenda no Calendário (design §10). */
export interface GoogleEvent {
  id: string;
  calendarName: string;
  calendarColor: string | null;
  title: string;
  allDay: boolean;
  startAt: ISO | null;
  endAt: ISO | null;
  startDate: string | null;
  endDate: string | null;
  location: string | null;
  htmlLink: string | null;
  meetUrl: string | null;
  invite: 'pending' | 'tentative' | 'accepted' | null;
  organizerName: string | null;
}

/** Categoria do e-mail (design §10 da change add-google-workspace-integration). */
export type MailCategory = 'professores' | 'coordenacao' | 'secretaria' | 'outros';

export interface MailSummary {
  id: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  date: ISO;
  unread: boolean;
  category: MailCategory;
  courseId: number | null;
  courseName: string | null;
}

/** `GET /api/mail/messages`: `counts` ignora os filtros. */
export interface MailListResponse {
  messages: MailSummary[];
  counts: Record<MailCategory | 'todas' | 'naoLidas', number>;
}

/** `GET /api/mail/messages/:id`: o corpo vem do Gmail na hora e não é guardado. */
export interface MailDetail extends MailSummary {
  to: string[];
  cc: string[];
  text: string | null;
  html: string | null;
  attachments: { filename: string; size: number; mimeType: string; contentId: string | null }[];
  gmailUrl: string;
}

export interface MailRule {
  id: number;
  position: number;
  field: 'from_email' | 'from_contains' | 'subject_contains' | 'subject_mentions_course';
  pattern: string;
  category: MailCategory;
  courseId: number | null;
}

/** `POST /api/mail/send` (G3): texto simples; `clientId` impede envio duplicado. */
export interface MailSendInput {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  replyToId: string | null;
  clientId: string;
}

/** Conversa do Google Chat (G4). `id` = parte depois de `spaces/`. */
export interface ChatSpace {
  id: string;
  type: 'DIRECT_MESSAGE' | 'GROUP_CHAT' | 'SPACE';
  displayName: string;
  lastActiveAt: ISO | null;
  /** `mine`: a última mensagem é do próprio aluno (remetente = `users/<googleSub>`); a lista mostra "Você". */
  lastMessage: { senderName: string; mine: boolean; text: string; createdAt: ISO } | null;
  unseenCount: number;
  /**
   * Foto da outra pessoa da DM, como data URL (improve-chat-people §7): só DM com um único participante guardado
   * além do aluno e com `photo_status = 'photo'`. Grupo, espaço, DM sem participantes ou sem foto: `null`.
   */
  avatar: string | null;
}

/** Pessoa do diretório da Unipampa na busca do Chat (change add-chat-search). */
export interface ChatPerson {
  /** Só dígitos: o `{id}` de `people/{id}`, igual ao de `users/{id}` no Chat. */
  userId: string;
  displayName: string;
  /** Minúsculo, sempre terminado em `@unipampa.edu.br`. */
  email: string;
  /** Data URL de `google_people` com `photo_status = 'photo'`, ou `null`. */
  avatar: string | null;
  /** `ChatSpace.id` da DM guardada no banco com essa pessoa, ou `null`. */
  spaceId: string | null;
}

/** Resposta de `POST /api/chat/direct-messages/lookup`. */
export interface DirectMessageLookup {
  spaceId: string | null;
}

/** Resposta de `POST /api/chat/direct-messages`. */
export interface DirectMessageSent {
  spaceId: string;
  message: ChatMessage;
}

export interface ChatMessage {
  name: string;
  senderName: string;
  mine: boolean;
  text: string;
  createdAt: ISO;
  threadName: string | null;
  attachments: ChatAttachment[];
}

/** Anexo de uma mensagem do Chat (add-chat-mail-attachments §5.2). O `resourceName` nunca sai do servidor. */
export interface ChatAttachment {
  index: number; // posição em attachments_json
  name: string; // contentName
  mimeType: string; // contentType
  kind: 'uploaded' | 'drive' | 'unavailable';
  driveUrl: string | null; // só em drive
}

/** `GET /api/assignments/:cmid/submission-form` (design.md §12). */
export interface SubmissionFormResponse {
  supported: boolean;
  acceptedTypes: string[];
  maxBytes: number;
  maxFiles: number;
  existingFiles: string[];
  requiresSubmitForGrading: boolean;
  requiresStatement: boolean;
  statementText: string | null;
  statementOnSave: boolean;
}

/** `GET /api/assignments/:cmid/submit-for-grading-form` (design.md §12, passo 6). */
export interface SubmitForGradingFormResponse {
  requiresStatement: boolean;
  statementText: string | null;
}

/** Resposta de `POST /api/assignments/:cmid/submission` e de `.../submit-for-grading`. */
export interface SubmissionResult {
  status: AssignmentStatus;
}

// ---------- GET /api/academic (design.md §7 de add-academic-record) ----------
export interface AcademicAttempt {
  termYear: number;
  /** 0 = período especial. */
  termPeriod: number;
  /** `"2024/1"`; período especial: `"Período especial 2026"`. */
  termLabel: string;
  courseSemester: number | null;
  /** Texto do GURI. */
  situation: string;
  grade: number | null;
  ch: number;
}
export interface AcademicComponent {
  code: string;
  name: string;
  kind: 'cccg' | 'obrigatoria' | 'estagio' | 'tcc' | 'acee' | 'outro';
  ch: number;
  /** Texto da Integralização. */
  situation: string;
  status: 'concluida' | 'cursando' | 'reprovada' | 'nao_cursada';
  /** "2. Semestre/2026", "Período Letivo Especial - Inverno/2026". */
  termLabel: string | null;
  idealSem: number | null;
  /** Tentativas do código, da mais antiga para a mais nova. */
  attempts: AcademicAttempt[];
}
export interface AcademicTotal {
  key: 'acg' | 'acee' | 'cccg' | 'obrigatorias' | 'tcc' | 'estagio' | 'acev' | null;
  label: string;
  required: number;
  completed: number;
}
/** Curso do cabeçalho da Integralização (design.md §5.5 de add-multi-course-curricula). */
export interface AcademicCourse {
  name: string;
  curriculumVersion: string | null;
  emec: string | null;
}
export interface AcademicRecordResponse {
  /** Menor dos dois carimbos de meta (segundos); `null` se falta algum. */
  syncedAt: number | null;
  /** Curso lido do cabeçalho da Integralização; null antes do primeiro sync com cabeçalho. */
  course: AcademicCourse | null;
  /** Na ordem do relatório. */
  components: AcademicComponent[];
  totals: AcademicTotal[];
}

// ---------- Biblioteca / Pergamum (design.md §5 de add-library) ----------
export type LibraryKind = 'book' | 'ebook' | 'other';
export interface LibraryTitle {
  id: string;
  title: string;
  author: string | null;
  year: number | null;
  kind: LibraryKind;
  kindLabel: string;
  pergamumUrl: string;
  openUrl: string | null;
}
export interface LibraryCopyCounts {
  total: number;
  available: number;
  localOnly: number;
  onLoan: number;
  unavailable: number;
  nextDue: string | null;
}
export interface LibraryVolume extends LibraryCopyCounts {
  volume: string | null;
}
export interface LibraryCopies {
  alegrete: LibraryCopyCounts & { volumes: LibraryVolume[] };
  otherCampuses: { name: string; total: number }[];
}
export interface LibrarySearchResponse {
  query: string;
  page: number;
  pageSize: 10;
  total: number;
  hasMore: boolean;
  items: LibraryTitle[];
}
export type LibraryCopiesResponse = { id: string } & LibraryCopies;
export interface LibraryBibliographyResponse {
  courses: { code: string; name: string; items: LibraryTitle[] }[];
  missing: { code: string; name: string }[];
}
export type LibraryError = 'invalid_query' | 'not_found' | 'pergamum_unreachable' | 'pergamum_unexpected';

// Empréstimos do Meu Pergamum (design §16.4 e §16.6 da change add-push-notifications).
export interface LibraryLoan {
  codExemplar: string;
  codBibliotecaExemplar: string;
  title: string;
  library: string;
  /** `AAAA-MM-DD`. */
  dueDate: string;
  renewals: number;
  renewalsAllowed: number;
  reserved: boolean;
  /** Sem reserva, não vencido e com renovações sobrando (a regra do catálogo). */
  renewable: boolean;
}
export interface LibraryLoansResponse {
  status: 'ok' | 'not_connected' | 'reconnect_required';
  /** Segundos Unix da última leitura, ou `null`. */
  syncedAt: number | null;
  loans: LibraryLoan[];
}
export interface LibraryRenewResponse {
  results: { codExemplar: string; ok: boolean; message: string }[];
}
export type LibraryRenewError =
  | 'invalid_body'
  | 'not_renewable'
  | 'renew_too_soon'
  | 'pergamum_reconnect'
  | 'pergamum_unavailable'
  | 'pergamum_renew_unknown';

// Push (design §9.3 da change add-push-notifications).
export interface PushConfigResponse {
  enabled: boolean;
  publicKey: string | null;
}
export interface PushDevice {
  id: string;
  label: string;
  createdAt: number;
  lastSuccessAt: number | null;
}
export interface PushSettingsResponse {
  prefs: PushPrefs;
  devices: PushDevice[];
}

// ---------- Quadro de tarefas (change add-task-board, design §6) ----------

export type BoardColumn = 'todo' | 'doing' | 'blocked' | 'ready' | 'delivered' | 'expired';
export interface BoardBadges {
  noDue: boolean;
  late: boolean;
  graded: boolean;
  acceptsLate: boolean;
  removed: boolean;
  dueToday: boolean;
  dueTomorrow: boolean;
}
export interface BoardCard {
  id: number;
  origin: 'moodle' | 'own';
  column: BoardColumn;
  position: number;
  hidden: boolean;
  title: string;
  courseId: number | null;
  courseName: string | null;
  courseColor: number | null;
  dueAt: ISO | null;
  deliveredAt: ISO | null;
  deliveredManually: boolean;
  badges: BoardBadges;
  allowedMoves: BoardColumn[];
  cmid: number | null;
  kind: 'assign' | 'quiz' | null;
  /** Congelado por fim de semestre (D10). */
  readOnly: boolean;
  /** "2026/2", termo da cadeira; `null` na própria sem disciplina. */
  term: string | null;
}
export interface BoardStep {
  text: string;
  done: boolean;
}
export interface BoardLink {
  label: string;
  url: string;
}
export interface BoardIntroRun {
  text: string;
  href?: string;
  strong?: boolean;
  em?: boolean;
}
export interface BoardIntroBlock {
  kind: 'paragraph' | 'heading' | 'item' | 'quote' | 'code';
  runs: BoardIntroRun[];
}
export interface BoardCardDetail extends BoardCard {
  moodle: null | {
    url: string;
    openedAt: ISO | null;
    offline: boolean;
    acceptsSubmission: boolean | null;
    intro: BoardIntroBlock[] | null;
    introTruncated: boolean;
    attachments: { name: string; url: string }[];
    pageReadAt: ISO | null;
    notes: string;
  };
  own: null | { description: string; steps: BoardStep[]; links: BoardLink[]; observations: string };
}
export interface BoardResponse {
  cards: BoardCard[];
  courses: { id: number; name: string; color: number }[];
  moodleSyncedAt: ISO | null;
  term: string;
  view: 'current' | 'past';
}
/** `AAAA-MM-DD`, `HH:MM`, hora de São Paulo. */
export interface BoardDue {
  date: string;
  time: string;
}
export interface BoardCardCreate {
  title: string;
  due?: BoardDue | null;
  courseId?: number | null;
  column?: 'todo' | 'doing' | 'blocked' | 'ready';
  description?: string;
  steps?: BoardStep[];
  links?: BoardLink[];
  observations?: string;
}
export interface BoardCardPatch {
  column?: BoardColumn;
  afterId?: number | null;
  hidden?: boolean;
  notes?: string;
  title?: string;
  due?: BoardDue | null;
  courseId?: number | null;
  description?: string;
  steps?: BoardStep[];
  links?: BoardLink[];
  observations?: string;
}
/** Tarefa própria com prazo no dia, no calendário (design §7). */
export interface BoardCalendarTask {
  id: number;
  title: string;
  dueAt: ISO;
  courseName: string | null;
  column: BoardColumn;
}
