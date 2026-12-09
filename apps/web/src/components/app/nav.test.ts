import { describe, expect, it } from 'vitest';
import { bottomNavActiveIndex, matchesNavPath } from './nav';

describe('bottomNavActiveIndex', () => {
  it('maps direct bottom-bar routes to slots 0..3', () => {
    expect(bottomNavActiveIndex('/app')).toBe(0);
    expect(bottomNavActiveIndex('/app/cadeiras')).toBe(1);
    expect(bottomNavActiveIndex('/app/cadeiras/m101')).toBe(1);
    expect(bottomNavActiveIndex('/app/calendario')).toBe(2);
    expect(bottomNavActiveIndex('/app/anotacoes')).toBe(3);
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
