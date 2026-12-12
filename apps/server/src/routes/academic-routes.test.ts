// R1.7: GET /api/academic contra o mock (design.md §7 de add-academic-record).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFetchHttpClient,
  GuriClient,
  MoodleClient,
  type AcademicRecordResponse,
} from '@faculdoug/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { startMock, type RunningMock } from '../../../../packages/mock-unipampa/src/server';
import { loadConfig, REPO_ROOT } from '../config';
import { type AppContext } from '../context';
import { createTestApp, type TestApp } from '../test-support/context';
import { createLogger } from '../security';

// ---------- espelho zod de AcademicRecordResponse ----------
const Attempt = z
  .object({
    termYear: z.number().int(),
    termPeriod: z.number().int().min(0).max(2),
    termLabel: z.string(),
    courseSemester: z.number().int().nullable(),
    situation: z.string(),
    grade: z.number().nullable(),
    ch: z.number().int(),
  })
  .strict();
const Component = z
  .object({
    code: z.string(),
    name: z.string(),
    kind: z.enum(['cccg', 'obrigatoria', 'estagio', 'tcc', 'acee', 'outro']),
    ch: z.number().int(),
    situation: z.string(),
    status: z.enum(['concluida', 'cursando', 'reprovada', 'nao_cursada']),
    termLabel: z.string().nullable(),
    idealSem: z.number().int().nullable(),
    attempts: z.array(Attempt),
  })
  .strict();
const Total = z
  .object({
    key: z.enum(['acg', 'acee', 'cccg', 'obrigatorias', 'tcc', 'estagio', 'acev']).nullable(),
    label: z.string(),
    required: z.number().int(),
    completed: z.number().int(),
  })
  .strict();
const AcademicResponse: z.ZodType<AcademicRecordResponse> = z
  .object({
    syncedAt: z.number().int().nullable(),
    course: z
      .object({ name: z.string(), curriculumVersion: z.string().nullable(), emec: z.string().nullable() })
      .strict()
      .nullable(),
    components: z.array(Component),
    totals: z.array(Total),
  })
  .strict();

// ---------- ambiente ----------
const PORT = 4317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = { 'X-Faculdoug': '1', Host: `127.0.0.1:${PORT}` };
const MUT = { ...API, Origin: ORIGIN, 'content-type': 'application/json' };

let mock: RunningMock;
let dataDir: string;
let ctx: AppContext;
let app: TestApp['app'];
let t: TestApp;

const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
const academic = async () => {
  const res = await req('/api/academic', { headers: API });
  expect(res.status).toBe(200);
  return AcademicResponse.parse(await res.json());
};

beforeAll(async () => {
  mock = await startMock({ port: 0 });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(async () => {
  await fetch(`${mock.url}/__reset`, { method: 'POST' });
  dataDir = mkdtempSync(join(tmpdir(), 'faculdoug-academic-'));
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
    logger: createLogger({ write: () => undefined }),
    createMoodleClient: () =>
      new MoodleClient({ baseUrl: config.moodleBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
    createGuriClient: () =>
      new GuriClient({ baseUrl: config.guriBaseUrl, http: createFetchHttpClient({ userAgent: 't' }) }),
  });
  ctx = t.ctx;
  app = t.app;
});
afterEach(async () => {
  await ctx.scheduler.stop();
  await t.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const loginAndSync = async () => {
  const login = await req('/api/session', {
    method: 'POST',
    headers: MUT,
    body: JSON.stringify({ username: '0000000000', password: 'senha-teste' }),
  });
  expect(login.status).toBe(200);
  await ctx.scheduler.idle();
};

describe('GET /api/academic', () => {
  it('antes da primeira sincronização: 200 com syncedAt null, course null e listas vazias', async () => {
    expect(await academic()).toEqual({ syncedAt: null, course: null, components: [], totals: [] });
  });

  it('segue as proteções de /api/*: sem X-Faculdoug é 403', async () => {
    const res = await req('/api/academic', { headers: { Host: `127.0.0.1:${PORT}` } });
    expect(res.status).toBe(403);
  });

  it('depois da sincronização: situação derivada, tentativas e semestre do curso do mock', async () => {
    await loginAndSync();
    const r = await academic();
    expect(r.syncedAt).toEqual(expect.any(Number));
    expect(r.components).toHaveLength(36);
    const byCode = new Map(r.components.map((c) => [c.code, c]));
    // lm refeita (cursando), md e lf reprovadas, ap concluída.
    expect(byCode.get('AL0324')?.status).toBe('cursando');
    expect(byCode.get('AL0325')?.status).toBe('reprovada');
    expect(byCode.get('AL0336')?.status).toBe('reprovada');
    expect(byCode.get('AL0323')?.status).toBe('concluida');
    expect(byCode.get('AL0331')?.status).toBe('nao_cursada');
    expect(byCode.get('AL0324')?.attempts).toEqual([
      {
        termYear: 2024,
        termPeriod: 1,
        termLabel: '2024/1',
        courseSemester: 1,
        situation: 'Reprovado com nota',
        grade: 3.4,
        ch: 60,
      },
      {
        termYear: 2026,
        termPeriod: 2,
        termLabel: '2026/2',
        courseSemester: 6,
        situation: 'Matrícula',
        grade: null,
        ch: 60,
      },
    ]);
    expect(byCode.get('AL9001')).toMatchObject({
      kind: 'cccg',
      status: 'cursando',
      termLabel: '2. Semestre/2026',
      idealSem: null,
    });
    expect(byCode.get('AL9001')?.attempts.map((a) => a.courseSemester)).toEqual([6]);
    expect(byCode.get('AL9002')?.attempts).toEqual([
      {
        termYear: 2026,
        termPeriod: 0,
        termLabel: 'Período especial 2026',
        courseSemester: null,
        situation: 'Aprovado com nota',
        grade: 9,
        ch: 60,
      },
    ]);
    expect(byCode.get('AL0331')?.attempts).toEqual([]);
    expect(r.components.map((c) => c.code).slice(0, 3)).toEqual(['AL9001', 'AL9002', 'AL0324']);
    expect(r.totals.find((t) => t.key === 'acg')).toEqual({
      key: 'acg',
      label: 'Atividades Complementares de Graduação(ACGs)',
      required: 360,
      completed: 20,
    });
    expect(r.totals).toHaveLength(7);
  });

  // add-multi-course-curricula (design §5.5, §8.1): curso do cabeçalho da Integralização.
  it('depois da sincronização: course com o cabeçalho de ES', async () => {
    await loginAndSync();
    expect((await academic()).course).toEqual({
      name: 'ALES - CURSO DE ENGENHARIA DE SOFTWARE',
      curriculumVersion: '2018T',
      emec: '1103689',
    });
  });

  it('tentativa sem componente na Integralização fica de fora', async () => {
    await loginAndSync();
    await ctx.db.run(
      "INSERT INTO academic_attempts (code, name, situation, term_year, term_period, ch, position) VALUES ('AL7777', 'CCCG FORA', 'Aprovado com nota', 2025, 2, 60, 99)",
    );
    const r = await academic();
    expect(r.components.some((c) => c.code === 'AL7777')).toBe(false);
    expect(JSON.stringify(r)).not.toContain('CCCG FORA');
  });
});
