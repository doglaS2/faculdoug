// G1.9: o fim de uma execução Google recarrega também o status da conta (design §12.2 e §12.3).
import { describe, expect, it } from 'vitest';
import { DATA_KEYS, keysAfterGoogleRun, queryKeys } from './queries';

describe('keysAfterGoogleRun', () => {
  it('quando lastRun.google muda, invalida calendário, e-mail (G2), chat (G4), notificações e o status Google', () => {
    const keys = keysAfterGoogleRun('2026-12-01T10:00:00.000Z', '2026-12-01T10:05:00.000Z');
    expect(keys).toEqual([['calendar'], ['mail'], ['chat'], ['notifications'], queryKeys.googleStatus]);
    expect(keysAfterGoogleRun(null, '2026-12-01T10:05:00.000Z')).toContainEqual(['google-status']);
    expect(keysAfterGoogleRun('2026-12-01T10:05:00.000Z', null)).toContainEqual(['google-status']);
  });

  it('a primeira leitura e um lastRun igual não invalidam nada', () => {
    expect(keysAfterGoogleRun(undefined, '2026-12-01T10:05:00.000Z')).toEqual([]);
    expect(keysAfterGoogleRun('2026-12-01T10:05:00.000Z', '2026-12-01T10:05:00.000Z')).toEqual([]);
    expect(keysAfterGoogleRun(null, null)).toEqual([]);
  });
});

describe('DATA_KEYS', () => {
  it('o fim da sincronização da Unipampa recarrega também o e-mail (o Moodle reclassifica, design §7.3)', () => {
    expect(DATA_KEYS).toContainEqual(['mail']);
  });

  it('o fim da sincronização recarrega o quadro de tarefas (add-task-board §7)', () => {
    expect(DATA_KEYS).toContainEqual(['board']);
  });

  it('o fim da sincronização recarrega o histórico acadêmico da Grade e das Horas (R1.10 de add-academic-record)', () => {
    expect(DATA_KEYS).toContainEqual(['academic']);
  });
});
