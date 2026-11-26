import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startMock, type RunningMock } from '../../../packages/mock-unipampa/src/server';
import { formatSmokeLine, SMOKE_KEYS } from './smoke-output';
import { NO_CREDENTIAL_MESSAGE, runSmoke } from './smoke-live';

describe('formatSmokeLine (allowlist do smoke:live)', () => {
  it('aceita só as chaves da allowlist', () => {
    expect(SMOKE_KEYS).toEqual(['moodle.login', 'guri.login']);
    expect(formatSmokeLine('moodle.login', 'ok')).toBe('moodle.login=ok');
    expect(() => formatSmokeLine('moodle.username', 'ok')).toThrow(/allowlist/);
    expect(() => formatSmokeLine('', 1)).toThrow(/allowlist/);
  });

  it("aceita só valores number, boolean, 'ok' ou 'fail'", () => {
    expect(formatSmokeLine('guri.login', 'fail')).toBe('guri.login=fail');
    expect(formatSmokeLine('guri.login', 3)).toBe('guri.login=3');
    expect(formatSmokeLine('guri.login', true)).toBe('guri.login=true');
    for (const bad of ['ALUNO TESTE', '0000000000', '<html>', null, undefined, {}, [], Number.NaN, Infinity]) {
      expect(() => formatSmokeLine('guri.login', bad)).toThrow(/não permitido/);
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
    });
    return { code, lines };
  };

  it('sem credencial imprime a mensagem e sai com 2', async () => {
    expect(await run(null)).toEqual({ code: 2, lines: [NO_CREDENTIAL_MESSAGE] });
  });

  it('credencial válida imprime só moodle.login=ok e guri.login=ok', async () => {
    expect(await run({ username: '0000000000', password: 'senha-teste' })).toEqual({
      code: 0,
      lines: ['moodle.login=ok', 'guri.login=ok'],
    });
  });

  it('credencial recusada imprime fail e sai com código diferente de 0, sem vazar a senha', async () => {
    const { code, lines } = await run({ username: '0000000000', password: 'senha-errada' });
    expect(code).toBe(1);
    expect(lines).toEqual(['moodle.login=fail', 'guri.login=fail']);
    expect(lines.join('\n')).not.toContain('senha-errada');
  });
});
