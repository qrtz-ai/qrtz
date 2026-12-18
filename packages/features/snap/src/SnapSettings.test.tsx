// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeProvider } from '@qrtz/ui';
import SnapSettings, { type SnapSettingsSection } from './SnapSettings';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  el?.remove();
});
const q = (id: string) => el.querySelector(`[data-testid="${id}"]`);

function render(
  disabledApps: string[] = [],
  set: (p: SnapSettingsSection) => void = () => {},
) {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  act(() =>
    root!.render(
      <ThemeProvider mode="light">
        <SnapSettings snap={{ disabledApps }} set={set} error={null} />
      </ThemeProvider>,
    ),
  );
}

const type = (input: Element, value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

describe('apps snap leaves alone (QRT-464)', () => {
  it('says where to turn snap off without a dangling last word', () => {
    render();
    const section = q('snap-settings-apps')?.textContent ?? '';
    expect(section).toContain(
      'photoshop and steam are always left alone. you can also turn snap off for the front app from its menu bar.',
    );
    expect(section).not.toContain('menu bar item');
  });

  it('add stays off for an empty or duplicate bundle id, and on for a new one', () => {
    const seen: SnapSettingsSection[] = [];
    render(['com.adobe.Photoshop'], (p) => seen.push(p));
    const add = () => q('snap-app-add') as HTMLButtonElement;
    const input = q('snap-app-input') as HTMLInputElement;
    expect(add().disabled).toBe(true);
    type(input, '   ');
    expect(add().disabled).toBe(true);
    type(input, 'com.adobe.Photoshop');
    expect(add().disabled).toBe(true);
    act(() => add().click());
    expect(seen).toEqual([]);
    type(input, ' com.valvesoftware.steam ');
    expect(add().disabled).toBe(false);
    act(() => add().click());
    expect(seen).toEqual([
      { disabledApps: ['com.adobe.Photoshop', 'com.valvesoftware.steam'] },
    ]);
  });
});
