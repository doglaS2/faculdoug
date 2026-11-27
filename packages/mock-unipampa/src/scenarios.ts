import { ATTENDANCE_RISK_PLANO, NEW_ABSENCE_PLANO } from './guri-data';

/** Tarefa da Fase 4 (igual a `SUBMISSION_CMID` de submission-data.ts). */
const SUBMISSION_CMID = 5011;

export const SCENARIOS = [
  'default',
  'invalid-credentials',
  'captcha',
  'expired-session',
  'login-unexpected',
  'new-activity',
  'feedback',
  'slow',
  'new-absence',
  'attendance-risk',
  // Fase 4 (design.md §12): fluxo de entrega na tarefa SUBMISSION_CMID e variantes.
  'submission',
  'submission-not-persisted',
  'submission-no-drafts',
  'submission-no-drafts-no-text',
  'submission-multi',
] as const;
export type ScenarioName = (typeof SCENARIOS)[number];

export function isScenario(name: unknown): name is ScenarioName {
  return typeof name === 'string' && (SCENARIOS as readonly string[]).includes(name);
}

/** Dados fictícios fixos do aluno de teste. */
export const TEST_STUDENT = {
  username: '0000000000',
  password: 'senha-teste',
  fullName: 'ALUNO TESTE',
  moodleUserId: 2,
} as const;

export interface MockState {
  scenario: ScenarioName;
  /** Instante (ms) usado pelo mock para prazos relativos; `null` = relógio real. */
  clockNow: number | null;
  moodleSessions: Map<string, { sesskey: string; authenticated: boolean; logintoken: string }>;
  guriSessions: Map<string, { authenticated: boolean }>;
  /** `expired-session`: a próxima chamada AJAX do Moodle devolve `servicerequireslogin`. */
  moodleExpireNextAjax: boolean;
  /** `expired-session`: a próxima página `/pta/*` do GURI redireciona para `mensagemNaoLogado`. */
  guriExpireNextPage: boolean;
  /** `slow`: toda resposta do mock atrasa 1500 ms. */
  slow: boolean;
  /**
   * Dados do Moodle. `newActivity` e `feedback` são ligados pelos cenários de mesmo nome; os demais
   * campos são ganchos que só os testes de integração mexem direto em `state`.
   */
  moodle: {
    newActivity: boolean;
    feedback: boolean;
    hiddenEvents: Set<number>;
    removedCms: Set<number>;
    bulkAssigns: number;
    /** Tarefas que aparecem como "Enviado para avaliação". */
    submittedCms: Set<number>;
  };
  /** Dados do GURI: faltas extras por turma, ligadas pelos cenários `new-absence` e `attendance-risk`. */
  guri: {
    extraFaltas: Map<number, number>;
    /** Gancho só dos testes de integração: troca o HTML de `meusHorarios`. */
    currentTermOverride: string | null;
  };
  /**
   * Entrega (Fase 4): arquivos e status salvos por cmid (sobrepõem a fixture) e áreas de rascunho
   * por itemid. Os testes de integração podem semear `files` direto.
   */
  submission: {
    files: Map<number, string[]>;
    status: Map<number, 'draft' | 'submitted'>;
    drafts: Map<number, { cmid: number; clientId: string; files: string[] }>;
  };
  /** Contadores para os testes conferirem logins e cada requisição de escrita da Fase 4. */
  counters: {
    moodleLoginPosts: number;
    guriLoginPosts: number;
    /** Todo POST em /moodle/* fora o login, aceito ou não (inclui o AJAX de leitura da sincronização). */
    writes: number;
    uploads: number;
    draftDeletes: number;
    saves: number;
    confirmSubmits: number;
    lastDeleted: string | null;
    lastSaveStatement: string | null;
  };
}

export function isSubmissionScenario(name: ScenarioName): boolean {
  return name.startsWith('submission');
}

export function createState(): MockState {
  return {
    scenario: 'default',
    clockNow: null,
    moodleSessions: new Map(),
    guriSessions: new Map(),
    moodleExpireNextAjax: false,
    guriExpireNextPage: false,
    slow: false,
    moodle: { newActivity: false, feedback: false, hiddenEvents: new Set(), removedCms: new Set(), bulkAssigns: 0, submittedCms: new Set() },
    guri: { extraFaltas: new Map(), currentTermOverride: null },
    submission: { files: new Map(), status: new Map(), drafts: new Map() },
    counters: {
      moodleLoginPosts: 0,
      guriLoginPosts: 0,
      writes: 0,
      uploads: 0,
      draftDeletes: 0,
      saves: 0,
      confirmSubmits: 0,
      lastDeleted: null,
      lastSaveStatement: null,
    },
  };
}

export function resetState(state: MockState): void {
  Object.assign(state, createState());
}

/** Troca o cenário com a semântica de design.md §9. */
export function applyScenario(state: MockState, name: ScenarioName): void {
  state.scenario = name;
  state.moodleExpireNextAjax = false;
  state.guriExpireNextPage = false;
  switch (name) {
    case 'expired-session':
    case 'invalid-credentials':
      state.moodleSessions.clear();
      state.guriSessions.clear();
      state.moodleExpireNextAjax = true;
      state.guriExpireNextPage = true;
      break;
    case 'captcha':
      state.guriSessions.clear();
      state.guriExpireNextPage = true;
      break;
    case 'new-activity':
      state.moodle.newActivity = true;
      break;
    case 'feedback':
      state.moodle.feedback = true;
      break;
    case 'new-absence':
      state.guri.extraFaltas.set(NEW_ABSENCE_PLANO, 1);
      break;
    case 'attendance-risk':
      state.guri.extraFaltas.set(ATTENDANCE_RISK_PLANO, 2);
      break;
    case 'slow':
      state.slow = true;
      break;
    case 'submission-multi':
      state.submission.files.set(SUBMISSION_CMID, ['a.pdf']);
      break;
    default:
      break;
  }
}
