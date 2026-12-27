// Servidor que imita o Moodle e o GURI da Unipampa com dados 100% fictícios (design.md §9).
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import {
  actionEventsData,
  assignViewHtml,
  courseOverviewHtml,
  courseStateData,
  coursesData,
  popupNotificationsData,
  quizIndexHtml,
  quizViewHtml,
  updatesSinceData,
} from './moodle-data';
import {
  confirmSubmitHtml,
  editSubmissionHtml,
  handleAssignPost,
  handleDraftDelete,
  handleUpload,
  submissionConfig,
  SUBMISSION_CMID,
} from './submission-data';
import {
  calendarEvents,
  CALENDARS,
  listEvents,
  MOCK_ACCOUNT,
  NARROW_SCOPES,
  normalizeScope,
  OTHER_ACCOUNT,
  PEOPLE_SCOPES,
  CONVERSAS_SCOPES,
  LEITURA_SCOPES,
  directoryPerson,
  directoryResource,
  personResource,
  photoResponse,
  unsignedIdToken,
} from './google-data';
import {
  currentSpaces,
  listMessages,
  membershipResource,
  messageMs,
  messageResource as chatMessageResource,
  MOCK_CHAT_MEDIA,
  MOCK_PIXEL_PNG_BASE64,
  SELF_USER,
  spaceMembers,
  spaceResource,
} from './chat-data';
import { inboxMails, inlineImageMail, isUnread, messageResource, MOCK_ATTACHMENTS, parseSentRaw } from './gmail-data';
import { currentTermHtml, diaryHtml, diaryListHtml, hoursHtml, isGuriReport, reportHtml, ruMenuHtml } from './guri-data';
import {
  PERGAMUM_NOT_FOUND_MESSAGE,
  pergamumBibliography,
  pergamumCopies,
  searchPergamumCatalog,
} from './pergamum-data';
import {
  applyScenario,
  COURSE_STUDENTS,
  createState,
  isScenario,
  isTestStudent,
  resetState,
  TEST_STUDENT,
  type MockState,
} from './scenarios';

const fixturesDir = fileURLToPath(new URL('../fixtures/', import.meta.url));
const fixture = (path: string) => readFileSync(fixturesDir + path, 'utf8');
const fill = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''));
const token = () => randomBytes(16).toString('hex');
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

function latin1(c: Context, html: string, status: 200 | 404 = 200) {
  return c.body(new Uint8Array(Buffer.from(html, 'latin1')), status, { 'content-type': 'text/html; charset=ISO-8859-1' });
}

function ajaxError(errorcode: string) {
  return [{ error: true, exception: { message: errorcode, errorcode, link: '', moreinfourl: '' } }];
}

