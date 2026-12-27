import type { MockCalendarEvent } from './google-data';
import {
  BOARD_DUE_MOVED_CMID,
  BOARD_GRADE_CMID,
  BOARD_HIDE_CMID,
  BOARD_LATE_SUBMIT_CMID,
  BOARD_REMOVE_CMID,
  BOARD_REOPEN_CMID,
  BOARD_SUBMIT_CMID,
  createBoardCourse,
  type BoardCourseState,
  type EventFixture,
} from './moodle-data';
import { ATTENDANCE_RISK_PLANO, NEW_ABSENCE_PLANO, currentTermHtml, renderCurrentTerm } from './guri-data';
import { currentSpaces, messageMs } from './chat-data';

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
  // Google (design §9 da change add-google-workspace-integration), etapa G1.
  'google-denied',
  'google-revoked',
  'google-narrow-scope',
  'google-other-account',
  'google-new-invite',
  'google-recurring-invite',
  'google-bad-link',
  'google-rate-limit',
  // etapa G2
  'google-new-mail',
  'google-api-disabled',
  'google-gmail-down',
  // etapa G4
  'google-new-chat',
  // etapa G5 (change improve-chat-people, design §9)
  'google-people-disabled',
  'google-chat-empty',
  'google-no-people-scope',
  'google-remote-dm',
  'google-chat-setup-reject',
  'google-chat-find-down',
  'google-no-conversas-scope',
  // add-chat-read-sync (design §7): lida no Google Chat oficial, estado de leitura fora do ar e conexão sem `leitura`.
  'google-chat-read-elsewhere',
  'google-chat-readstate-down',
  'google-no-leitura-scope',
  // add-academic-record (design §11): Integralização sem #data_table2 e redirect para outro host.
  'guri-report-broken',
  'guri-report-bad-redirect',
  // add-library (design §7): Pergamum fora do ar (503) e bibliografia lenta (500 ms).
  'pergamum-down',
  'pergamum-slow',
  // fix-pergamum-unavailable-message: página de manutenção (200 HTML) e resposta JSON quebrada.
  'pergamum-maintenance',
  'pergamum-broken',
  // add-push-notifications (design §16.7): o refresh do Meu Pergamum é recusado com 401.
  'pergamum-refresh-denied',
  // add-push-notifications (design §12.2): o serviço de push fictício responde 410 (inscrição morta).
  'push-gone',
  // add-session-only-auth (design §8): fontes fora do ar e falhas pontuais de AJAX.
  'guri-down',
  'moodle-down',
  'moodle-ajax-reject-once',
  'moodle-ajax-502-once',
  // add-multi-course-curricula (design §7.1): rótulos que o parser não reconhece.
  'guri-unknown-labels',
  // add-class-schedule (design §9.1): cabeçalho de dia que o parser da grade não reconhece.
  'guri-schedule-broken',
  // fix-sync-status-guri-offline: o GURI logado responde a página de manutenção (200, HTML sem o título do GURI).
  'guri-maintenance',
  // add-chat-mail-attachments (design §9): recusas de uma vez só e imagem embutida (cid:) na mensagem 2.
  'google-chat-upload-reject',
  'google-gmail-send-reject',
  'google-mail-inline-image',
  // add-task-board (design §9.1): atividades do quadro na cadeira BOARD_COURSE.
  'board-remove',
  'board-hide',
  'board-restore',
  'board-empty-state',
  'board-submit',
  'board-reopen',
  'board-due-moved',
  'board-grade',
  'board-overview-broken',
  // E2E de Semestres anteriores: o GURI passa a informar o termo seguinte (2027/1), e as cadeiras de 2026/2 ficam para trás.
  'board-next-term',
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

/** Segundo aluno fictício (design §14 da change add-multi-user-sessions): mesmos dados servidos, outra conta. */
export const TEST_STUDENT_2 = {
  username: '0000000001',
  password: 'senha-teste-2',
  fullName: 'ALUNO TESTE DOIS',
  moodleUserId: 3,
} as const;

/**
 * Um aluno fictício por curso (design §7.1 da change add-multi-course-curricula): a Integralização
 * servida segue o `course`; as outras páginas são as mesmas de todos.
 */
