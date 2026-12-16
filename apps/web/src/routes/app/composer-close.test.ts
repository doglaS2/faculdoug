import { describe, expect, it } from 'vitest';
import { composerCloseAction } from './composer-close';

describe('composerCloseAction', () => {
  it('com rascunho sujo pede confirmação em vez de fechar (Esc, toque fora e arrasto da bandeja)', () => {
    expect(composerCloseAction(true, false)).toBe('confirm');
  });

  it('sem rascunho fecha direto', () => {
    expect(composerCloseAction(false, false)).toBe('close');
  });

  it('durante o envio não fecha, com ou sem rascunho', () => {
    expect(composerCloseAction(true, true)).toBe('ignore');
    expect(composerCloseAction(false, true)).toBe('ignore');
  });
});