export function createMockApp(state: MockState = createState()) {
  const app = new Hono();
  const origin = (c: Context) => new URL(c.req.url).origin;
  /** `sub` da conta dona do access token do Bearer (add-chat-mail-attachments §9.1), ou `''`. */
  const subOf = (c: Context) => state.google.accessTokenSubs.get((c.req.header('authorization') ?? '').replace(/^Bearer /, '')) ?? '';
  const wwwroot = (c: Context) => `${origin(c)}/moodle`;
  const guriBase = (c: Context) => `${origin(c)}/guri/`;

  // `slow`: atrasa toda resposta fora das rotas de controle (/__*).
  app.use('*', async (c, next) => {
    if (state.slow && !c.req.path.startsWith('/__')) await new Promise((r) => setTimeout(r, 1500));
    await next();
  });

  // ---------- controle ----------
  app.post('/__scenario', async (c) => {
    const body = await c.req.json<{ name?: unknown }>().catch(() => ({ name: undefined }));
    if (!isScenario(body.name)) return c.json({ error: 'unknown_scenario' }, 400);
    applyScenario(state, body.name);
    return c.json({ scenario: state.scenario });
  });
  app.post('/__reset', (c) => {
    resetState(state);
    return c.json({ scenario: state.scenario });
  });
  app.post('/__clock', async (c) => {
    const body = await c.req.json<{ now?: unknown }>().catch(() => ({ now: undefined }));
    const now = typeof body.now === 'string' || typeof body.now === 'number' ? new Date(body.now).getTime() : NaN;
    if (Number.isNaN(now)) return c.json({ error: 'invalid_now' }, 400);
    state.clockNow = now;
    return c.json({ now: new Date(now).toISOString() });
  });
  app.get('/__state', (c) =>
    c.json({
      scenario: state.scenario,
      counters: state.counters,
      // caminhos das chamadas de API do Google (inclusive as que falharam), para os E2E contarem tentativas
      googleRequests: state.google.requests,
      // envios do Gmail já decodificados, para o E2E conferir os campos do `raw` (G3)
      gmailSent: state.google.sent.map((s) => ({ id: s.id, threadId: s.threadId, ...parseSentRaw(s.raw) })),
      // chamadas recebidas em /pergamum/* (add-library §7)
      pergamumRequests: state.pergamumRequests,
      // PATCHs de spaceReadState com o lastReadTime enviado (add-chat-read-sync §7)
      readStateUpdates: state.google.readStateUpdates,
    }),
  );
  // axe-core para a auditoria de acessibilidade do E2E (design.md §10.1)
  app.get('/__axe.js', (c) => c.body(readFileSync(axePath, 'utf8'), 200, { 'content-type': 'application/javascript; charset=utf-8' }));

  // ---------- Moodle ----------
  // Fase 4: todo POST em /moodle/* conta como escrita, exceto o login (inclusive caminho desconhecido).
  app.use('/moodle/*', async (c, next) => {
    state.counters.moodleRequests++;
    if (c.req.method === 'POST' && c.req.path !== '/moodle/login/index.php') state.counters.writes++;
    await next();
  });
  const moodleSession = (c: Context) => {
    const id = getCookie(c, 'MoodleSession');
    return id ? { id, s: state.moodleSessions.get(id) } : undefined;
  };

  app.get('/moodle/login/index.php', (c) => {
    const current = moodleSession(c);
    if (current?.s?.authenticated) return c.redirect(`${wwwroot(c)}/`, 303);
    const id = current?.s ? current.id : token();
    const logintoken = token();
    state.moodleSessions.set(id, { sesskey: token().slice(0, 10), authenticated: false, logintoken });
    setCookie(c, 'MoodleSession', id, { path: '/moodle/', httpOnly: true });
    const error = c.req.query('errorcode') ? fixture('moodle/login-error.html') : '';
    return c.html(fill(fixture('moodle/login.html'), { wwwroot: wwwroot(c), logintoken, error }));
  });

  app.post('/moodle/login/index.php', async (c) => {
    state.counters.moodleLoginPosts++;
    if (state.scenario === 'moodle-down') return c.text('Service Unavailable', 503);
    const form = await c.req.parseBody();
    const current = moodleSession(c);
    if (state.scenario === 'login-unexpected') {
      return c.html('<!DOCTYPE html><html><head><title>Aviso</title></head><body><h2>Site em manutenção</h2></body></html>');
    }
    const ok =
      state.scenario !== 'invalid-credentials' &&
      current?.s !== undefined &&
      form.logintoken === current.s.logintoken &&
      isTestStudent(form.username, form.password);
    if (!ok) return c.redirect(`${wwwroot(c)}/login/index.php?errorcode=3`, 303);
    state.moodleSessions.delete(current.id);
    const id = token();
    state.moodleSessions.set(id, { sesskey: token().slice(0, 10), authenticated: true, logintoken: '' });
    setCookie(c, 'MoodleSession', id, { path: '/moodle/', httpOnly: true });
    return c.redirect(`${wwwroot(c)}/`, 303);
  });

  const requireMoodle = (c: Context) => {
    const current = moodleSession(c);
    return current?.s?.authenticated ? current.s : undefined;
  };

  const dashboard = (c: Context) => {
    const s = requireMoodle(c);
    if (!s) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    return c.html(fill(fixture('moodle/dashboard.html'), { wwwroot: wwwroot(c), sesskey: s.sesskey, userid: TEST_STUDENT.moodleUserId }));
  };

  app.get('/moodle/', dashboard);
  app.get('/moodle/my/', dashboard);

  app.get('/moodle/login/logout.php', (c) => {
    state.counters.moodleLogouts++;
    const current = moodleSession(c);
    if (current?.s && c.req.query('sesskey') === current.s.sesskey) {
      state.moodleSessions.delete(current.id);
    }
    return c.redirect(`${wwwroot(c)}/`, 303);
  });

  app.get('/moodle/user/profile.php', (c) => {
    if (!requireMoodle(c)) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    return c.html(fixture('moodle/profile.html'));
  });

  app.get('/moodle/mod/assign/view.php', (c) => {
    const s = requireMoodle(c);
    if (!s) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    const cmid = Number(c.req.query('id'));
    const html = assignViewHtml(state, cmid, wwwroot(c));
    if (html === null) return c.html('<h1>Módulo de curso incorreto</h1>', 404);
    const action = c.req.query('action');
    // Fase 4 (§12): formulário de edição e confirmação do envio para avaliação. Só leitura.
    if (action === 'editsubmission') return c.html(editSubmissionHtml(state, wwwroot(c), s.sesskey, cmid, []));
    if (action === 'submit' && submissionConfig(state) && cmid === SUBMISSION_CMID) {
      return c.html(confirmSubmitHtml(state, wwwroot(c), s.sesskey, cmid));
    }
    return c.html(html);
  });

  // ---------- Moodle: quadro de tarefas (add-task-board §9.1), só leitura ----------
  const courseIdParam = (c: Context) => {
    const id = Number(c.req.query('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  };
  // Como no Moodle 4.5/5.x: o índice de tarefas redireciona para a visão geral da cadeira.
  app.get('/moodle/mod/assign/index.php', (c) => {
    if (!requireMoodle(c)) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    const id = courseIdParam(c);
    if (id === null) return c.html('<h1>Curso inválido</h1>', 404);
    return c.redirect(`${wwwroot(c)}/course/overview.php?id=${id}&expand[]=mod_assign`, 303);
  });
  app.get('/moodle/course/overview.php', (c) => {
    if (!requireMoodle(c)) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    const id = courseIdParam(c);
    if (id === null) return c.html('<h1>Curso inválido</h1>', 404);
    return c.html(courseOverviewHtml(state, id, wwwroot(c)));
  });
  app.get('/moodle/mod/quiz/index.php', (c) => {
    if (!requireMoodle(c)) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    const id = courseIdParam(c);
    if (id === null) return c.html('<h1>Curso inválido</h1>', 404);
    return c.html(quizIndexHtml(state, id));
  });
  app.get('/moodle/mod/quiz/view.php', (c) => {
    if (!requireMoodle(c)) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    const html = quizViewHtml(state, Number(c.req.query('id')), wwwroot(c));
    return html === null ? c.html('<h1>Módulo de curso incorreto</h1>', 404) : c.html(html);
  });

  // ---------- Moodle: escrita da Fase 4, só nos cenários submission* ----------
  app.post('/moodle/mod/assign/view.php', async (c) => {
    const s = requireMoodle(c);
    if (!s) return c.redirect(`${wwwroot(c)}/login/index.php`, 303);
    const form = await c.req.parseBody();
    const cmid = Number(form.id);
    const result = handleAssignPost(state, form, s.sesskey, {
      edit: () => editSubmissionHtml(state, wwwroot(c), s.sesskey, cmid, []),
      confirm: () => confirmSubmitHtml(state, wwwroot(c), s.sesskey, cmid),
    });
    if (result === 'redirect') return c.redirect(`${wwwroot(c)}/mod/assign/view.php?id=${cmid}`, 303);
    if ('html' in result) return c.html(result.html);
    return c.html('<h1>Requisição inválida</h1>', 400);
  });

  app.post('/moodle/repository/repository_ajax.php', async (c) => {
    const s = requireMoodle(c);
    if (!s || c.req.query('action') !== 'upload') return c.json({ error: 'Requisição inválida.' });
    return c.json(handleUpload(state, await c.req.parseBody(), s.sesskey, wwwroot(c)));
  });

  app.post('/moodle/repository/draftfiles_ajax.php', async (c) => {
    const s = requireMoodle(c);
    if (!s || c.req.query('action') !== 'delete') return c.json({ error: 'Requisição inválida.' });
    return c.json(handleDraftDelete(state, await c.req.parseBody(), s.sesskey));
  });

  app.post('/moodle/lib/ajax/service.php', async (c) => {
    const current = moodleSession(c);
    if (state.moodle502NextAjax) {
      state.moodle502NextAjax = false;
      return c.html('<html><body>Bad Gateway</body></html>', 502);
    }
    if (state.moodleRejectNextAjaxKeepSession) {
      state.moodleRejectNextAjaxKeepSession = false;
      return c.json(ajaxError('servicerequireslogin'));
    }
    if (state.moodleExpireNextAjax) {
      state.moodleExpireNextAjax = false;
      if (current) state.moodleSessions.delete(current.id);
      return c.json(ajaxError('servicerequireslogin'));
    }
    if (!current?.s?.authenticated) return c.json(ajaxError('servicerequireslogin'));
    if (c.req.query('sesskey') !== current.s.sesskey) return c.json(ajaxError('invalidsesskey'));
    const calls = await c.req
      .json<{ index: number; methodname: string; args?: Record<string, unknown> }[]>()
      .catch(() => []);
    const root = wwwroot(c);
    return c.json(
      calls.map((call) => {
        const args = call.args ?? {};
        switch (call.methodname) {
          case 'core_course_get_enrolled_courses_by_timeline_classification':
            return { error: false, data: coursesData(root) };
          case 'core_calendar_get_action_events_by_timesort':
            return {
              error: false,
              data: actionEventsData(state, root, {
                timesortfrom: typeof args.timesortfrom === 'number' ? args.timesortfrom : undefined,
                limitnum: typeof args.limitnum === 'number' ? args.limitnum : undefined,
              }),
            };
          case 'message_popup_get_popup_notifications':
            return { error: false, data: popupNotificationsData(state, root) };
          case 'core_courseformat_get_state': {
            if (state.moodleDeniedCourses.has(Number(args.courseid))) return ajaxError('requireloginerror')[0];
            const data = courseStateData(state, root, Number(args.courseid));
            return data === null ? ajaxError('invalidrecord')[0] : { error: false, data };
          }
          case 'core_course_get_updates_since':
            if (state.moodleDeniedCourses.has(Number(args.courseid))) return ajaxError('requireloginerror')[0];
            return { error: false, data: updatesSinceData(state, Number(args.courseid)) };
          default:
            return ajaxError('servicenotavailable')[0];
        }
      }),
    );
  });

  // ---------- GURI ----------
  /** Curso do aluno fictício pela matrícula (design §7.1 de add-multi-course-curricula). */
  const courseOf = (m: string) => COURSE_STUDENTS.find((x) => x.username === m)?.course ?? null;
  const guriSession = (c: Context) => {
    let id = getCookie(c, 'PHPSESSID');
    if (!id) {
      id = token();
      setCookie(c, 'PHPSESSID', id, { path: '/' });
    }
    let s = state.guriSessions.get(id);
    if (!s) {
      s = { authenticated: false, username: null };
      state.guriSessions.set(id, s);
    }
    return s;
  };

  app.get('/guri/', (c) => {
    guriSession(c);
    return latin1(c, fixture('guri/login.html'));
  });

  app.get('/guri/ptl/sistema/showLoginAluno', (c) => {
    guriSession(c);
    return latin1(c, fixture('guri/login.html'));
  });

  app.get('/guri/ptl/sistema/logout', (c) => {
    state.counters.guriLogouts++;
    const s = guriSession(c);
    s.authenticated = false;
    return c.redirect(`${guriBase(c)}ptl/sistema/showLoginAluno`, 302);
  });

  app.get('/guri/run/publico/', (c) => {
    state.counters.ruMenuRequests++;
    return latin1(c, ruMenuHtml(state.clockNow ?? Date.now()));
  });

  app.post('/guri/ptl/sistema/login', async (c) => {
    state.counters.guriLoginPosts++;
    if (state.scenario === 'guri-down') return c.text('Service Unavailable', 503);
    const s = guriSession(c);
    const form = await c.req.parseBody();
    if (state.scenario === 'captcha') {
      return latin1(c, 'É necessário informar o captcha para continuar.');
    }
    const ok =
      state.scenario !== 'invalid-credentials' &&
      isTestStudent(form.login, form.senha);
    if (!ok) return latin1(c, 'Usuário ou senha inválidos.');
    s.authenticated = true;
    s.username = typeof form.login === 'string' ? form.login : null;
    return latin1(c, `Location:${guriBase(c)}pta/painel`);
  });

  app.get('/guri/ptl/sistema/mensagemNaoLogado/*', (c) => latin1(c, fill(fixture('guri/nao-logado.html'), { base: guriBase(c) })));

  app.use('/guri/pta/*', async (c: Context, next) => {
    const s = guriSession(c);
    if (state.guriExpireNextPage) {
      state.guriExpireNextPage = false;
      s.authenticated = false;
    }
    if (!s.authenticated) return c.redirect(`${guriBase(c)}ptl/sistema/mensagemNaoLogado/normal`, 302);
    if (state.scenario === 'guri-maintenance') {
      return latin1(c, '<!DOCTYPE html><html><head><title>Sistema em manutenção</title></head><body><h1>Sistema em manutenção</h1><p>Voltamos em breve.</p></body></html>');
    }
    await next();
  });

  app.get('/guri/pta/painel', (c) => latin1(c, fill(fixture('guri/painel.html'), { base: guriBase(c) })));
  app.get('/guri/pta/painel/meusHorarios/', (c) => latin1(c, state.guri.currentTermOverride ?? currentTermHtml(state.clockNow ?? Date.now())));
  app.get('/guri/pta/diario/', (c) => latin1(c, diaryListHtml(guriBase(c))));
  app.get('/guri/pta/diario/visualizar/:id', (c) => {
    const html = diaryHtml(state, guriBase(c), Number(c.req.param('id')));
    return html === null ? latin1(c, '<h3>Plano não encontrado</h3>', 404) : latin1(c, html);
  });
  app.get('/guri/pta/aproveitamento', (c) => latin1(c, hoursHtml(state.scenario === 'guri-unknown-labels')));

  // Relatórios (design §11 de add-academic-record): o POST só devolve o JSON com o redirect.
  app.post('/guri/pta/relatorios/geraRelatorio', async (c) => {
    const s = guriSession(c);
    const form = await c.req.parseBody({ all: true });
    const field = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(String);
    state.guri.reportPosts.push({
      multipart: (c.req.header('content-type') ?? '').startsWith('multipart/form-data'),
      hdnRelatorio: field(form.hdnRelatorio).join(','),
      chkIntegral: field(form['chkIntegral[]']),
    });
    const n = Number(form.hdnRelatorio);
    if (!isGuriReport(n)) return latin1(c, '<h3>Relatório inválido</h3>', 404);
    const base = state.scenario === 'guri-report-bad-redirect' ? 'https://outro-host.invalid/guri/' : guriBase(c);
    const redirect = `${base}pta/relatorios/visualizaRelatorio/${n}/${s.username ?? TEST_STUDENT.username}/123`;
    return c.body(new Uint8Array(Buffer.from(JSON.stringify({ ocorrencia: 'Redirecionando', redirect }), 'latin1')), 200, {
      'content-type': 'application/json; charset=ISO-8859-1',
    });
  });
  app.get('/guri/pta/relatorios/visualizaRelatorio/:n/:m/:x', (c) => {
    const n = Number(c.req.param('n'));
    if (!isGuriReport(n)) return latin1(c, '<h3>Relatório inválido</h3>', 404);
    return latin1(
      c,
      reportHtml(
        n,
        state.scenario === 'guri-report-broken',
        courseOf(c.req.param('m')),
        state.scenario === 'guri-unknown-labels',
      ),
    );
  });

  // ---------- Google (design §9 da change add-google-workspace-integration) ----------
  app.get('/google/oauth/auth', (c) => {
    const q = c.req.query();
    const redirect = q.redirect_uri ?? '';
    const okRedirect = /^https?:\/\/[^/]+\/api\/google\/callback$/.test(redirect);
    if (!q.client_id || !okRedirect || !q.code_challenge || q.code_challenge_method !== 'S256' || !q.state) {
      return c.text('invalid_request', 400);
    }
    const stateParam = encodeURIComponent(q.state);
    if (state.google.denied) return c.redirect(`${redirect}?error=access_denied&state=${stateParam}`, 302);
    const code = `mock-code-${++state.google.codeSeq}`;
    state.google.codes.set(code, { clientId: q.client_id, redirectUri: redirect, challenge: q.code_challenge, scopes: (q.scope ?? '').split(' ').filter(Boolean) });
    return c.redirect(`${redirect}?code=${code}&state=${stateParam}`, 302);
  });

  app.post('/google/oauth/token', async (c) => {
    state.counters.googleTokenCalls++;
    const form = await c.req.parseBody();
    const str = (k: string) => {
      const v = form[k];
      return typeof v === 'string' ? v : '';
    };
    const invalidGrant = () => c.json({ error: 'invalid_grant', error_description: 'Bad Request' }, 400);
    if (str('grant_type') === 'authorization_code') {
      const entry = state.google.codes.get(str('code'));
      if (!entry) return invalidGrant();
      state.google.codes.delete(str('code'));
      const challenge = createHash('sha256').update(str('code_verifier')).digest('base64url');
      if (challenge !== entry.challenge || str('client_id') !== entry.clientId || str('redirect_uri') !== entry.redirectUri) return invalidGrant();
      const account = state.google.otherAccountNext ? OTHER_ACCOUNT : MOCK_ACCOUNT;
      state.google.otherAccountNext = false;
      let scopes = state.google.narrowScope ? [...NARROW_SCOPES] : entry.scopes.map(normalizeScope);
      // google-no-people-scope (G5): uma conexão anterior à G5, sem os escopos de `pessoas`.
      if (state.google.noPeopleScopeNext) scopes = scopes.filter((s) => !(PEOPLE_SCOPES as readonly string[]).includes(s));
      state.google.noPeopleScopeNext = false;
      // google-no-conversas-scope (add-chat-search §7.3): uma conexão anterior ao bloco `conversas`.
      if (state.google.noConversasScopeNext) scopes = scopes.filter((s) => !(CONVERSAS_SCOPES as readonly string[]).includes(s));
      state.google.noConversasScopeNext = false;
      // google-no-leitura-scope (add-chat-read-sync §7): uma conexão anterior ao bloco `leitura`.
      if (state.google.noLeituraScopeNext) scopes = scopes.filter((s) => !(LEITURA_SCOPES as readonly string[]).includes(s));
      state.google.noLeituraScopeNext = false;
      const refresh = `mock-refresh-${token()}`;
      const access = `mock-access-${token()}`;
      state.google.refreshTokens.set(refresh, { clientId: entry.clientId, scopes, sub: account.sub });
      state.google.accessTokens.add(access);
      state.google.accessTokenSubs.set(access, account.sub);
      const iat = Math.floor(Date.now() / 1000);
      return c.json({
        access_token: access,
        expires_in: 3600,
        refresh_token: refresh,
        scope: scopes.join(' '),
        token_type: 'Bearer',
        id_token: unsignedIdToken({ iss: 'https://accounts.google.com', aud: entry.clientId, iat, exp: iat + 3600, email_verified: true, ...account }),
      });
    }
    if (str('grant_type') === 'refresh_token') {
      const entry = state.google.refreshTokens.get(str('refresh_token'));
      if (!entry || entry.clientId !== str('client_id')) return invalidGrant();
      const access = `mock-access-${token()}`;
      state.google.accessTokens.add(access);
      state.google.accessTokenSubs.set(access, entry.sub);
      return c.json({ access_token: access, expires_in: 3600, scope: entry.scopes.join(' '), token_type: 'Bearer' });
    }
    return c.json({ error: 'unsupported_grant_type' }, 400);
  });

  app.post('/google/oauth/revoke', async (c) => {
    state.counters.googleRevokes++;
    const form = await c.req.parseBody();
    if (typeof form.token === 'string') state.google.refreshTokens.delete(form.token);
    return c.body(null, 200);
  });

  // Toda rota de API: Bearer emitido pelo mock, registro da chamada e o cenário google-rate-limit.
  for (const service of ['calendar', 'gmail', 'chat', 'people']) {
    app.use(`/google/${service}/*`, async (c, next) => {
      const url = new URL(c.req.url);
      state.google.requests.push(url.pathname + url.search);
      const auth = c.req.header('authorization') ?? '';
      if (!auth.startsWith('Bearer ') || !state.google.accessTokens.has(auth.slice(7))) {
        return c.json({ error: { code: 401, status: 'UNAUTHENTICATED', message: 'Request had invalid authentication credentials.' } }, 401);
      }
      if (state.google.rateLimitLeft > 0) {
        state.google.rateLimitLeft--;
        return c.json({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', errors: [{ reason: 'rateLimitExceeded' }] } }, 429);
      }
      if (service === 'gmail' && state.google.gmailDown) {
        // google-gmail-down: a conexão cai sem resposta (erro de rede para o cliente).
        (c.env as { incoming: IncomingMessage }).incoming.socket.destroy();
        return c.body(null, 503);
      }
      if (service === 'people' && state.google.peopleDisabled) {
        return c.json(
          {
            error: {
              code: 403,
              message: 'People API has not been used in project 000000000000 before or it is disabled.',
              status: 'PERMISSION_DENIED',
              details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'SERVICE_DISABLED', domain: 'googleapis.com' }],
            },
          },
          403,
        );
      }
      if (service === 'gmail' && state.google.gmailDisabled) {
        return c.json(
          {
            error: {
              code: 403,
              message: 'Gmail API has not been used in project 000000000000 before or it is disabled.',
              errors: [{ message: 'Access Not Configured.', domain: 'usageLimits', reason: 'accessNotConfigured' }],
              status: 'PERMISSION_DENIED',
            },
          },
          403,
        );
      }
      await next();
    });
  }

  // Gmail (design §9): list com labelIds, get metadata/full, modify e send.
  app.get('/google/gmail/v1/users/me/messages', (c) => {
    const labels = c.req.queries('labelIds') ?? [];
    const max = Math.min(Math.max(Number(c.req.query('maxResults') ?? '100') || 100, 1), 500);
    const list = inboxMails(state)
      .filter((m) => (!labels.includes('UNREAD') || isUnread(state, m)) && labels.every((l) => l === 'INBOX' || l === 'UNREAD'))
      .slice(0, max)
      .map((m) => ({ id: m.id, threadId: m.threadId }));
    return c.json(list.length > 0 ? { messages: list, resultSizeEstimate: list.length } : { resultSizeEstimate: 0 });
  });

  app.get('/google/gmail/v1/users/me/messages/:id/attachments/:aid', (c) => {
    const m = inboxMails(state).find((x) => x.id === c.req.param('id'));
    const bytes = m ? MOCK_ATTACHMENTS[c.req.param('aid')] : undefined;
    if (!bytes) return c.json({ error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } }, 404);
    state.counters.gmailAttachmentCalls++;
    return c.json({ size: bytes.length, data: Buffer.from(bytes).toString('base64url') });
  });

  app.get('/google/gmail/v1/users/me/messages/:id', (c) => {
    const m = inboxMails(state).find((x) => x.id === c.req.param('id'));
    if (!m) return c.json({ error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } }, 404);
    const format = c.req.query('format') ?? 'full';
    // google-mail-inline-image (add-chat-mail-attachments §9.2): só o format=full da mensagem 2 muda.
    const mail = state.google.mailInlineImage && m.n === 2 && format !== 'metadata' ? inlineImageMail(m, Buffer.from(MOCK_PIXEL_PNG_BASE64, 'base64')) : m;
    return c.json(messageResource(state, mail, format, c.req.queries('metadataHeaders') ?? []));
  });

  // DMs (add-chat-search §7.2): a DM de `currentSpaces` cujos participantes incluem `member`.
  const directMessageWith = (member: string) =>
    currentSpaces(state).find((s) => s.spaceType === 'DIRECT_MESSAGE' && spaceMembers(s).some((m) => m.name === member));

  // `spaces:findDirectMessage` (add-chat-search §7.2), antes das rotas `spaces/:id`.
  app.get('/google/chat/v1/*', async (c, next) => {
    if (c.req.path !== '/google/chat/v1/spaces:findDirectMessage') return next();
    if (state.google.chatFindDown) return c.json({ error: { code: 500, message: 'Internal error', status: 'INTERNAL' } }, 500);
    const name = c.req.query('name') ?? '';
    if (!/^users\/\d+$/.test(name)) return c.json({ error: { code: 400, message: 'Invalid user name.', status: 'INVALID_ARGUMENT' } }, 400);
    const dm = directMessageWith(name);
    if (!dm) return c.json({ error: { code: 404, message: 'Direct message not found.', status: 'NOT_FOUND' } }, 404);
    return c.json(spaceResource(state, dm));
  });

  // `spaces:setup` (add-chat-search §7.2): só DM com uma pessoa, idempotente por `requestId`.
  app.post('/google/chat/v1/*', async (c, next) => {
    if (c.req.path !== '/google/chat/v1/spaces:setup') return next();
    state.counters.chatSetupCalls++;
    if (state.google.chatSetupReject) return c.json({ error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } }, 403);
    const invalid = () => c.json({ error: { code: 400, message: 'Invalid space setup.', status: 'INVALID_ARGUMENT' } }, 400);
    const body = (await c.req.json().catch(() => null)) as {
      space?: { spaceType?: unknown };
      requestId?: unknown;
      memberships?: { member?: { name?: unknown; type?: unknown } }[];
    } | null;
    const member = Array.isArray(body?.memberships) && body.memberships.length === 1 ? body.memberships[0]?.member : undefined;
    if (body?.space?.spaceType !== 'DIRECT_MESSAGE' || typeof member?.name !== 'string' || !/^users\/\d+$/.test(member.name) || member.type !== 'HUMAN') {
      return invalid();
    }
    const memberName = member.name;
    const existing = directMessageWith(memberName);
    if (existing) return c.json(spaceResource(state, existing));
    const requestId = typeof body.requestId === 'string' ? body.requestId : '';
    const seen = requestId ? state.google.chatSetupRequests.get(requestId) : undefined;
    const again = seen ? currentSpaces(state).find((s) => s.name === seen) : undefined;
    if (again) return c.json(spaceResource(state, again));
    const person = directoryPerson(`people/${memberName.slice('users/'.length)}`);
    if (!person) return c.json({ error: { code: 404, message: 'User not found.', status: 'NOT_FOUND' } }, 404);
    const space = {
      name: `spaces/dm-criada-${state.google.chatSetupSpaces.length + 1}`,
      spaceType: 'DIRECT_MESSAGE' as const,
      displayName: '',
      members: [
        { name: SELF_USER, displayName: 'Aluno Teste', type: 'HUMAN' as const },
        { name: memberName, displayName: person.names[0]!.displayName, type: 'HUMAN' as const },
      ],
      messages: [],
      createdAtMs: state.clockNow ?? Date.now(),
    };
    state.google.chatSetupSpaces.push(space);
    if (requestId) state.google.chatSetupRequests.set(requestId, space.name);
    return c.json(spaceResource(state, space));
  });

  // Estado de leitura do aluno (add-chat-read-sync §7): validação (só o PATCH), espaço desconhecido, fora do ar.
  const readStateBody = (id: string, ms: number | undefined) => ({ name: `users/me/spaces/${id}/spaceReadState`, ...(ms === undefined ? {} : { lastReadTime: new Date(ms).toISOString() }) });
  const readStateDown = (c: Context) => c.json({ error: { code: 500, message: 'Internal error', status: 'INTERNAL' } }, 500);
  const readStateNotFound = (c: Context) => c.json({ error: { code: 404, message: 'Not found', status: 'NOT_FOUND' } }, 404);
  app.get('/google/chat/v1/users/me/spaces/:id/spaceReadState', (c) => {
    const s = currentSpaces(state).find((x) => x.name === `spaces/${c.req.param('id')}`);
    if (!s) return readStateNotFound(c);
    if (state.google.readStateDown) return readStateDown(c);
    return c.json(readStateBody(c.req.param('id'), state.google.readStates.get(s.name)));
  });
  app.patch('/google/chat/v1/users/me/spaces/:id/spaceReadState', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { lastReadTime?: unknown } | null;
    const sent = typeof body?.lastReadTime === 'string' ? body.lastReadTime : '';
    if (c.req.query('updateMask') !== 'lastReadTime' || Number.isNaN(Date.parse(sent))) {
      return c.json({ error: { code: 400, message: 'Invalid read state.', status: 'INVALID_ARGUMENT' } }, 400);
    }
    const s = currentSpaces(state).find((x) => x.name === `spaces/${c.req.param('id')}`);
    if (!s) return readStateNotFound(c);
    if (state.google.readStateDown) return readStateDown(c);
    state.google.readStateUpdates.push({ space: s.name, lastReadTime: sent });
    // O Google ajusta o lastReadTime para o createTime da mensagem mais nova quando ele passa dela.
    const newest = s.messages.length > 0 ? Math.max(...s.messages.map((m) => messageMs(state, m))) : Date.parse(sent);
    const stored = Math.min(Date.parse(sent), newest);
    state.google.readStates.set(s.name, stored);
    return c.json(readStateBody(c.req.param('id'), stored));
  });

  // Chat (design §9): spaces, spaces.messages.list (filter createTime > e orderBy) e messages.create com requestId.
  app.get('/google/chat/v1/spaces', (c) => {
    const all = currentSpaces(state).map((s) => spaceResource(state, s));
    const offset = Number(c.req.query('pageToken') ?? '0') || 0;
    const size = Math.min(Math.max(Number(c.req.query('pageSize') ?? '100') || 100, 1), 1000);
    const page = all.slice(offset, offset + size);
    return c.json(offset + size < all.length ? { spaces: page, nextPageToken: String(offset + size) } : { spaces: page });
  });

  const chatSpace = (id: string) => currentSpaces(state).find((s) => s.name === `spaces/${id}`);
  app.get('/google/chat/v1/spaces/:id/messages', (c) => {
    const s = chatSpace(c.req.param('id'));
    if (!s) return c.json({ error: { code: 404, message: 'Not found', status: 'NOT_FOUND' } }, 404);
    const res = listMessages(state, s, {
      filter: c.req.query('filter'),
      orderBy: c.req.query('orderBy'),
      pageSize: c.req.query('pageSize') ? Number(c.req.query('pageSize')) : undefined,
      pageToken: c.req.query('pageToken'),
    });
    if (!res) return c.json({ error: { code: 400, message: 'Invalid filter', status: 'INVALID_ARGUMENT' } }, 400);
    return c.json(res);
  });

  // Participantes (G5, design §9): paginação por pageSize/pageToken como a lista de espaços; 404 sem o espaço.
  app.get('/google/chat/v1/spaces/:id/members', (c) => {
    const s = chatSpace(c.req.param('id'));
    if (!s) return c.json({ error: { code: 404, message: 'Not found', status: 'NOT_FOUND' } }, 404);
    const all = spaceMembers(s).map((m) => membershipResource(s, m));
    const offset = Number(c.req.query('pageToken') ?? '0') || 0;
    const size = Math.min(Math.max(Number(c.req.query('pageSize') ?? '100') || 100, 1), 1000);
    const page = all.slice(offset, offset + size);
    return c.json(offset + size < all.length ? { memberships: page, nextPageToken: String(offset + size) } : { memberships: page });
  });

  // Diretório (add-class-schedule §9.3): `people:searchDirectoryPeople`, antes de `people/:id`.
  app.get('/google/people/v1/*', async (c, next) => {
    if (c.req.path !== '/google/people/v1/people:searchDirectoryPeople') return next();
    const mask = (c.req.query('readMask') ?? '').split(',');
    if (!mask.includes('emailAddresses') || !mask.includes('names') || c.req.query('sources') !== 'DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE') {
      return c.json({ error: { code: 400, message: 'Invalid readMask or sources.', status: 'INVALID_ARGUMENT' } }, 400);
    }
    const all = directoryResource(c.req.query('query') ?? '');
    const size = Number(c.req.query('pageSize') ?? '') || all.length;
    if (all.length === 0) return c.json({});
    return c.json(all.length > size ? { people: all.slice(0, size), nextPageToken: '1' } : { people: all });
  });

  // People API (G5): `people.get` com `personFields=photos`.
  app.get('/google/people/v1/people/:id', (c) => {
    if (!(c.req.query('personFields') ?? '').split(',').includes('photos')) {
      return c.json({ error: { code: 400, message: 'personFields mask is required.', status: 'INVALID_ARGUMENT' } }, 400);
    }
    const r = personResource(`${origin(c)}/google`, c.req.param('id'));
    return c.json(r.body, r.status);
  });

  // Fotos (G5): fora do middleware de Bearer; cada GET registra o `authorization` recebido.
  app.get('/google/photos/:file', (c) => {
    state.counters.photoCalls++;
    state.google.photoAuth.push(c.req.header('authorization') ?? null);
    const r = photoResponse(c.req.param('file'));
    if (r.status === 302) return c.redirect(r.location, 302);
    if (r.status === 404) return c.body(null, 404);
    return c.body(r.body, 200, { 'content-type': r.type });
  });

  // Upload retomável do Chat (add-chat-mail-attachments §9.1): o POST abre a sessão e o PUT recebe os blocos.
  const chatUploadNotFound = (c: Context) => c.json({ error: { code: 404, message: 'Not found', status: 'NOT_FOUND' } }, 404);
  app.on(['POST', 'PUT'], '/google/chat/upload/v1/spaces/:space/:action', async (c) => {
    if (c.req.param('action') !== 'attachments:upload' || c.req.query('uploadType') !== 'resumable') return chatUploadNotFound(c);
    const space = c.req.param('space');
    if (c.req.method === 'POST') {
      state.counters.chatUploadStarts++;
      if (state.google.chatUploadRejectOnce) {
        state.google.chatUploadRejectOnce = false;
        return c.json({ error: { code: 400, status: 'INVALID_ARGUMENT' } }, 400);
      }
      const meta = (await c.req.json().catch(() => ({}))) as { filename?: unknown };
      const total = c.req.header('x-upload-content-length') ?? '';
      if (typeof meta.filename !== 'string' || meta.filename === '' || !/^\d+$/.test(total)) {
        return c.json({ error: { code: 400, message: 'Invalid upload request', status: 'INVALID_ARGUMENT' } }, 400);
      }
      const id = `up-${state.google.chatUploadSessions.size + 1}`;
      state.google.chatUploadSessions.set(id, {
        space,
        filename: meta.filename,
        contentType: c.req.header('x-upload-content-type') ?? 'application/octet-stream',
        total: Number(total),
        received: [],
        sub: subOf(c),
      });
      return c.body(null, 200, { location: `${origin(c)}/google/chat/upload/v1/spaces/${space}/attachments:upload?uploadType=resumable&upload_id=${id}` });
    }
    const id = c.req.query('upload_id') ?? '';
    const session = state.google.chatUploadSessions.get(id);
    if (!session || session.space !== space || session.sub !== subOf(c)) return chatUploadNotFound(c);
    state.counters.chatUploadChunks++;
    const chunk = new Uint8Array(await c.req.arrayBuffer());
    const received = session.received.reduce((n, b) => n + b.length, 0);
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(c.req.header('content-range') ?? '');
    const [a, b, total] = range ? [Number(range[1]), Number(range[2]), Number(range[3])] : [NaN, NaN, NaN];
    if (!range || a !== received || total !== session.total || b < a || b >= total || chunk.length !== b - a + 1) {
      return c.json({ error: { code: 400, message: 'Invalid content-range', status: 'INVALID_ARGUMENT' } }, 400);
    }
    session.received.push(chunk);
    if (b + 1 < total) return c.body(null, 308, { range: `bytes=0-${b}` });
    const n = id.slice('up-'.length);
    const resourceName = `mock-upload-${n}`;
    const uploadToken = `mock-token-${n}`;
    const bytes = new Uint8Array(Buffer.concat(session.received));
    state.google.chatUploads.set(resourceName, { filename: session.filename, contentType: session.contentType, bytes, sub: session.sub, uploadToken });
    return c.json({ attachmentDataRef: { resourceName, attachmentUploadToken: uploadToken } });
  });

  // media.download do Chat: bytes fixos das mensagens do mock e os uploads concluídos; `range` dá 206.
  app.get('/google/chat/v1/media/*', (c) => {
    state.counters.chatMediaCalls++;
    if (c.req.query('alt') !== 'media') return chatUploadNotFound(c);
    let resourceName: string;
    try {
      resourceName = decodeURIComponent(new URL(c.req.url).pathname.slice('/google/chat/v1/media/'.length));
    } catch {
      return chatUploadNotFound(c);
    }
    const fixed = MOCK_CHAT_MEDIA[resourceName];
    const uploaded = state.google.chatUploads.get(resourceName);
    const bytes = fixed ?? uploaded?.bytes;
    if (!bytes) return chatUploadNotFound(c);
    const contentType =
      uploaded?.contentType ??
      currentSpaces(state)
        .flatMap((s) => s.messages.flatMap((m) => m.attachment ?? []))
        .find((a) => a.attachmentDataRef?.resourceName === resourceName)?.contentType ??
      'application/octet-stream';
    const range = /^bytes=(\d+)-(\d+)$/.exec(c.req.header('range') ?? '');
    if (!range) return c.body(Buffer.from(bytes), 200, { 'content-type': contentType });
    const start = Number(range[1]);
    const end = Math.min(Number(range[2]), bytes.length - 1);
    if (start > end) return c.body(null, 416, { 'content-range': `bytes */${bytes.length}` });
    return c.body(Buffer.from(bytes.subarray(start, end + 1)), 206, { 'content-type': contentType, 'content-range': `bytes ${start}-${end}/${bytes.length}` });
  });

  app.post('/google/chat/v1/spaces/:id/messages', async (c) => {
    state.counters.chatCreateCalls++;
    const s = chatSpace(c.req.param('id'));
    if (!s) return c.json({ error: { code: 404, message: 'Not found', status: 'NOT_FOUND' } }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown; attachment?: unknown };
    // Anexo (add-chat-mail-attachments §9.1): um item com o ref de um upload concluído pela mesma conta.
    let uploadRef: { resourceName: string; filename: string; contentType: string } | null = null;
    if (body.attachment !== undefined) {
      const item = (Array.isArray(body.attachment) ? body.attachment[0] : undefined) as { attachmentDataRef?: { resourceName?: unknown; attachmentUploadToken?: unknown } } | undefined;
      const ref = item?.attachmentDataRef;
      const found = [...state.google.chatUploads.entries()].find(
        ([name, u]) => (typeof ref?.resourceName === 'string' && ref.resourceName === name) || (typeof ref?.attachmentUploadToken === 'string' && ref.attachmentUploadToken === u.uploadToken),
      );
      if (!found || found[1].sub !== subOf(c)) return c.json({ error: { code: 400, message: 'Invalid attachment', status: 'INVALID_ARGUMENT' } }, 400);
      uploadRef = { resourceName: found[0], filename: found[1].filename, contentType: found[1].contentType };
    }
    if ((typeof body.text !== 'string' || body.text === '') && uploadRef === null) return c.json({ error: { code: 400, message: 'Message text is empty', status: 'INVALID_ARGUMENT' } }, 400);
    if (body.text !== undefined && typeof body.text !== 'string') return c.json({ error: { code: 400, message: 'Message text is empty', status: 'INVALID_ARGUMENT' } }, 400);
    const requestId = c.req.query('requestId') ?? '';
    const seen = requestId ? state.google.chatRequests.get(requestId) : undefined;
    const existing = seen ? currentSpaces(state).flatMap((x) => x.messages).find((m) => m.name === seen) : undefined;
    if (existing) return c.json(chatMessageResource(state, existing));
    const n = state.google.chatCreated.length + 1;
    const msgName = `${s.name}/messages/criada-${n}`;
    const message = {
      name: msgName,
      sender: { name: SELF_USER, type: 'HUMAN' as const },
      text: typeof body.text === 'string' ? body.text : '',
      createdAtMs: state.clockNow ?? Date.now(),
      thread: { name: `${s.name}/threads/criada-${n}` },
      ...(uploadRef
        ? {
            attachment: [
              {
                name: `${msgName}/attachments/a1`,
                contentName: uploadRef.filename,
                contentType: uploadRef.contentType,
                source: 'UPLOADED_CONTENT' as const,
                attachmentDataRef: { resourceName: uploadRef.resourceName },
              },
            ],
          }
        : {}),
    };
    state.google.chatCreated.push({ space: s.name, message });
    if (requestId) state.google.chatRequests.set(requestId, message.name);
    return c.json(chatMessageResource(state, message));
  });

  /** `google-gmail-send-reject` (add-chat-mail-attachments §9.2): o próximo envio, por qualquer rota, responde 400. */
  const gmailSendRejected = (c: Context) => {
    if (!state.google.gmailSendRejectOnce) return null;
    state.google.gmailSendRejectOnce = false;
    return c.json({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Message rejected' } }, 400);
  };

  app.post('/google/gmail/v1/users/me/messages/send', async (c) => {
    state.counters.gmailSendCalls++;
    const rejected = gmailSendRejected(c);
    if (rejected) return rejected;
    const body = (await c.req.json().catch(() => ({}))) as { raw?: unknown; threadId?: unknown };
    if (typeof body.raw !== 'string' || body.raw === '' || /[+/=]/.test(body.raw)) {
      return c.json({ error: { code: 400, message: "Invalid value for ByteString: raw", status: 'INVALID_ARGUMENT' } }, 400);
    }
    const id = `sent-${state.google.sent.length + 1}`;
    const threadId = typeof body.threadId === 'string' && body.threadId !== '' ? body.threadId : null;
    state.google.sent.push({ raw: body.raw, threadId, id, sub: subOf(c) });
    return c.json({ id, threadId: threadId ?? id, labelIds: ['SENT'] });
  });

  // Envio por upload multipart (add-chat-mail-attachments §9.2): parte 1 JSON, parte 2 message/rfc822.
  app.post('/google/gmail/upload/v1/users/me/messages/send', async (c) => {
    state.counters.gmailSendCalls++;
    const invalid = () => c.json({ error: { code: 400, message: 'Invalid multipart request', status: 'INVALID_ARGUMENT' } }, 400);
    if (c.req.query('uploadType') !== 'multipart') return invalid();
    const rejected = gmailSendRejected(c);
    if (rejected) return rejected;
    const boundary = /^multipart\/related;\s*boundary="?([^";]+)"?/i.exec(c.req.header('content-type') ?? '')?.[1];
    if (!boundary) return invalid();
    const all = Buffer.from(await c.req.arrayBuffer());
    const delim = Buffer.from(`--${boundary}`);
    const parts: Buffer[] = [];
    let at = all.indexOf(delim);
    while (at >= 0) {
      const next = all.indexOf(delim, at + delim.length);
      if (next < 0) break;
      parts.push(all.subarray(at + delim.length + 2, next - 2)); // sem o CRLF depois do delimitador e antes do próximo
      at = next;
    }
    if (parts.length !== 2) return invalid();
    const split = (p: Buffer) => {
      const i = p.indexOf('\r\n\r\n');
      return i < 0 ? null : { head: p.subarray(0, i).toString('utf8'), content: p.subarray(i + 4) };
    };
    const meta = split(parts[0]!);
    const media = split(parts[1]!);
    if (!meta || !media || !/content-type:\s*message\/rfc822/i.test(media.head)) return invalid();
    let metadata: { threadId?: unknown };
    try {
      metadata = (JSON.parse(meta.content.toString('utf8')) ?? {}) as { threadId?: unknown };
    } catch {
      return invalid();
    }
    const id = `sent-${state.google.sent.length + 1}`;
    const threadId = typeof metadata.threadId === 'string' && metadata.threadId !== '' ? metadata.threadId : null;
    state.google.sent.push({ raw: media.content.toString('base64url'), threadId, id, sub: subOf(c) });
    return c.json({ id, threadId: threadId ?? id, labelIds: ['SENT'] });
  });

  app.post('/google/gmail/v1/users/me/messages/:id/modify', async (c) => {
    state.counters.gmailModifyCalls++;
    const m = inboxMails(state).find((x) => x.id === c.req.param('id'));
    if (!m) return c.json({ error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { removeLabelIds?: unknown };
    if (Array.isArray(body.removeLabelIds) && body.removeLabelIds.includes('UNREAD')) state.google.readMail.add(m.id);
    return c.json({ id: m.id, threadId: m.threadId, labelIds: isUnread(state, m) ? ['UNREAD', 'INBOX'] : ['INBOX'] });
  });

  app.get('/google/calendar/v3/users/me/calendarList', (c) =>
    c.json({ kind: 'calendar#calendarList', items: CALENDARS.map((cal) => ({ kind: 'calendar#calendarListEntry', ...cal })) }),
  );

  app.get('/google/calendar/v3/calendars/:id/events', (c) => {
    const events = calendarEvents(state, c.req.param('id'));
    if (events === null) return c.json({ error: { code: 404, message: 'Not Found' } }, 404);
    return c.json(
      listEvents(events, {
        timeMin: c.req.query('timeMin'),
        timeMax: c.req.query('timeMax'),
        eventTypes: c.req.queries('eventTypes'),
        maxResults: c.req.query('maxResults') ? Number(c.req.query('maxResults')) : undefined,
        pageToken: c.req.query('pageToken'),
      }),
    );
  });

  // ---------- Pergamum (design §7 da change add-library) ----------
  app.use('/pergamum/*', async (c, next) => {
    const url = new URL(c.req.url);
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    state.pergamumRequests.push({
      method: c.req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      headers,
    });
    if (state.pergamumFailure === 'down') return c.json({ message: 'Service Unavailable' }, 503);
    if (state.pergamumFailure === 'maintenance') {
      return c.html('<!DOCTYPE html><html><body><h1>Sistema em manutenção</h1></body></html>', 200);
    }
    if (state.pergamumFailure === 'broken') return c.json({ inesperado: true }, 200);
    await next();
  });

  app.get('/pergamum/api/v2/consulta/pesquisa_geral/:sid', (c) => {
    const term = c.req.query('termo_pesquisa') ?? '';
    const page = Number(c.req.query('page') ?? '1') || 1;
    const perPage = Number(c.req.query('perPage') ?? '10') || 10;
    const res = searchPergamumCatalog(term, page, perPage);
    if (!res) return c.json({ message: PERGAMUM_NOT_FOUND_MESSAGE }, 409);
    return c.json(res);
  });

  app.get('/pergamum/api/acervo/:cod/exemplary-data', (c) => {
    const copies = pergamumCopies(c.req.param('cod'));
    if (copies === null) return c.json({ message: 'Not Found', statusCode: 404 }, 404);
    return c.json({ data: { copies } });
  });

  // ---------- Serviço de push fictício (design §12.2 da change add-push-notifications) ----------
  app.post('/push/:id', async (c) => {
    const length = (await c.req.arrayBuffer()).byteLength;
    const id = c.req.param('id');
    state.push.received.push({
      id,
      ttl: c.req.header('ttl') ?? null,
      urgency: c.req.header('urgency') ?? null,
      topic: c.req.header('topic') ?? null,
      encoding: c.req.header('content-encoding') ?? null,
      length,
    });
    return c.body(null, state.push.gone ? 410 : 201);
  });
  app.get('/__push', (c) => c.json(state.push.received));
  app.delete('/__push', (c) => {
    state.push.received = [];
    return c.body(null, 204);
  });

  // ---------- Meu Pergamum (design §16.7 da change add-push-notifications) ----------
  const account = () => state.pergamumAccount;
  const issueTokens = () => {
    const a = account();
    a.seq += 1;
    const access = `mock-pergamum-access-${a.seq}-${randomBytes(6).toString('hex')}`;
    a.refreshToken = `mock-pergamum-refresh-${a.seq}-${randomBytes(6).toString('hex')}`;
    a.accessTokens.add(access);
    return { token_type: 'Bearer', expires_in: 7200, access_token: access, refresh_token: a.refreshToken };
  };
  const bearer = (c: Context) => /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1] ?? null;
  const authorized = (c: Context) => {
    const token = bearer(c);
    return token !== null && account().accessTokens.has(token);
  };
  /** `dd/MM/yyyy` do dia `days` a partir de hoje em São Paulo (UTC-3), pelo relógio do mock. */
  const dueDate = (days: number) => {
    const d = new Date((state.clockNow ?? Date.now()) - 3 * 3600_000 + days * 86400_000);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  };

  app.post('/pergamum/api/login', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (body?.grant_type === 'refresh_token') {
      const a = account();
      if (a.refreshDenied || a.refreshToken === null || body.refresh_token !== a.refreshToken) return c.json({ message: 'Unauthorized' }, 401);
      return c.json(issueTokens());
    }
    if (body?.username !== TEST_STUDENT.username || body.password !== TEST_STUDENT.password) return c.json({ message: 'Usuário ou senha inválidos' }, 401);
    return c.json(issueTokens());
  });

  app.get('/pergamum/api/emprestimo/titulos-pendentes', (c) => {
    if (!authorized(c)) return c.json({ message: 'Unauthorized' }, 401);
    return c.json({
      titulos: account().loans.map(({ dueInDays, ...l }) => ({ ...l, dataDevolucaoPrevista: dueDate(dueInDays) })),
      numRenovacoesPermitidas: 10,
    });
  });

  app.post('/pergamum/api/emprestimo/renovacao', async (c) => {
    if (!authorized(c)) return c.json({ message: 'Unauthorized' }, 401);
    const a = account();
    a.renewCalls += 1;
    const items = (await c.req.json().catch(() => [])) as { codExemplar?: unknown; codBibliotecaExemplar?: unknown }[];
    return c.json(
      (Array.isArray(items) ? items : []).map((item) => {
        const loan = a.loans.find((l) => l.codExemplar === item.codExemplar && l.codBibliotecaExemplar === item.codBibliotecaExemplar);
        if (!loan) return { sucesso: false, exemplar: String(item.codExemplar), mensagem: 'Exemplar não encontrado.' };
        if (loan.reservado) return { sucesso: false, exemplar: loan.codExemplar, mensagem: 'Exemplar reservado.' };
        loan.dueInDays += 7;
        loan.qtdeRenovacoes += 1;
        return { sucesso: true, exemplar: loan.codExemplar, mensagem: 'Renovação efetuada.' };
      }),
    );
  });

  app.get('/pergamum/api/v2/consulta/plano_ensino/:sid', async (c) => {
    if (state.pergamumSlow) await new Promise((r) => setTimeout(r, 500));
    if (c.req.query('coluna_um') !== 'DISCIPLINA') return c.json({ message: PERGAMUM_NOT_FOUND_MESSAGE }, 409);
    const code = c.req.query('termo_pesquisa') ?? '';
    const page = Number(c.req.query('page') ?? '1') || 1;
    const perPage = Number(c.req.query('perPage') ?? '100') || 100;
    const res = pergamumBibliography(code, page, perPage);
    if (!res) return c.json({ message: PERGAMUM_NOT_FOUND_MESSAGE }, 409);
    return c.json(res);
  });

  return app;
}

export interface RunningMock {
  url: string;
  state: MockState;
  close(): Promise<void>;
}

export async function startMock({ port = 4400 }: { port?: number } = {}): Promise<RunningMock> {
  const state = createState();
  const app = createMockApp(state);
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (info: AddressInfo) => {
      resolve({
        url: `http://127.0.0.1:${info.port}`,
        state,
        close: () =>
          new Promise<void>((done) => {
            (server as import("node:http").Server).closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const mock = await startMock();
  console.log(`mock-unipampa em ${mock.url} (Moodle em /moodle, GURI em /guri, Google em /google)`);
}