export const COURSE_STUDENTS = [
  { username: '0000000011', password: 'senha-teste-cc', fullName: 'ALUNO TESTE CC', moodleUserId: 2, course: 'cc' },
  { username: '0000000012', password: 'senha-teste-civil', fullName: 'ALUNO TESTE CIVIL', moodleUserId: 2, course: 'civil' },
  { username: '0000000013', password: 'senha-teste-eletrica', fullName: 'ALUNO TESTE ELETRICA', moodleUserId: 2, course: 'eletrica' },
  { username: '0000000014', password: 'senha-teste-mecanica', fullName: 'ALUNO TESTE MECANICA', moodleUserId: 2, course: 'mecanica' },
  { username: '0000000015', password: 'senha-teste-telecom', fullName: 'ALUNO TESTE TELECOM', moodleUserId: 2, course: 'telecom' },
  { username: '0000000016', password: 'senha-teste-outro', fullName: 'ALUNO TESTE OUTRO', moodleUserId: 2, course: 'desconhecido' },
] as const;

/** A matrícula e a senha são de um dos alunos de teste. */
export function isTestStudent(username: unknown, password: unknown): boolean {
  return [TEST_STUDENT, TEST_STUDENT_2, ...COURSE_STUDENTS].some((s) => s.username === username && s.password === password);
}

export interface MockPergamumRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
}

export interface MockState {
  scenario: ScenarioName;
  /** Instante (ms) usado pelo mock para prazos relativos; `null` = relógio real. */
  clockNow: number | null;
  moodleSessions: Map<string, { sesskey: string; authenticated: boolean; logintoken: string }>;
  /** Sessões do GURI; `username` é gravado no login (design §7.1 de add-multi-course-curricula). */
  guriSessions: Map<string, { authenticated: boolean; username: string | null }>;
  /** `expired-session`: a próxima chamada AJAX do Moodle devolve `servicerequireslogin`. */
  moodleExpireNextAjax: boolean;
  /** Cadeiras cujo acesso o Moodle recusa com a sessão viva: `get_state` e `updates_since` devolvem `requireloginerror`. */
  moodleDeniedCourses: Set<number>;
  /** `moodle-ajax-reject-once`: próxima chamada AJAX devolve `servicerequireslogin` sem apagar a sessão. */
  moodleRejectNextAjaxKeepSession: boolean;
  /** `moodle-ajax-502-once`: próxima chamada AJAX responde 502 HTML. */
  moodle502NextAjax: boolean;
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
    /** Gancho dos testes de integração: eventos de calendário extras (add-task-board §9.2). */
    extraEvents: EventFixture[];
    /** Tarefas e questionários fictícios do quadro (add-task-board §9.1), na cadeira `BOARD_COURSE`. */
    boardCourse: BoardCourseState;
    /** Tarefas que aparecem como "Enviado para avaliação". */
    submittedCms: Set<number>;
  };
  /** Dados do GURI: faltas extras por turma, ligadas pelos cenários `new-absence` e `attendance-risk`. */
  guri: {
    extraFaltas: Map<number, number>;
    /** Gancho só dos testes de integração: troca o HTML de `meusHorarios`. */
    currentTermOverride: string | null;
    /** Cada POST em `geraRelatorio`, com o tipo do corpo e os campos lidos (add-academic-record §11). */
    reportPosts: { multipart: boolean; hdnRelatorio: string; chkIntegral: string[] }[];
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
  /** Google: OAuth emitido pelo mock, ligações dos cenários google-* e ganchos dos testes. */
  google: MockGoogleState;
  /** Pergamum (add-library §7): cenários e registro de cada requisição recebida em /pergamum/*. */
  /**
   * Falha simulada do Pergamum. Um cenário por vez: `applyScenario` zera antes de aplicar o novo,
   * então `default` volta a deixar o Pergamum respondendo.
   */
  pergamumFailure: 'down' | 'maintenance' | 'broken' | null;
  pergamumSlow: boolean;
  pergamumRequests: MockPergamumRequest[];
  /** Meu Pergamum fictício (add-push-notifications §16.7): tokens emitidos, empréstimos e renovações. */
  pergamumAccount: MockPergamumAccount;
  /** Serviço de push fictício (add-push-notifications §12.2): o que chegou, sem o corpo, e o cenário de 410. */
  push: { received: MockPushDelivery[]; gone: boolean };
  /** Contadores para os testes conferirem logins e cada requisição de escrita da Fase 4. */
  counters: {
    moodleLoginPosts: number;
    guriLoginPosts: number;
    moodleLogouts: number;
    guriLogouts: number;
    /** Todo GET em /guri/run/publico/ (cardápio do RU, design §11.1 da change add-multi-user-sessions). */
    ruMenuRequests: number;
    /** Todo POST em /moodle/* fora o login, aceito ou não (inclui o AJAX de leitura da sincronização). */
    writes: number;
    uploads: number;
    draftDeletes: number;
    saves: number;
    confirmSubmits: number;
    lastDeleted: string | null;
    lastSaveStatement: string | null;
    /** Toda chamada a /google/oauth/token (troca e refresh). */
    googleTokenCalls: number;
    googleRevokes: number;
    gmailModifyCalls: number;
    gmailSendCalls: number;
    gmailAttachmentCalls: number;
    chatCreateCalls: number;
    /** Toda chamada a `spaces:setup` (add-chat-search §7.2). */
    chatSetupCalls: number;
    /** Todo GET em /google/photos/* (G5). */
    photoCalls: number;
    /** Inícios de upload retomável do Chat (add-chat-mail-attachments §9.1). */
    chatUploadStarts: number;
    /** PUTs de bloco de upload do Chat. */
    chatUploadChunks: number;
    /** GETs de mídia do Chat (`alt=media`). */
    chatMediaCalls: number;
    /** Toda requisição (GET e POST) em /moodle/*, inclusive os redirecionamentos (add-task-board §9.1). */
    moodleRequests: number;
  };
}

