// G2.1/G2.3: as regras de e-mail reclassificam tudo, pelo PUT e no fim de cada sincronização do Moodle
// (design §7.3 da change add-google-workspace-integration).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFetchHttpClient, GuriClient, MoodleClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { createApp } from '../app';
import { loadConfig, REPO_ROOT } from '../config';
import { createContext, performSync, type AppContext } from '../context';
import { createLogger } from '../security';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const category = async (id: string) => ctx.db.get<{ category: string; course_id: number | null }>('SELECT category, course_id FROM mail_messages WHERE id = ?', [id]);

async function insertMail(id: string, from_name: string, from_email: string, subject: string) {
  await ctx.db.run(
    `INSERT INTO mail_messages (id, thread_id, from_name, from_email, to_json, cc_json, subject, snippet, internal_date, unread, category, course_id, first_seen_at)
     VALUES (?, ?, ?, ?, '[]', '[]', ?, '', 1, 1, 'outros', NULL, 1)`,
    [id, id, from_name, from_email, subject],
  );
}

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-mail-rules-'));
  const config = { ...loadConfig({}), port: PORT, dataDir, moodleBaseUrl: `${mock.url}/moodle`, guriBaseUrl: `${mock.url}/guri/`, googleBaseUrl: `${mock.url}/google`, credentials: 'memory' as const, webDist: join(REPO_ROOT, 'apps/web/e2e/fixtures/blank') };
  ctx = await createContext({
    config,
    logger: createLogger({ write: () => undefined }),
    createMoodleClient: () => new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () => new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx.moodle = ctx.createMoodleClient();
  app = createApp(ctx);
  expect((await req('/api/session', { method: 'POST', headers: MUT, body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }) })).status).toBe(200);
  await ctx.scheduler.idle();
});
afterEach(async () => {
  await ctx.scheduler.stop();
  await ctx.google.scheduler.stop();
  ctx.db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('fim da sincronização do Moodle', () => {
  it('reclassifica todas as linhas de mail_messages com as cadeiras do termo atual', async () => {
    await insertMail('m1', 'Prof. Ana Exemplo', 'ana.exemplo@unipampa.edu.br', '[447001] Lista 3 de Estruturas de Dados II');
    await insertMail('m9', 'Prof. Carla Exemplo', 'carla.exemplo@unipampa.edu.br', 'Trabalho final de Engenharia de Software I');
    await insertMail('m2', 'Coordenação de Engenharia de Software', 'coord.es@unipampa.edu.br', 'Ajuste de matrícula');
    await performSync(ctx, { sources: ['moodle'], signal: new AbortController().signal });
    expect(await category('m1')).toEqual({ category: 'professores', course_id: 101 });
    expect(await category('m9')).toEqual({ category: 'professores', course_id: 103 });
    expect(await category('m2')).toEqual({ category: 'coordenacao', course_id: null });
  });

  it('Moodle pausado (não rodou): nada é reclassificado', async () => {
    await insertMail('m1', 'Prof. Ana Exemplo', 'ana.exemplo@unipampa.edu.br', '[447001] Lista 3 de Estruturas de Dados II');
    ctx.authProblem = { moodle: 'invalid_credentials', guri: null };
    await performSync(ctx, { sources: ['moodle'], signal: new AbortController().signal });
    expect(await category('m1')).toEqual({ category: 'outros', course_id: null });
  });
});

describe('PUT /api/mail/rules', () => {
  it('grava a lista com position = índice + 1 e reclassifica todas as linhas na hora', async () => {
    await insertMail('m8', 'Prof. Bruno Exemplo', 'bruno.exemplo@unipampa.edu.br', 'Dúvida sobre a prova');
    await insertMail('m5', 'Colega Fictício', 'colega@unipampa.edu.br', 'Grupo do trabalho');
    const current = (await (await req('/api/mail/rules', { headers: API })).json()) as { field: string; pattern: string; category: string; courseId: number | null }[];
    const rules = [
      { field: 'from_email', pattern: 'bruno.exemplo@unipampa.edu.br', category: 'professores', courseId: 103 },
      ...current.map(({ field, pattern, category, courseId }) => ({ field, pattern, category, courseId })),
      { field: 'subject_contains', pattern: 'grupo', category: 'secretaria', courseId: null },
    ];
    const res = await req('/api/mail/rules', { method: 'PUT', headers: MUT, body: JSON.stringify({ rules }) });
    expect(res.status).toBe(200);
    const saved = (await res.json()) as { position: number; field: string; courseId: number | null }[];
    expect(saved.map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(saved[0]).toMatchObject({ field: 'from_email', courseId: 103 });
    expect(await category('m8')).toEqual({ category: 'professores', course_id: 103 });
    expect(await category('m5')).toEqual({ category: 'secretaria', course_id: null });
  });
});
