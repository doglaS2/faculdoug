import { describe, expect, it } from 'vitest';
import { DISMISS_FRACTION, DISMISS_VELOCITY, releaseVelocity, shouldDismiss } from './sheet-drag';

describe('shouldDismiss', () => {
  it('fecha ao soltar além de 30 % da altura, mesmo devagar', () => {
    expect(shouldDismiss(400 * DISMISS_FRACTION, 400, 0)).toBe(true);
    expect(shouldDismiss(400 * DISMISS_FRACTION - 1, 400, 0)).toBe(false);
  });

  it('fecha com velocidade para baixo, desde que o dedo tenha andado um pouco', () => {
    expect(shouldDismiss(30, 400, DISMISS_VELOCITY)).toBe(true);
    expect(shouldDismiss(8, 400, DISMISS_VELOCITY * 3)).toBe(false);
    expect(shouldDismiss(30, 400, DISMISS_VELOCITY - 0.01)).toBe(false);
  });

  it('nunca fecha sem deslocamento para baixo', () => {
    expect(shouldDismiss(0, 400, 5)).toBe(false);
    expect(shouldDismiss(-20, 400, 5)).toBe(false);
  });
});

describe('releaseVelocity', () => {
  it('usa só os últimos 100 ms', () => {
    expect(releaseVelocity([[0, 0], [500, 10], [550, 30], [600, 60]])).toBeCloseTo(0.5);
  });

  it('é zero com uma amostra só ou sem amostras', () => {
    expect(releaseVelocity([[10, 50]])).toBe(0);
    expect(releaseVelocity([])).toBe(0);
  });
});