export interface MockGoogleState {
  /** Códigos emitidos por /google/oauth/auth, ainda não trocados. */
  codes: Map<string, { clientId: string; redirectUri: string; challenge: string; scopes: string[] }>;
  /** Refresh tokens válidos, com os escopos concedidos e a conta. */
  refreshTokens: Map<string, { clientId: string; scopes: string[]; sub: string }>;
  /** Access tokens válidos. */
  accessTokens: Set<string>;
  /** Access token para o `sub` da conta que o recebeu (add-chat-mail-attachments §9.1). */
  accessTokenSubs: Map<string, string>;
  codeSeq: number;
  denied: boolean;
  narrowScope: boolean;
  /** `google-other-account`: só a próxima troca de código devolve a outra conta. */
  otherAccountNext: boolean;
  newInvite: boolean;
  recurringInvite: boolean;
  badLink: boolean;
  /** `google-rate-limit`: quantas das próximas chamadas de API respondem 429. */
  rateLimitLeft: number;
  /** Gancho dos testes de integração: eventos extras por agenda. */
  extraEvents: MockCalendarEvent[];
  /** Caminho e query de cada chamada de API (/google/calendar, gmail, chat), na ordem. */
  requests: string[];
  /** `google-new-mail`: a mensagem 10 entra na INBOX. */
  newMail: boolean;
  /** Mensagens marcadas como lidas por `messages.modify`. */
  readMail: Set<string>;
  /** `google-api-disabled`: toda chamada à API do Gmail responde 403 `accessNotConfigured`. */
  gmailDisabled: boolean;
  /** `google-gmail-down`: toda chamada à API do Gmail perde a conexão (erro de rede). */
  gmailDown: boolean;
  /** Gancho dos testes de integração: quantas mensagens lidas extras, mais novas que as da lista, entram na INBOX. */
  bulkMail: number;
  /** `google-new-chat`: instante (ms) da mensagem nova do colega na DM; `null` sem o cenário. */
  newChatAt: number | null;
  /** Mensagens criadas por `spaces.messages.create`, por espaço. */
  chatCreated: { space: string; message: import('./chat-data').MockChatMessage }[];
  /** Instante (ms) do reset: as mensagens fixas do Chat têm idade relativa a ele, para não andarem com o relógio. */
  chatEpoch: number;
  /** Gancho dos testes de integração: espaços que somem da lista (e mensagens extras ficam em `chatCreated`). */
  chatHidden: Set<string>;
  /** `requestId` já usado em `messages.create` e o nome da mensagem criada (idempotência). */
  chatRequests: Map<string, string>;
  /** Envios de `messages.send`, na ordem. */
  sent: { raw: string; threadId: string | null; id: string; sub: string }[];
  /** `google-people-disabled` (G5): a People API responde 403 `SERVICE_DISABLED`. */
  peopleDisabled: boolean;
  /** `google-chat-empty` (G5): `spaces/dm-colega/messages` devolve lista vazia. */
  chatEmpty: boolean;
  /** `google-no-people-scope` (G5): só a próxima troca de código devolve os escopos sem os de `pessoas`. */
  noPeopleScopeNext: boolean;
  /** `google-remote-dm` (add-chat-search §7.3): instante (ms) da mensagem da DM `dm-remota`; `null` sem o cenário. */
  remoteDmAt: number | null;
  /** `google-chat-setup-reject`: `spaces:setup` responde 403. */
  chatSetupReject: boolean;
  /** `google-chat-find-down`: `spaces:findDirectMessage` responde 500. */
  chatFindDown: boolean;
  /** `google-no-conversas-scope`: só a próxima troca de código devolve os escopos sem os de `conversas`. */
  noConversasScopeNext: boolean;
  /** Estado de leitura do aluno por espaço (`spaces/<id>` para ms), add-chat-read-sync §7. */
  readStates: Map<string, number>;
  /** PATCHs de `spaceReadState` recebidos, com o `lastReadTime` como foi enviado. */
  readStateUpdates: { space: string; lastReadTime: string }[];
  /** `google-chat-readstate-down`: GET e PATCH de `spaceReadState` respondem 500. */
  readStateDown: boolean;
  /** `google-no-leitura-scope`: só a próxima troca de código devolve os escopos sem os de `leitura`. */
  noLeituraScopeNext: boolean;
  /** DMs criadas por `spaces:setup`, na ordem. */
  chatSetupSpaces: import('./chat-data').MockSpace[];
  /** `requestId` já usado em `spaces:setup` e o nome do espaço devolvido (idempotência). */
  chatSetupRequests: Map<string, string>;
  /** Cabeçalho `authorization` de cada GET em /google/photos/*, ou `null` sem ele (G5). */
  photoAuth: (string | null)[];
  /** Sessões de upload retomável do Chat, por `up-<n>` (add-chat-mail-attachments §9.1). */
  chatUploadSessions: Map<string, { space: string; filename: string; contentType: string; total: number; received: Uint8Array[]; sub: string }>;
  /** Uploads concluídos do Chat, por `resourceName`. */
  chatUploads: Map<string, { filename: string; contentType: string; bytes: Uint8Array; sub: string; uploadToken: string }>;
  /** `google-chat-upload-reject`: o próximo início de upload responde 400. */
  chatUploadRejectOnce: boolean;
  /** `google-gmail-send-reject`: o próximo envio do Gmail responde 400. */
  gmailSendRejectOnce: boolean;
  /** `google-mail-inline-image`: a mensagem 2 vem em HTML com uma imagem `cid:`. */
  mailInlineImage: boolean;
}

