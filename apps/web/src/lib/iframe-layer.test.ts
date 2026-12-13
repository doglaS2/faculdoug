import { describe, expect, it } from 'vitest';
import { IFRAME_OVER_CANVAS_OPACITY } from './iframe-layer';

describe('IFRAME_OVER_CANVAS_OPACITY', () => {
  // Precisa ser diferente de 1 (senão o Opera volta a apagar a coluna do canvas) e invisível na prática.
  it('fica abaixo de 1 e acima de 0,99', () => {
    expect(IFRAME_OVER_CANVAS_OPACITY).toBeLessThan(1);
    expect(IFRAME_OVER_CANVAS_OPACITY).toBeGreaterThan(0.99);
  });
});
