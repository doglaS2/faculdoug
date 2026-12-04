// S1.3 (change add-server-status, design §5 e §10): a seção "Servidor" de Configurações, com o state.json `ok` e o
// backup de hoje que o global-setup cria. O tom da linha de disco depende da máquina e não é conferido aqui.
import { describe, expect, it } from 'vitest';
import { APP_URL, axe, count, evalJs, open, reload, shot, text, theme, viewport, wait } from './support/ab';

const SECTION = '[data-settings-section="server"]';
const row = (key: string) => `${SECTION} [data-server-row="${key}"]`;

describe('Configurações: seção Servidor', () => {
  it('a API responde enabled: true, sem a parte de reinícios (o E2E não roda sob systemd)', async () => {
    const res = await fetch(`${APP_URL}/api/server/status`, { headers: { 'X-Faculdoug': '1' } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enabled: boolean; deploy: { state: string }; backup: { stale: boolean }; app: unknown };
    expect(body).toMatchObject({ enabled: true, deploy: { state: 'ok' }, backup: { stale: false }, app: null });
  });

  it('mostra atualização, backup, carga, RAM e disco, e não mostra a linha de reinícios', async () => {
    await viewport(1440, 900);
    await theme('light');
    await open('/app/configuracoes');
    await wait(SECTION);
    expect(await text(`${SECTION} h2`)).toBe('Servidor');
    expect(await text(`${row('deploy')} dd`)).toBe('Em dia');
    expect(await text(`${row('backup')} dd`)).toMatch(/^\d{2}\/\d{2} às \d{2}:\d{2}$/);
    expect(await count(`${row('backup')}[data-server-alert]`)).toBe(0);
    expect(await text(`${row('cpu')} dd`)).toMatch(/^\d{1,3}% de \d+ núcleos?$/);
    expect(await text(`${row('ram')} dd`)).toMatch(/^[\d,]+ (?:bytes|KB|MB|GB) de [\d,]+ (?:KB|MB|GB)$/);
    expect(await text(`${row('disk')} dd`)).toMatch(/^[\d,]+ (?:bytes|KB|MB|GB) de [\d,]+ (?:KB|MB|GB)$/);
    expect(await count(row('restarts'))).toBe(0);
    expect(await count(`${SECTION} [data-server-row]`)).toBe(5);
  });

  it('a seção vem depois de Conta Google e antes dos vínculos', async () => {
    await open('/app/configuracoes');
    await wait(SECTION);
    const order = await evalJs<string[]>("[...document.querySelectorAll('main section h2')].map((h) => h.textContent.trim())");
    expect(order.indexOf('Servidor')).toBe(order.indexOf('Conta Google') + 1);
    expect(order.indexOf('Vínculos GURI↔Moodle')).toBe(order.indexOf('Servidor') + 1);
  });

  it('axe com contraste ligado e screenshots nos dois temas', async () => {
    await viewport(1440, 900);
    await open('/app/configuracoes');
    await wait(SECTION);
    for (const t of ['light', 'dark'] as const) {
      await theme(t);
      await reload();
      await wait(SECTION);
      await axe({ include: SECTION });
      // A seção fica abaixo da dobra: rola até ela antes da captura.
      await evalJs("document.querySelector('[data-settings-section=\"server\"]').scrollIntoView({ block: 'center' }) ?? true");
      await new Promise((r) => setTimeout(r, 800));
      await shot(`server-status-${t}.png`);
    }
  });
});