function createGoogleState(): MockGoogleState {
  return {
    codes: new Map(),
    refreshTokens: new Map(),
    accessTokens: new Set(),
    accessTokenSubs: new Map(),
    codeSeq: 0,
    denied: false,
    narrowScope: false,
    otherAccountNext: false,
    newInvite: false,
    recurringInvite: false,
    badLink: false,
    rateLimitLeft: 0,
    extraEvents: [],
    requests: [],
    newMail: false,
    readMail: new Set(),
    gmailDisabled: false,
    gmailDown: false,
    bulkMail: 0,
    newChatAt: null,
    chatCreated: [],
    chatHidden: new Set(),
    chatEpoch: Date.now(),
    chatRequests: new Map(),
    sent: [],
    peopleDisabled: false,
    chatEmpty: false,
    noPeopleScopeNext: false,
    remoteDmAt: null,
    chatSetupReject: false,
    chatFindDown: false,
    noConversasScopeNext: false,
    readStates: new Map(),
    readStateUpdates: [],
    readStateDown: false,
    noLeituraScopeNext: false,
    chatSetupSpaces: [],
    chatSetupRequests: new Map(),
    photoAuth: [],
    chatUploadSessions: new Map(),
    chatUploads: new Map(),
    chatUploadRejectOnce: false,
    gmailSendRejectOnce: false,
    mailInlineImage: false,
  };
}

/** Um push recebido pelo serviço fictício: só os cabeçalhos e o tamanho, nunca o corpo cifrado. */
export interface MockPushDelivery {
  id: string;
  ttl: string | null;
  urgency: string | null;
  topic: string | null;
  encoding: string | null;
  length: number;
}

