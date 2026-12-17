import { describe, expect, it } from 'vitest';
import { BOTTOM_NAV_PATHS, bottomNavActiveIndex, matchesNavPath, MORE_NAV_PATHS } from './nav';

describe('bottomNavActiveIndex', () => {
  it('maps direct bottom-bar routes to slots 0..3: Início, Tarefas, Calendário, Anotações (add-task-board D17)', () => {
    expect(BOTTOM_NAV_PATHS).toEqual(['/app', '/app/tarefas', '/app/calendario', '/app/anotacoes']);
    expect(bottomNavActiveIndex('/app')).toBe(0);
    expect(bottomNavActiveIndex('/app/tarefas')).toBe(1);
    expect(bottomNavActiveIndex('/app/calendario')).toBe(2);
    expect(bottomNavActiveIndex('/app/anotacoes')).toBe(3);
  });

  it('Cadeiras e o detalhe da cadeira acendem o Mais (add-task-board D17)', () => {
    expect(MORE_NAV_PATHS).toContain('/app/cadeiras');
    expect(bottomNavActiveIndex('/app/cadeiras')).toBe(4);
    expect(bottomNavActiveIndex('/app/cadeiras/m101')).toBe(4);
  });

  it('maps secondary routes in the Mais sheet to slot 4', () => {
    for (const path of [
      '/app/grade',
      '/app/caixa',
      '/app/caixa/email',
      '/app/caixa/chat',
      '/app/horas',
      '/app/biblioteca',
      '/app/notificacoes',
      '/app/configuracoes',
    ]) {
      expect(bottomNavActiveIndex(path), path).toBe(4);
    }
  });

  it('returns -1 for unmapped paths and avoids partial segment collisions', () => {
    expect(bottomNavActiveIndex('/login')).toBe(-1);
    expect(bottomNavActiveIndex('/app/cadeiras-extra')).toBe(-1);
    expect(matchesNavPath('/app/cadeiras-extra', '/app/cadeiras')).toBe(false);
    expect(matchesNavPath('/app/cadeiras', '/app', true)).toBe(false);
  });
});
