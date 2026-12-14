import { describe, expect, it } from 'vitest';
import { setMarkedSheetsDisabled, type MarkableSheet } from './route-stylesheet';

// Folhas falsas: o Vitest do repositório roda em Node, sem DOM. Só `cssRules` e `disabled` importam.
const sheet = (selectors: string[]): MarkableSheet & { disabled: boolean } => ({
  disabled: false,
  cssRules: selectors.map((selectorText) => ({ selectorText })) as unknown as CSSRuleList,
});

const throwingSheet = (): MarkableSheet & { disabled: boolean } => ({
  disabled: false,
  get cssRules(): CSSRuleList {
    throw new DOMException('cross-origin', 'SecurityError');
  },
});

describe('setMarkedSheetsDisabled', () => {
  it('desliga e religa só as folhas com o marcador', () => {
    const marked = sheet(['html.sc-landing', '.side']);
    const other = sheet(['.card', 'body']);
    const atRule = { disabled: false, cssRules: [{ cssText: '@media (min-width: 1px) {}' }] as unknown as CSSRuleList };
    setMarkedSheetsDisabled([marked, other, atRule], 'html.sc-landing', true);
    expect(marked.disabled).toBe(true);
    expect(other.disabled).toBe(false);
    expect(atRule.disabled).toBe(false);
    setMarkedSheetsDisabled([marked, other, atRule], 'html.sc-landing', false);
    expect(marked.disabled).toBe(false);
  });

  it('ignora a folha cujo cssRules lança', () => {
    const bad = throwingSheet();
    const marked = sheet(['.landing-root']);
    expect(() => setMarkedSheetsDisabled([bad, marked], '.landing-root', true)).not.toThrow();
    expect(bad.disabled).toBe(false);
    expect(marked.disabled).toBe(true);
  });

  it('não confunde .landing-root com html.sc-landing', () => {
    const login = sheet(['.landing-root']);
    const landing = sheet(['html.sc-landing']);
    setMarkedSheetsDisabled([login, landing], 'html.sc-landing', true);
    expect(login.disabled).toBe(false);
    expect(landing.disabled).toBe(true);
    setMarkedSheetsDisabled([login, landing], '.landing-root', true);
    expect(login.disabled).toBe(true);
  });
});
