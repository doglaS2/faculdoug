export interface MoodleSession {
  sesskey: string;
  userId: number;
}

export interface MoodleCourse {
  id: number;
  shortname: string;
  fullname: string;
  category: string | null;
  viewUrl: string;
  startdate: number;
  enddate: number;
}

export interface ActionEvent {
  eventId: number;
  courseId: number;
  instance: number | null;
  name: string;
  modname: string;
  eventType: string;
  dueAt: number;
  overdue: boolean;
  actionName: string | null;
  actionable: boolean;
  url: string;
  cmid: number | null;
}

export interface CourseSection {
  id: number;
  number: number;
  title: string;
}

export interface CourseActivity {
  cmid: number;
  name: string;
  modname: string;
  url: string | null;
  sectionId: number | null;
  visible: boolean;
}

export interface CourseState {
  sections: CourseSection[];
  activities: CourseActivity[];
}

export interface MoodleNotification {
  id: number;
  subject: string;
  text: string;
  url: string | null;
  component: string;
  eventType: string;
  timeCreated: number;
  read: boolean;
}

export type AssignField =
  | 'submissionStatus'
  | 'gradingStatus'
  | 'dueText'
  | 'timeRemainingText'
  | 'files'
  | 'grade'
  | 'feedbackText';

export interface AssignView {
  submissionStatus: string | null;
  gradingStatus: string | null;
  dueText: string | null;
  timeRemainingText: string | null;
  files: string[];
  grade: string | null;
  feedbackText: string | null;
  submitted: boolean;
  feedbackHash: string | null;
  matchedLabels: AssignField[];
  /** Valor de `Aberto:` em `activity-dates` (add-task-board §5.3). */
  openedText: string | null;
  /** "Esta tarefa não requer o envio online". */
  offline: boolean;
  /** `latesubmission` na célula de "Tempo restante". */
  late: boolean;
  /** Botão ou link de "Adicionar envio" (`action=editsubmission`). */
  acceptsSubmission: boolean;
  intro: IntroText | null;
  attachments: IntroAttachment[];
}

/** Trecho de texto do professor (add-task-board §5.5): nunca HTML. */
export interface IntroRun {
  text: string;
  href?: string;
  strong?: boolean;
  em?: boolean;
}

export interface IntroBlock {
  kind: 'paragraph' | 'heading' | 'item' | 'quote' | 'code';
  runs: IntroRun[];
}

export interface IntroText {
  blocks: IntroBlock[];
  truncated: boolean;
}

export interface IntroAttachment {
  name: string;
  url: string;
}

/** Linha da visão geral de tarefas da cadeira (§5.1). */
export interface AssignOverviewRow {
  cmid: number;
  dueText: string | null;
  statusText: string;
  submitted: boolean;
  gradeText: string | null;
}

/** Linha do índice de questionários da cadeira (§5.2). */
export interface QuizIndexRow {
  cmid: number;
  closeText: string | null;
  gradeText: string | null;
}

/** Página do questionário (§5.4). */
export interface QuizView {
  openedText: string | null;
  closeText: string | null;
  finished: boolean;
  intro: IntroText | null;
}
