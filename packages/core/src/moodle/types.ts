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
}
