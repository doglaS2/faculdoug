// Isolamento entre alunos (design §16.3 da change add-multi-user-sessions): roda no `pnpm test`, que é parte do CI.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient, setMeta, type LinksResponse } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_STUDENT, TEST_STUDENT_2 } from '../../../packages/mock-unipampa/src/scenarios';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from './config';
import { existsSync } from 'node:fs';
import { createAdmin, generateTotpSecret } from './admin/accounts';
import { totpCode } from './admin/totp';
import type { AppContext } from './context';
import { createTestApp, type TestApp } from './test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };
const NOTE_A = 'NOTA-DO-ALUNO-A';
const CARD_A = 'CARTAO-DO-ALUNO-A';
const RULE_A = 'regra-do-aluno-a@exemplo.org';
/** Rotas de leitura do aluno; o calendário usa o mês das fixtures, como em queries.test.ts. */
const READ_ROUTES = ['/api/dashboard', '/api/courses', '/api/calendar?month=2026-12', '/api/notifications', '/api/hours', '/api/academic', '/api/links', '/api/notes', '/api/mail/rules', '/api/push/settings', '/api/library/loans', '/api/board', '/api/board?semestres=anteriores'];

let mock: RunningMock;
let dataDir: string;
let t: TestApp;
let a: AppContext;
let b: { ctx: AppContext; cookie: string };