/** Empréstimo do Meu Pergamum fictício; a devolução é relativa ao dia do relógio do mock. */
export interface MockPergamumLoan {
  codExemplar: string;
  codBibliotecaExemplar: string;
  descricao: string;
  tipoObra: string;
  descBiblioteca: string;
  /** Dias a partir de hoje (São Paulo, pelo relógio do mock). */
  dueInDays: number;
  qtdeRenovacoes: number;
  reservado: boolean;
}

export interface MockPergamumAccount {
  /** Refresh token válido agora (roda a cada uso; o anterior passa a dar 401). */
  refreshToken: string | null;
  accessTokens: Set<string>;
  seq: number;
  refreshDenied: boolean;
  /** Toda chamada a /pergamum/api/emprestimo/renovacao. */
  renewCalls: number;
  loans: MockPergamumLoan[];
}

/** Um amanhã renovável, um amanhã reservado e um daqui a 10 dias (design §16.7). Títulos fictícios. */
export function createPergamumAccount(): MockPergamumAccount {
  const loan = (cod: string, descricao: string, dueInDays: number, reservado: boolean): MockPergamumLoan => ({
    codExemplar: cod,
    codBibliotecaExemplar: '7',
    descricao,
    tipoObra: 'Livros',
    descBiblioteca: 'Biblioteca Fictícia do Campus',
    dueInDays,
    qtdeRenovacoes: 0,
    reservado,
  });
  return {
    refreshToken: null,
    accessTokens: new Set(),
    seq: 0,
    refreshDenied: false,
    renewCalls: 0,
    loans: [loan('900001', 'Livro Fictício de Algoritmos', 1, false), loan('900002', 'Livro Fictício de Redes', 1, true), loan('900003', 'Livro Fictício de Cálculo', 10, false)],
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
    moodleDeniedCourses: new Set(),
    moodleRejectNextAjaxKeepSession: false,
    moodle502NextAjax: false,
    guriExpireNextPage: false,
    slow: false,
    moodle: { newActivity: false, feedback: false, hiddenEvents: new Set(), removedCms: new Set(), bulkAssigns: 0, submittedCms: new Set(), extraEvents: [], boardCourse: createBoardCourse() },
    guri: { extraFaltas: new Map(), currentTermOverride: null, reportPosts: [] },
    submission: { files: new Map(), status: new Map(), drafts: new Map() },
    google: createGoogleState(),
    pergamumFailure: null,
    pergamumSlow: false,
    pergamumRequests: [],
    pergamumAccount: createPergamumAccount(),
    push: { received: [], gone: false },
    counters: {
      moodleLoginPosts: 0,
      guriLoginPosts: 0,
      moodleLogouts: 0,
      guriLogouts: 0,
      ruMenuRequests: 0,
      writes: 0,
      uploads: 0,
      draftDeletes: 0,
      saves: 0,
      confirmSubmits: 0,
      lastDeleted: null,
      lastSaveStatement: null,
      googleTokenCalls: 0,
      googleRevokes: 0,
      gmailModifyCalls: 0,
      gmailSendCalls: 0,
      gmailAttachmentCalls: 0,
      chatCreateCalls: 0,
      chatSetupCalls: 0,
      photoCalls: 0,
      chatUploadStarts: 0,
      chatUploadChunks: 0,
      chatMediaCalls: 0,
      moodleRequests: 0,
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
  state.moodleRejectNextAjaxKeepSession = false;
  state.moodle502NextAjax = false;
  state.guriExpireNextPage = false;
  state.pergamumFailure = null;
  state.pergamumAccount.refreshDenied = false;
  state.push.gone = false;
  state.moodle.boardCourse.emptyState = false;
  state.moodle.boardCourse.overviewBroken = false;
  const board = state.moodle.boardCourse;
  const assign = (cmid: number) => board.assigns.find((a) => a.cmid === cmid)!;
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
    case 'google-denied':
      state.google.denied = true;
      break;
    case 'google-revoked':
      // Revoga tudo que já foi emitido: refresh responde invalid_grant e a API responde 401.
      // Uma conexão feita depois do cenário recebe tokens novos, que valem.
      state.google.refreshTokens.clear();
      state.google.accessTokens.clear();
      state.google.accessTokenSubs.clear();
      break;
    case 'google-narrow-scope':
      state.google.narrowScope = true;
      break;
    case 'google-other-account':
      state.google.otherAccountNext = true;
      break;
    case 'google-new-invite':
      state.google.newInvite = true;
      break;
    case 'google-recurring-invite':
      state.google.recurringInvite = true;
      break;
    case 'google-bad-link':
      state.google.badLink = true;
      break;
    case 'google-rate-limit':
      state.google.rateLimitLeft = 2;
      break;
    case 'google-new-mail':
      state.google.newMail = true;
      break;
    case 'google-api-disabled':
      state.google.gmailDisabled = true;
      break;
    case 'google-gmail-down':
      state.google.gmailDown = true;
      break;
    case 'google-new-chat':
      state.google.newChatAt = state.clockNow ?? Date.now();
      break;
    case 'google-people-disabled':
      state.google.peopleDisabled = true;
      break;
    case 'google-chat-empty':
      state.google.chatEmpty = true;
      break;
    case 'google-no-people-scope':
      state.google.noPeopleScopeNext = true;
      break;
    case 'google-remote-dm':
      state.google.remoteDmAt = state.clockNow ?? Date.now();
      break;
    case 'google-chat-setup-reject':
      state.google.chatSetupReject = true;
      break;
    case 'google-chat-find-down':
      state.google.chatFindDown = true;
      break;
    case 'google-no-conversas-scope':
      state.google.noConversasScopeNext = true;
      break;
    case 'google-chat-read-elsewhere':
      // Lido no Google Chat oficial até a mensagem mais nova de cada espaço (add-chat-read-sync §7).
      for (const s of currentSpaces(state)) {
        if (s.messages.length > 0) state.google.readStates.set(s.name, Math.max(...s.messages.map((m) => messageMs(state, m))));
      }
      break;
    case 'google-chat-readstate-down':
      state.google.readStateDown = true;
      break;
    case 'google-no-leitura-scope':
      state.google.noLeituraScopeNext = true;
      break;
    case 'pergamum-down':
      state.pergamumFailure = 'down';
      break;
    case 'pergamum-maintenance':
      state.pergamumFailure = 'maintenance';
      break;
    case 'pergamum-broken':
      state.pergamumFailure = 'broken';
      break;
    case 'push-gone':
      state.push.gone = true;
      break;
    case 'pergamum-refresh-denied':
      state.pergamumAccount.refreshDenied = true;
      break;
    case 'pergamum-slow':
      state.pergamumSlow = true;
      break;
    case 'moodle-ajax-reject-once':
      state.moodleRejectNextAjaxKeepSession = true;
      break;
    case 'moodle-ajax-502-once':
      state.moodle502NextAjax = true;
      break;
    case 'google-chat-upload-reject':
      state.google.chatUploadRejectOnce = true;
      break;
    case 'google-gmail-send-reject':
      state.google.gmailSendRejectOnce = true;
      break;
    case 'google-mail-inline-image':
      state.google.mailInlineImage = true;
      break;
    case 'board-remove':
      board.removed.add(BOARD_REMOVE_CMID);
      break;
    case 'board-hide':
      board.hidden.add(BOARD_HIDE_CMID);
      break;
    case 'board-restore':
      board.removed.clear();
      board.hidden.clear();
      break;
    case 'board-empty-state':
      board.emptyState = true;
      break;
    case 'board-submit':
      // Uma no prazo e uma vencida (entregue com atraso).
      Object.assign(assign(BOARD_SUBMIT_CMID), { submitted: true, late: false });
      Object.assign(assign(BOARD_LATE_SUBMIT_CMID), { submitted: true, late: true });
      break;
    case 'board-reopen':
      // Desfaz as entregas: a de prazo vencido e a que `board-submit` fez no prazo.
      for (const cmid of [BOARD_REOPEN_CMID, BOARD_SUBMIT_CMID]) Object.assign(assign(cmid), { submitted: false, late: false, accepts: true });
      break;
    case 'board-due-moved':
      assign(BOARD_DUE_MOVED_CMID).dueOffset = 7 * 86400;
      break;
    case 'board-grade':
      assign(BOARD_GRADE_CMID).grade = '9,00';
      break;
    case 'board-overview-broken':
      board.overviewBroken = true;
      break;
    case 'board-next-term':
      state.guri.currentTermOverride = renderCurrentTerm(2027, '101');
      break;
    case 'guri-schedule-broken':
      state.guri.currentTermOverride = currentTermHtml().replace(
        '<header class="mh_cabecalho_dia">Segunda-feira</header>',
        '<header class="mh_cabecalho_dia">Segunda</header>',
      );
      break;
    default:
      break;
  }
}
