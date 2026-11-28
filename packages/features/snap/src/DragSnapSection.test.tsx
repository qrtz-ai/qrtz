// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeProvider } from '@qrtz/ui';
import type { SnapStatus } from '@qrtz/core';
import { DragSnapSection } from './SnapSettings';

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

const base: SnapStatus = {
  running: true,
  axTrusted: true,
  registered: {},
  refused: {},
  dragSnap: true,
  macTiling: { edges: false, top: false },
};

function render(
  on: boolean,
  status: SnapStatus | null,
  onChange: (on: boolean) => void = () => {},
) {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  act(() =>
    root!.render(
      <ThemeProvider mode="light">
        <DragSnapSection on={on} status={status} onChange={onChange} />
      </ThemeProvider>,
    ),
  );
}

describe('drag to snap (QRT-381)', () => {
  it('explains the gesture and switches it off and on', () => {
    const seen: boolean[] = [];
    render(true, base, (v) => seen.push(v));
    const section = q('snap-settings-drag');
    expect(section?.textContent).toContain('drag to snap');
    expect(section?.textContent).toContain('into a corner for a quarter');
    expect(q('snap-drag-mac-tiling')).toBeNull();
    const sw = q('snap-drag-enabled') as HTMLButtonElement;
    expect(sw.getAttribute('aria-checked')).toBe('true');
    act(() => sw.click());
    expect(seen).toEqual([false]);
  });

  it("says which of macOS's tiling switches to turn off while they're on", () => {
    render(true, { ...base, macTiling: { edges: true, top: true } });
    const c = q('snap-drag-mac-tiling');
    expect(c?.textContent).toContain('leaves the edges to it');
    expect(c?.textContent).toContain('drag windows to screen edges to tile');
    expect(c?.textContent).toContain('drag windows to menu bar to fill screen');
  });

  it('names only the switch that is on', () => {
    render(true, { ...base, macTiling: { edges: false, top: true } });
    const c = q('snap-drag-mac-tiling');
    expect(c?.textContent).toContain('leaves the top edge to it');
    expect(c?.textContent).not.toContain('screen edges to tile');
  });

  it('stays quiet when drag to snap is off or snap is not running', () => {
    render(false, { ...base, macTiling: { edges: true, top: true } });
    expect(q('snap-drag-mac-tiling')).toBeNull();
    act(() => root?.unmount());
    el.remove();
    render(true, {
      ...base,
      running: false,
      macTiling: { edges: true, top: true },
    });
    expect(q('snap-drag-mac-tiling')).toBeNull();
  });
});
