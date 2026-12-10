import { describe, expect, it } from 'vitest';
import { globalCss, tokens, tokensToCssVars } from './tokens';

describe('tokens', () => {
  it('flattens into css vars', () => {
    const v = tokensToCssVars();
    expect(v['--q-color-bg']).toBe(tokens.color.bg);
    expect(v['--q-color-text-muted']).toBe('#a3a3a3');
    expect(v['--q-space-4']).toBe('16px');
    expect(v['--q-motion-ease-out']).toContain('cubic-bezier');
  });
  it('emits global css with reduced-motion support', () => {
    const css = globalCss();
    expect(css).toContain('--q-color-bg:#0a0a0a;');
    expect(css).toContain('prefers-reduced-motion');
  });
  it('gives every button variant and icon button a hover and a press (QRT-433)', () => {
    const css = globalCss();
    const vars = tokensToCssVars();
    for (const v of ['primary', 'secondary', 'ghost', 'danger'])
      expect(css).toContain(`button[data-variant=${v}]:not(:disabled):hover`);
    expect(css).toContain('[data-q-icon-button]:not(:disabled):hover');
    expect(css).toContain('[data-q-quiet]:hover');
    expect(css).toContain('button[data-variant]:not(:disabled):active');
    // Hover fills only where a pointer can hover, and only from existing color vars.
    expect(css).toContain('@media (hover:hover)');
    for (const m of css.matchAll(/var\((--q-[a-z0-9-]+)\)/g))
      expect(vars, m[1]).toHaveProperty(m[1]!);
  });
});
