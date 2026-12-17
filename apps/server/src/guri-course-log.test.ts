// add-multi-course-curricula (design §5.7, §8.1): eventos guri_course e guri_unknown_labels, sem dado pessoal.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { createFetchHttpClient, GuriClient, MoodleClient, type HttpClient } from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from './config';
import { findUserByMatricula } from './registry/users';
import { createLogger } from './security';
import { createTestApp, type TestApp } from './test-support/context';

const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const MUT = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}`, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let t: TestApp | null = null;
let logs: string[];

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-course-log-'));
  logs = [];
});
afterEach(async () => {
  if (t) {
    await t.ctx.scheduler.stop();
    await t.close();
    t = null;
  }
  rmSync(dataDir, { recursive: true, force: true });
});

/** Cliente HTTP do GURI que reescreve o texto das respostas com `rewrite` (ex.: um nome de curso comprido). */
function rewritingHttp(rewrite: (text: string) => string): HttpClient {
  const inner = createFetchHttpClient({ userAgent: 't' });
  return {
    send: async (req) => {
      const res = await inner.send(req);
      return { ...res, text: (encoding) => rewrite(res.text(encoding)) };
    },
    clearCookies: () => inner.clearCookies(),
    exportCookies: () => inner.exportCookies(),
    importCookies: (serialized) => inner.importCookies(serialized),
  };
}

/** Monta o app (opcionalmente com um cenário antes do login), faz o login, espera o sync e separa as linhas. */
async function syncAs(matricula: string, password: string, scenario?: string, rewrite?: (text: string) => string) {
  if (scenario) {
    await fetch(`${mock.url}/__scenario`, {
      method: 'POST',
      body: JSON.stringify({ name: scenario }),
      headers: { 'content-type': 'application/json' },
    });
  }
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
    matricula,
    logger: createLogger(
      new Writable({
        write(chunk: Buffer, _enc, cb) {
          logs.push(...chunk.toString('utf8').split('\n').filter((l) => l !== ''));
          cb();
        },
      }),
    ),
    createMoodleClient: () =>
      new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () =>
      new GuriClient({
        baseUrl: config.guriBaseUrl,
        http: rewrite ? rewritingHttp(rewrite) : createFetchHttpClient({ userAgent: 't' }),
      }),
  });
  const login = await t.app.request(`${ORIGIN}/api/session`, {
    method: 'POST',
    headers: MUT,
    body: JSON.stringify({ username: matricula, password }),
  });
  expect(login.status).toBe(200);
  await t.ctx.scheduler.idle();
  const userId = (await findUserByMatricula(t.server.registry, matricula))!.id;
  const courseLines = logs.filter((l) => l.includes('"event":"guri_course"'));
  const unknownLines = logs.filter((l) => l.includes('"event":"guri_unknown_labels"'));
  for (const line of [...courseLines, ...unknownLines]) {
    expect(line).not.toContain(matricula);
    expect(line).not.toContain('ALUNO TESTE');
    expect(line).not.toContain(userId);
  }
  return {
    course: courseLines.map((l) => JSON.parse(l) as Record<string, unknown>),
    unknown: unknownLines.map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

describe('log sync_finished (add-task-board §4.3)', () => {
  it('traz moodleRequests, o número de requisições lógicas ao Moodle, e nenhum título de atividade', async () => {
    await syncAs('0000000000', 'senha-teste');
    const finished = logs.filter((l) => l.includes('"event":"sync_finished"'));
    expect(finished).toHaveLength(1);
    const line = JSON.parse(finished[0]!) as { moodleRequests: unknown; moodle: string };
    expect(line.moodle).toBe('ok');
    expect(typeof line.moodleRequests).toBe('number');
    expect(line.moodleRequests).toBeGreaterThan(10);
    for (const title of ['Relatório de Sprint', 'Quiz de UML', 'Trabalho de Listas Encadeadas']) expect(finished[0]).not.toContain(title);
  });
});

describe('log do curso lido da Integralização', () => {
  it('mock padrão: uma linha guri_course de ES casada por e-MEC e nenhuma guri_unknown_labels', async () => {
    const { course, unknown } = await syncAs('0000000000', 'senha-teste');
    expect(course).toHaveLength(1);
    expect(course[0]).toMatchObject({
      course: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE',
      curriculumVersion: '2018T',
      emec: '1103689',
      curriculum: 'engenharia-de-software',
      matchedBy: 'emec',
    });
    expect(unknown).toHaveLength(0);
  });

  it('guri-unknown-labels: uma linha guri_unknown_labels com os rótulos e missingHeader; nenhuma guri_course', async () => {
    const { course, unknown } = await syncAs('0000000000', 'senha-teste', 'guri-unknown-labels');
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toMatchObject({
      categories: ['Práticas Fictícias'],
      totals: ['Total Fictício'],
      hourGroups: ['Grupo Fictício'],
      missingHeader: true,
    });
    expect(course).toHaveLength(0);
  });

  it('curso não reconhecido: guri_course com curriculum e matchedBy null; nenhuma guri_unknown_labels', async () => {
    const { course, unknown } = await syncAs('0000000016', 'senha-teste-outro');
    expect(course).toHaveLength(1);
    expect(course[0]).toMatchObject({
      course: 'XXXX - CURSO DE BACHARELADO FICTÍCIO',
      curriculumVersion: '2099T',
      emec: '999999',
      curriculum: null,
      matchedBy: null,
    });
    expect(unknown).toHaveLength(0);
  });

  it('nome de curso com 120 caracteres sai cortado em 80 no log', async () => {
    const long = 'C'.repeat(120);
    const { course } = await syncAs('0000000000', 'senha-teste', undefined, (text) =>
      text.replace('value="ALES - CURSO DE ENGENHARIA DE SOFTWARE   "', `value="${long}"`),
    );
    expect(course).toHaveLength(1);
    expect(course[0]!.course).toBe('C'.repeat(80));
  });
});