const as = (cookie: string) => ({ ...API, cookie: `faculdoug_session=${cookie}` });
const asMut = (cookie: string) => ({ ...MUT, cookie: `faculdoug_session=${cookie}` });
const req = (path: string, init: RequestInit = {}) => t.app.request(`${ORIGIN}${path}`, init);
const json = async <T>(path: string, cookie: string): Promise<T> => {
  const res = await req(path, { headers: as(cookie) });
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
};
/** Login pela rota com o cookie dado; devolve o cookie novo. */
async function loginAs(user: { username: string; password: string }, cookie: string): Promise<string> {
  const res = await req('/api/session', { method: 'POST', headers: asMut(cookie), body: JSON.stringify({ username: user.username, password: user.password }) });
  expect(res.status).toBe(200);
  const set = res.headers.getSetCookie().find((c) => c.startsWith('faculdoug_session='))!;
  return set.split(';')[0]!.slice('faculdoug_session='.length);
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-isolation-'));
  const config = {
    ...loadConfig({}),
    port: PORT,
    dataDir,
    moodleBaseUrl: `${mock.url}/moodle`,
    guriBaseUrl: `${mock.url}/guri/`,
    webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank'),
  };
  t = await createTestApp({
    config,
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  a = t.ctx;
  // O termo atual fica no das fixtures, independente da data em que o teste roda.
  await setMeta(a.db, 'current_term', '2026-2');
  await setMeta(a.db, 'current_term_source', 'guri');
  b = await t.addStudent(TEST_STUDENT_2.username);
});
afterEach(async () => {
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('isolamento entre alunos', () => {
  it('cada aluno vê e altera só os próprios dados', async () => {
    // 1. A entra pela rota e sincroniza; B tem conta e nunca sincronizou.
    const cookieA = await loginAs(TEST_STUDENT, t.cookie()!);
    t.setCookie(cookieA);
    await a.scheduler.idle();
    expect((await json<unknown[]>('/api/courses', cookieA)).length).toBeGreaterThan(0);
    expect(await json<unknown[]>('/api/courses', b.cookie)).toEqual([]);

    // 2. B entra pela rota com a própria senha e sincroniza; A cria uma anotação, muda um vínculo e cria uma regra de e-mail.
    const cookieB = await loginAs(TEST_STUDENT_2, b.cookie);
    await b.ctx.scheduler.idle();
    await setMeta(b.ctx.db, 'current_term', '2026-2');
    await setMeta(b.ctx.db, 'current_term_source', 'guri');
    const note = await req('/api/notes', { method: 'POST', headers: asMut(cookieA), body: JSON.stringify({ text: NOTE_A, color: 'rosa', x: 5, y: 5 }) });
    expect(note.status).toBe(200);
    const noteId = ((await note.json()) as { id: number }).id;
    const linksA = await json<LinksResponse>('/api/links', cookieA);
    const linked = linksA.links.find((l) => l.guriPlanoId !== null && l.moodleCourseId !== null)!;
    expect(linked).toBeDefined();
    const unlink = await req('/api/links', { method: 'PUT', headers: asMut(cookieA), body: JSON.stringify({ moodleCourseId: linked.moodleCourseId, guriPlanoId: null }) });
    expect(unlink.status).toBe(200);
    const rules = await req('/api/mail/rules', {
      method: 'PUT',
      headers: asMut(cookieA),
      body: JSON.stringify({ rules: [{ field: 'from_email', pattern: RULE_A, category: 'professores', courseId: null }] }),
    });
    expect(rules.status).toBe(200);
    for (const path of READ_ROUTES) {
      const body = JSON.stringify(await json<unknown>(path, cookieB));
      expect(body, path).not.toContain(NOTE_A);
      expect(body, path).not.toContain(RULE_A);
    }
    const linksB = await json<LinksResponse>('/api/links', cookieB);
    expect(linksB.links.find((l) => l.moodleCourseId === linked.moodleCourseId)?.guriPlanoId).toBe(linked.guriPlanoId);

    // 3. Ids de anotação não cruzam contas.
    expect((await req(`/api/notes/${noteId}`, { method: 'PATCH', headers: asMut(cookieB), body: JSON.stringify({ text: 'invadida' }) })).status).toBe(404);
    expect((await req(`/api/notes/${noteId}`, { method: 'DELETE', headers: asMut(cookieB) })).status).toBe(404);
    expect((await json<{ id: number; text: string }[]>('/api/notes', cookieA)).find((n) => n.id === noteId)?.text).toBe(NOTE_A);

    // 3b. Quadro de tarefas (add-task-board §10): o cartão de A não existe para B, com o quadro de B vazio.
    await b.ctx.db.run('DELETE FROM board_moodle_items');
    await b.ctx.db.run('DELETE FROM board_cards');
    const card = await req('/api/board/cards', { method: 'POST', headers: asMut(cookieA), body: JSON.stringify({ title: CARD_A }) });
    expect(card.status).toBe(201);
    const cardId = ((await card.json()) as { id: number }).id;
    expect(JSON.stringify(await json<unknown>('/api/board', cookieB))).not.toContain(CARD_A);
    expect((await req(`/api/board/cards/${cardId}`, { headers: { ...API, cookie: `faculdoug_session=${cookieB}` } })).status).toBe(404);
    expect((await req(`/api/board/cards/${cardId}`, { method: 'PATCH', headers: asMut(cookieB), body: JSON.stringify({ title: 'invadida' }) })).status).toBe(404);
    expect((await req(`/api/board/cards/${cardId}`, { method: 'DELETE', headers: asMut(cookieB) })).status).toBe(404);
    const boardA = await json<{ cards: { id: number; title: string }[] }>('/api/board', cookieA);
    expect(boardA.cards.find((c) => c.id === cardId)?.title).toBe(CARD_A);

    // 4. A sessão responde a matrícula de cada cookie.
    expect(await json<{ username: string }>('/api/session', cookieA)).toMatchObject({ username: TEST_STUDENT.username });
    expect(await json<{ username: string }>('/api/session', cookieB)).toMatchObject({ username: TEST_STUDENT_2.username });

    // 5. O cookie de admin não abre rota de aluno, e o cookie do aluno não abre rota de admin.
    const totpSecret = generateTotpSecret();
    await createAdmin(t.server.registry, t.masterKey, { username: 'operador', password: 'senha-de-admin-longa', totpSecret }, 1);
    const adminLogin = await req('/api/admin/session', {
      method: 'POST',
      headers: { ...MUT, cookie: '' },
      body: JSON.stringify({ username: 'operador', password: 'senha-de-admin-longa', code: totpCode(totpSecret, Date.now()) }),
    });
    expect(adminLogin.status).toBe(204);
    const adminCookie = adminLogin.headers.getSetCookie().find((c) => c.startsWith('faculdoug_admin='))!.split(';')[0]!;
    expect((await req('/api/courses', { headers: { ...API, cookie: adminCookie } })).status).toBe(401);
    expect((await req('/api/admin/students', { headers: as(cookieA) })).status).toBe(401);

    // 6. A lista do admin traz só as quatro chaves.
    const list = (await (await req('/api/admin/students', { headers: { ...API, cookie: adminCookie } })).json()) as Record<string, unknown>[];
    expect(list).toHaveLength(2);
    for (const item of list) expect(Object.keys(item).sort()).toEqual(['createdAt', 'id', 'lastSeenAt', 'matricula']);

    // 7. O admin exclui B; as respostas de A não mudam e users/<idB>/ some.
    const beforeA = await Promise.all(['/api/courses', '/api/notes', '/api/links', '/api/mail/rules'].map((p) => json<unknown>(p, cookieA)));
    const del = await req(`/api/admin/students/${b.ctx.userId}`, { method: 'DELETE', headers: { ...MUT, cookie: adminCookie } });
    expect(del.status).toBe(204);
    expect(existsSync(b.ctx.dataDir)).toBe(false);
    const afterA = await Promise.all(['/api/courses', '/api/notes', '/api/links', '/api/mail/rules'].map((p) => json<unknown>(p, cookieA)));
    expect(afterA).toEqual(beforeA);
    expect((await req('/api/courses', { headers: as(cookieB) })).status).toBe(401);
  }, 60000);
});
