import { createFetchHttpClient, HttpTransportError, type HttpClient } from '@faculdoug/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { formatSmokeLine, SMOKE_KEYS } from './smoke-output';
import { NO_CREDENTIAL_MESSAGE, runSmoke } from './smoke-live';

describe('formatSmokeLine (allowlist do smoke:live)', () => {
  it('allowlist da Fase 2: login, contagens do Moodle, rótulos por campo, firstName, GURI e vínculos', () => {
    expect(SMOKE_KEYS).toEqual([
      'moodle.login',
      'guri.login',
      'moodle.courses.all',
      'moodle.courses.current',
      'moodle.deadlines',
      'moodle.notifications',
      'moodle.contents.current_with_sections',
      'moodle.assign.read',
      'moodle.assign.with_submission_status',
      'moodle.assign.matchedLabels.submissionStatus',
      'moodle.assign.matchedLabels.gradingStatus',
      'moodle.assign.matchedLabels.dueText',
      'moodle.assign.matchedLabels.timeRemainingText',
      'moodle.assign.matchedLabels.files',
      'moodle.assign.matchedLabels.grade',
      'moodle.assign.matchedLabels.feedbackText',
      'moodle.firstName.found',
      'guri.term.found',
      'guri.classes.all',
      'guri.classes.current',
      'guri.diary.parsed',
      'guri.diary.count_mismatch',
      'guri.hours.groups',
      'links.auto',
      'links.pending',
    ]);
    expect(formatSmokeLine('moodle.login', 'ok')).toBe('moodle.login=ok');
    for (const bad of ['moodle.username', 'moodle.firstName', 'moodle.assign.matchedLabels.x', '']) {
      expect(() => formatSmokeLine(bad, 1)).toThrow(/allowlist/);
    }
  });

  it("aceita só valores number, boolean, 'ok' ou 'fail'", () => {
    expect(formatSmokeLine('guri.login', 'fail')).toBe('guri.login=fail');
    expect(formatSmokeLine('moodle.courses.all', 3)).toBe('moodle.courses.all=3');
    expect(formatSmokeLine('moodle.firstName.found', true)).toBe('moodle.firstName.found=true');
    for (const bad of ['ALUNO TESTE', 'Aluno', '0000000000', '<html>', null, undefined, {}, [], Number.NaN, Infinity]) {
      expect(() => formatSmokeLine('moodle.firstName.found', bad)).toThrow(/não permitido/);
    }
  });
});

