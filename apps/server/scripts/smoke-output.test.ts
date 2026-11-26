import { createFetchHttpClient } from '@faculdoug/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { formatSmokeLine, SMOKE_KEYS } from './smoke-output';
import { NO_CREDENTIAL_MESSAGE, runSmoke } from './smoke-live';

describe('formatSmokeLine (allowlist do smoke:live)', () => {
  it('allowlist da Fase 1: login, contagens, rótulos por campo e firstName', () => {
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

  it('credencial válida: contagens da Fase 1, só chaves da allowlist, sai com 0', async () => {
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
    ]);
    expect(code).toBe(0);
    const out = lines.join('\n');
    for (const leak of ['ALUNO TESTE', 'Aluno', '0000000000', 'senha-teste', 'Lista 1', '<']) expect(out).not.toContain(leak);
  });

  it('GURI recusando login não muda o código de saída da Fase 1 (só AC1.1), mas guri.login=fail é impresso', async () => {
    await fetch(`${mock.url}/__scenario`, { method: 'POST', body: JSON.stringify({ name: 'captcha' }), headers: { 'content-type': 'application/json' } });
    const { code, lines } = await run({ username: '0000000000', password: 'senha-teste' });
    expect(lines.at(-1)).toBe('guri.login=fail');
    expect(lines).toContain('moodle.courses.current=4');
    expect(code).toBe(0);
  });

  it('sem cadeira no termo atual: asserção da fase falha e sai com 1', async () => {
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
