// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@qrtz/ui';
import { ShortcutRecorder } from './ShortcutRecorder';
import { acceleratorFromKey } from './format';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const press = (
  key: string,
  code: string,
  mods: Partial<
    Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>
  > = {},
) => ({
  key,
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe('acceleratorFromKey (QRT-393)', () => {
  it('turns a press into the accelerator the host registers', () => {
    expect(
      acceleratorFromKey(press(' ', 'Space', { ctrlKey: true, altKey: true })),
    ).toEqual({ accelerator: 'Control+Alt+Space' });
    // ⌥ changes `key` on a Mac (⌥D is ∂); the letter still records.
    expect(
      acceleratorFromKey(press('∂', 'KeyD', { altKey: true, shiftKey: true })),
    ).toEqual({ accelerator: 'Alt+Shift+D' });
    expect(
      acceleratorFromKey(press('ArrowLeft', 'ArrowLeft', { metaKey: true })),
    ).toEqual({ accelerator: 'Command+Left' });
    expect(acceleratorFromKey(press('F5', 'F5'))).toEqual({
      accelerator: 'F5',
    });
  });
  it('keeps listening on a bare modifier and says why for what cannot be a shortcut', () => {
    expect(acceleratorFromKey(press('Shift', 'ShiftLeft'))).toBeNull();
    expect(acceleratorFromKey(press('Meta', 'MetaLeft'))).toBeNull();
    expect(acceleratorFromKey(press('a', 'KeyA'))).toMatchObject({
      reason: expect.stringContaining('⌃, ⌥ or ⌘'),
    });
    expect(
      acceleratorFromKey(press('A', 'KeyA', { shiftKey: true })),
    ).toMatchObject({ reason: expect.stringContaining('⌃, ⌥ or ⌘') });
    expect(
      acceleratorFromKey(press(' ', 'Space', { metaKey: true })),
    ).toMatchObject({ reason: expect.stringContaining('Spotlight') });
    expect(
      acceleratorFromKey(press('Tab', 'Tab', { metaKey: true })),
    ).toMatchObject({ reason: expect.stringContaining('switches apps') });
    expect(
      acceleratorFromKey(press('Dead', 'Quote', { altKey: true })),
    ).toEqual({ reason: "flow can't use that key; try a letter or space" });
  });
});

describe('the toggle shortcut recorder (QRT-393)', () => {
  const setup = async (value: string | undefined) => {
    const saved: string[] = [];
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () =>
      root.render(
        <ThemeProvider mode="light">
          <ShortcutRecorder
            value={value}
            fallback="CommandOrControl+Shift+Space"
            onChange={(v) => saved.push(v)}
            data-testid="rec"
          />
        </ThemeProvider>,
      ),
    );
    const input = () =>
      el.querySelector<HTMLInputElement>('[data-testid="rec"]')!;
    const key = (init: KeyboardEventInit) =>
      act(async () => {
        input().dispatchEvent(
          new KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            ...init,
          }),
        );
      });
    return { el, root, saved, input, key };
  };

  it('shows the shortcut as symbols, records a new one and saves it', async () => {
    const t = await setup(undefined);
    expect(t.input().value).toBe('⇧⌘ space');
    await act(async () => t.input().focus());
    expect(t.input().value).toBe('press keys, ⌫ clears');
    await t.key({
      key: 'ArrowRight',
      code: 'ArrowRight',
      ctrlKey: true,
      altKey: true,
    });
    expect(t.saved).toEqual(['Control+Alt+Right']);
    t.root.unmount();
  });

  it('explains a refused press, keeps listening, and saves nothing until a valid one', async () => {
    const t = await setup('Alt+Space');
    await act(async () => t.input().focus());
    await t.key({ key: 'a', code: 'KeyA' });
    expect(
      t.el.querySelector('[data-testid="rec-note"]')?.textContent,
    ).toContain('⌃, ⌥ or ⌘');
    expect(t.saved).toEqual([]);
    expect(t.input().value).toBe('press keys, ⌫ clears');
    await t.key({ key: 'k', code: 'KeyK', metaKey: true, altKey: true });
    expect(t.saved).toEqual(['Alt+Command+K']);
    t.root.unmount();
  });

  it('esc cancels, ⌫ clears, and a changed shortcut can be restored', async () => {
    const t = await setup('Alt+Space');
    expect(t.input().value).toBe('⌥ space');
    await act(async () => t.input().focus());
    await t.key({ key: 'Escape', code: 'Escape' });
    expect(t.saved).toEqual([]);
    expect(t.input().value).toBe('⌥ space');
    await act(async () => t.input().focus());
    await t.key({ key: 'Backspace', code: 'Backspace' });
    expect(t.saved).toEqual(['']);
    await act(async () =>
      t.el.querySelector<HTMLElement>('[data-testid="rec-default"]')!.click(),
    );
    expect(t.saved).toEqual(['', 'CommandOrControl+Shift+Space']);
    t.root.unmount();
  });
});

describe('the paste last dictation shortcut (QRT-439)', () => {
  it('refuses the keys every app uses for editing, so recording one never breaks copy and paste', () => {
    for (const [key, code] of [
      ['v', 'KeyV'],
      ['c', 'KeyC'],
      ['x', 'KeyX'],
      ['z', 'KeyZ'],
      ['a', 'KeyA'],
    ])
      expect(
        acceleratorFromKey(press(key, code, { metaKey: true })),
      ).toMatchObject({ reason: expect.stringContaining('in every app') });
    // The default, ⌃⌘V, records fine.
    expect(
      acceleratorFromKey(press('v', 'KeyV', { metaKey: true, ctrlKey: true })),
    ).toEqual({ accelerator: 'Control+Command+V' });
  });

  it('shows ⌃⌘v by default under its own name and records a new one', async () => {
    const saved: string[] = [];
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () =>
      root.render(
        <ThemeProvider mode="light">
          <ShortcutRecorder
            label="paste last dictation"
            value={undefined}
            fallback="Control+Command+V"
            onChange={(v) => saved.push(v)}
            data-testid="paste"
          />
        </ThemeProvider>,
      ),
    );
    const input = el.querySelector<HTMLInputElement>('[data-testid="paste"]')!;
    expect(input.getAttribute('aria-label')).toBe('paste last dictation');
    expect(input.value).toBe('⌃⌘v');
    await act(async () => input.focus());
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          key: 'v',
          code: 'KeyV',
          altKey: true,
          metaKey: true,
        }),
      );
    });
    expect(saved).toEqual(['Alt+Command+V']);
    root.unmount();
  });
});
