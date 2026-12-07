// Smoke da infraestrutura E2E. As asserções valem tanto para a fixture blank quanto para o front real.
import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_URL, axe, open, snap } from './support/ab';
import { lastFixture } from './support/fixture';

describe('smoke E2E', () => {
  it('a fixture de reset, logout e login via API funciona (login no mock retorna 200)', () => {
    expect(lastFixture.loginStatus).toBe(200);
  });

  it('GET / responde 200 com HTML', async () => {
    const res = await fetch(`${APP_URL}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/text\/html/);
    expect(await res.text()).toMatch(/<html/i);
  });

  it('snap grava smoke-{light,dark}.png da página servida em /', async () => {
    await open('/');
    const files = await snap('smoke');
    expect(files.map((f) => f.replace(/\\/g, '/'))).toEqual([
      // fase do MVP (`5`), etapa da change Google (`g1`, design §18 de add-google-workspace-integration), etapa R1
      // de add-academic-record (`r1`, design §15), etapa V1 de add-vps-hosting (`v1`, design §13), etapa S1 de
      // add-server-status (`s1`) ou etapa RU1 de add-ru-menu (`ru1`)
      expect.stringMatching(/docs\/phase-reports\/fase-(?:\d+|[a-z]+\d+)\/smoke-light\.png$/),
      expect.stringMatching(/docs\/phase-reports\/fase-(?:\d+|[a-z]+\d+)\/smoke-dark\.png$/),
    ]);
    for (const f of files) {
      expect(existsSync(f)).toBe(true);
      expect(statSync(f).size).toBeGreaterThan(0);
    }
  });

  it('axe roda na página sem violações serious ou critical', async () => {
    await open('/');
    await axe({ skipContrast: true });
  });
});