describe('runSmoke (contra o mock, nunca contra os sistemas reais)', () => {
  let mock: RunningMock;
  beforeAll(async () => {
    mock = await startMock({ port: 0 });
  });
  afterAll(async () => {
    await mock.close();
  });
  beforeEach(async () => {
    await fetch(`${mock.url}/__reset`, { method: 'POST' });
  });

  const run = async (credential: { username: string; password: string } | null) => {
    const lines: string[] = [];
    const code = await runSmoke({
      credential,
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      print: (l) => lines.push(l),
      // sem throttle, para o teste não esperar 400 ms por requisição
      http: { moodle: createFetchHttpClient({ userAgent: 't' }), guri: createFetchHttpClient({ userAgent: 't' }) },
      now: new Date('2026-11-26T15:00:00Z'),
    });
    return { code, lines };
  };

  it('sem credencial imprime a mensagem e sai com 2', async () => {
    expect(await run(null)).toEqual({ code: 2, lines: [NO_CREDENTIAL_MESSAGE] });
  });

  it('credencial válida: contagens das Fases 1 e 2, só chaves da allowlist, sai com 0', async () => {
    const { code, lines } = await run({ username: '0000000000', password: 'senha-teste' });
    expect(lines).toEqual([
      'moodle.login=ok',
      'moodle.courses.all=10',
      'moodle.courses.current=4',
      'moodle.deadlines=3',
      'moodle.notifications=2',
      'moodle.contents.current_with_sections=4',
      'moodle.assign.read=5',
      'moodle.assign.with_submission_status=5',
      'moodle.assign.matchedLabels.submissionStatus=5',
      'moodle.assign.matchedLabels.gradingStatus=5',
      'moodle.assign.matchedLabels.dueText=5',
      'moodle.assign.matchedLabels.timeRemainingText=5',
      'moodle.assign.matchedLabels.files=5',
      'moodle.assign.matchedLabels.grade=1',
      'moodle.assign.matchedLabels.feedbackText=1',
      'moodle.firstName.found=true',
      'guri.login=ok',
      'guri.term.found=true',
      'guri.classes.all=6',
      'guri.classes.current=4',
      'guri.diary.parsed=4',
      'guri.diary.count_mismatch=0',
      'guri.hours.groups=3',
      'links.auto=3',
      'links.pending=1',
    ]);
    expect(code).toBe(0);
    const out = lines.join('\n');
    for (const leak of ['ALUNO TESTE', 'Aluno', '0000000000', 'senha-teste', 'Lista 1', '<', 'AL9001', 'ACEE']) {
      expect(out).not.toContain(leak);
    }
  });

  it('termo do GURI define as cadeiras atuais do Moodle, mesmo com o relógio em 2027', async () => {
    const lines: string[] = [];
    const code = await runSmoke({
      credential: { username: '0000000000', password: 'senha-teste' },
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      print: (l) => lines.push(l),
      http: { moodle: createFetchHttpClient({ userAgent: 't' }), guri: createFetchHttpClient({ userAgent: 't' }) },
      now: new Date('2027-03-10T12:00:00Z'),
    });
    expect(lines).toContain('moodle.courses.current=4');
    expect(code).toBe(0);
  });

  it('GURI recusando login: guri.login=fail, sem chaves do GURI, e AC2.1 falha (sai com 1)', async () => {
    await fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name: 'captcha' }), headers: { 'content-type': 'application/json' } });
    const { code, lines } = await run({ username: '0000000000', password: 'senha-teste' });
    expect(lines.at(-1)).toBe('guri.login=fail');
    expect(lines).toContain('moodle.courses.current=4');
    expect(lines.some((l) => l.startsWith('guri.term') || l.startsWith('links.'))).toBe(false);
    expect(code).toBe(1);
  });

  it('erro numa página do GURI só omite as chaves dela: as outras saem e AC2.1 falha (sai com 1)', async () => {
    const real = createFetchHttpClient({ userAgent: 't' });
    const guri: HttpClient = {
      send: (req) => (/\/pta\/diario\/?$/.test(req.url) ? Promise.reject(new HttpTransportError('timeout', 'lento')) : real.send(req)),
      clearCookies: () => real.clearCookies(),
      exportCookies: () => real.exportCookies(),
      importCookies: (s) => real.importCookies(s),
    };
    const lines: string[] = [];
    const code = await runSmoke({
      credential: { username: '0000000000', password: 'senha-teste' },
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      print: (l) => lines.push(l),
      http: { moodle: createFetchHttpClient({ userAgent: 't' }), guri },
      now: new Date('2026-11-26T15:00:00Z'),
    });
    expect(lines).toContain('guri.login=ok');
    expect(lines).toContain('guri.term.found=true');
    expect(lines).toContain('guri.hours.groups=3');
    expect(lines.some((l) => l.startsWith('guri.classes.') || l.startsWith('guri.diary.') || l.startsWith('links.'))).toBe(false);
    expect(code).toBe(1);
  });

  it('sem cadeira no termo atual (sem GURI e relógio em 2030): asserção da fase falha e sai com 1', async () => {
    await fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name: 'captcha' }), headers: { 'content-type': 'application/json' } });
    const lines: string[] = [];
    const code = await runSmoke({
      credential: { username: '0000000000', password: 'senha-teste' },
      moodleBaseUrl: `${mock.url}/moodle`,
      guriBaseUrl: `${mock.url}/guri/`,
      print: (l) => lines.push(l),
      http: { moodle: createFetchHttpClient({ userAgent: 't' }), guri: createFetchHttpClient({ userAgent: 't' }) },
      now: new Date('2030-03-01T12:00:00Z'),
    });
    expect(lines).toContain('moodle.courses.current=0');
    expect(code).toBe(1);
  });

  it('credencial recusada imprime fail e sai com código diferente de 0, sem vazar a senha', async () => {
    const { code, lines } = await run({ username: '0000000000', password: 'senha-errada' });
    expect(code).toBe(1);
    expect(lines).toEqual(['moodle.login=fail', 'guri.login=fail']);
    expect(lines.join('\n')).not.toContain('senha-errada');
  });
});
