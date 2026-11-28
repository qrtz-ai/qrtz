// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Onboarding,
  askAction,
  onboardingPermissions,
  setupState,
} from './Onboarding';
import { fakeHost } from './onboarding.fake';

// QRT-375: these suites exercise nano's rows as a dev build (?dev=1) with experimental apps on shows them.
history.replaceState(null, '', '/?dev=1');

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const tick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });

async function mount(host: ReturnType<typeof fakeHost>) {
  window.qrtzTransport = host.transport;
  const onDone = vi.fn();
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => root.render(<Onboarding onDone={onDone} />));
  await tick();
  const q = (id: string) =>
    el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const state = (id: string) => q(`onboarding-perm-${id}-state`)?.textContent;
  const click = async (id: string) => {
    await act(async () => q(id)!.click());
    await tick();
  };
  return { el, root, q, state, click, onDone };
}

afterEach(() => {
  delete (window as { qrtzTransport?: unknown }).qrtzTransport;
  document.body.innerHTML = '';
});

describe('setupState (ADR 0184)', () => {
  it('maps the live status to granted / not granted / needs restart / checking', () => {
    expect(setupState('granted', 'microphone', false)).toBe('granted');
    expect(setupState('denied', 'microphone', true)).toBe('not-granted');
    expect(setupState('not-determined', 'accessibility', false)).toBe(
      'not-granted',
    );
    // A screen recording grant reaches a running qrtz only after a relaunch.
    expect(setupState('denied', 'screen-recording', false)).toBe('not-granted');
    expect(setupState('denied', 'screen-recording', true)).toBe(
      'needs-restart',
    );
    expect(setupState('unsupported', 'microphone', false)).toBe('not-needed');
    expect(setupState(undefined, 'microphone', false)).toBe('checking');
    expect(setupState('unknown', 'microphone', false)).toBe('checking');
  });
});

describe('onboardingPermissions (ADR 0184 amendment)', () => {
  const ids = (cfg: unknown) => onboardingPermissions(cfg).map((d) => d.id);
  it('lists system audio only while nano is installed', () => {
    const nano = (installed: boolean) => ({
      app: { experimentalApps: true },
      modules: { nano: { installed } },
    });
    expect(ids(nano(true))).toEqual([
      'microphone',
      'screen-recording',
      'accessibility',
    ]);
    expect(ids(nano(false))).toEqual(['microphone', 'accessibility']);
    // Before config is read: only what every install needs (no flash of a nano-only row).
    expect(ids(null)).toEqual(['microphone', 'accessibility']);
  });
  it('QRT-375: a packaged build never lists nano rows, even installed with experimental apps on', () => {
    history.replaceState(null, '', '/');
    try {
      expect(
        ids({
          app: { experimentalApps: true },
          modules: { nano: { installed: true } },
        }),
      ).toEqual(['microphone', 'accessibility']);
    } finally {
      history.replaceState(null, '', '/?dev=1');
    }
  });
  it('never throws on a config without that app entry (modules?.[only]?.installed)', () => {
    for (const cfg of [{}, { modules: {} }, { modules: { nano: null } }])
      expect(() => ids(cfg)).not.toThrow();
  });
});

describe('askAction (QRT-384)', () => {
  it('asks macOS first; a refused microphone opens its System Settings pane (macOS never asks twice)', () => {
    expect(askAction('microphone', 'not-determined')).toBe('request');
    expect(askAction('microphone', undefined)).toBe('request');
    expect(askAction('microphone', 'denied')).toBe('open');
    // Accessibility's request is macOS's prompt plus its pane already.
    expect(askAction('accessibility', 'denied')).toBe('request');
  });
});

describe('first-run setup: flow then snap on one screen (QRT-384)', () => {
  const emitPerms = async (
    host: ReturnType<typeof fakeHost>,
    p: Record<string, string>,
  ) => {
    Object.assign(host.state.perms, p);
    await act(async () =>
      host.emit('permissions:changed', { ...host.state.perms }),
    );
    await tick();
  };

  it('fresh install: one screen, flow first, snap waits its turn; all lowercase, no nano rows', async () => {
    const host = fakeHost({ nanoInstalled: false });
    const { el, q, root } = await mount(host);
    expect(q('setup-flow')!.dataset.state).toBe('active');
    expect(q('setup-flow-start')!.textContent).toBe('set up flow');
    expect(q('setup-flow-note')!.textContent).toContain('hugging face');
    expect(q('setup-snap')!.dataset.state).toBe('todo');
    expect(q('setup-snap-later')).not.toBeNull();
    expect(q('onboarding-perm-screen-recording-state')).toBeNull();
    expect(el.textContent).not.toContain('system audio');
    expect(el.textContent).toBe(el.textContent!.toLowerCase());
    expect(el.querySelector('[data-page]')).not.toBeNull();
    // Opening the screen asks nothing and downloads nothing.
    expect(host.seen('permissions:request')).toHaveLength(0);
    expect(host.seen('speech:download')).toHaveLength(0);
    expect(q('onboarding-continue')!.textContent).toBe('finish later');
    act(() => root.unmount());
  });

  it('"set up flow" starts the model download as flow (talk) and asks for the microphone as the shell', async () => {
    const host = fakeHost({ nanoInstalled: false });
    host.state.grantOnRequest = false;
    const { q, click, root } = await mount(host);
    await click('setup-flow-start');
    const dl = host.seen('speech:download');
    expect(dl).toHaveLength(1);
    expect(dl[0]!.payload).toEqual({ extensions: ['echo'] });
    expect(dl[0]!.subApp).toBe('talk');
    const ask = host.seen('permissions:request');
    expect(ask.map((c) => c.payload)).toEqual([{ permission: 'microphone' }]);
    expect(ask[0]!.subApp).toBe('shell');
    // Still waiting on macOS: the step says so and doesn't ask again on its own.
    expect(q('setup-flow-mic-waiting')).not.toBeNull();
    // Nothing the shell sends touches speech; nothing flow's step sends touches permissions.
    for (const c of host.state.calls) {
      if (c.channel.startsWith('speech:')) expect(c.subApp).toBe('talk');
      if (c.channel.startsWith('permissions:')) expect(c.subApp).toBe('shell');
    }
    act(() => root.unmount());
  });

  it('moves on by itself as grants land: microphone → accessibility → model → try it → heard', async () => {
    const host = fakeHost({ nanoInstalled: false });
    host.state.grantOnRequest = false;
    const { q, click, root } = await mount(host);
    await click('setup-flow-start');
    await emitPerms(host, { microphone: 'granted' });
    expect(q('setup-flow-ax')).not.toBeNull();
    await click('setup-flow-ax-allow');
    expect(host.seen('permissions:request').at(-1)!.payload).toEqual({
      permission: 'accessibility',
    });
    expect(q('setup-flow-ax-waiting')).not.toBeNull();
    // Granted in System Settings, seen on the next read (focus here): no relaunch.
    host.state.perms.accessibility = 'granted';
    await act(async () => window.dispatchEvent(new Event('focus')));
    await tick();
    // The model is still downloading: progress shows, nothing waits on the user, snap is open.
    expect(q('setup-flow-model-wait')).not.toBeNull();
    expect(q('setup-flow-model')).not.toBeNull();
    expect(q('setup-snap')!.dataset.state).toBe('active');
    expect(q('setup-snap-try')!.textContent).toContain('⌥⌘ left');
    host.state.speech = {
      ...host.state.speech,
      installed: '1.0.0',
      download: { state: 'idle', done: 0, total: 0 },
    };
    await act(async () => host.emit('speech:status', host.state.speech));
    await tick();
    expect(q('setup-flow-try')!.textContent).toContain('hold fn');
    // A dictation that finished after the step opened ticks it off.
    await act(async () =>
      host.emit('talk:state', {
        phase: 'idle',
        text: '',
        partial: '',
        level: 0,
        last: { at: Date.now() + 1, text: 'Hello there.' },
      }),
    );
    await tick();
    expect(q('setup-flow')!.dataset.state).toBe('done');
    expect(q('setup-flow-done')!.textContent).toContain('Hello there.');
    act(() => root.unmount());
  });

  it('a refused microphone opens its System Settings pane instead of asking again', async () => {
    const host = fakeHost({
      nanoInstalled: false,
      perms: { microphone: 'denied' },
      speechInstalled: true,
    });
    const { q, click, root } = await mount(host);
    expect(q('setup-flow-mic-allow')!.textContent).toBe(
      'open microphone settings',
    );
    await click('setup-flow-mic-allow');
    expect(host.seen('permissions:open-settings')[0]!.payload).toEqual({
      pane: 'microphone',
    });
    expect(host.seen('permissions:request')).toHaveLength(0);
    act(() => root.unmount());
  });

  it('snap ticks itself off when this window is resized (snap moved it), and both done says open qrtz', async () => {
    const host = fakeHost({
      nanoInstalled: false,
      speechInstalled: true,
      perms: { microphone: 'granted', accessibility: 'granted' },
    });
    const { q, root } = await mount(host);
    expect(q('setup-snap-try')).not.toBeNull();
    expect(host.seen('snap:status')[0]!.subApp).toBe('snap');
    await act(async () => {
      Object.defineProperty(window, 'innerWidth', {
        value: window.innerWidth + 300,
        configurable: true,
      });
      window.dispatchEvent(new Event('resize'));
    });
    await tick();
    expect(q('setup-snap')!.dataset.state).toBe('done');
    expect(q('onboarding-continue')!.textContent).toBe('finish later');
    await act(async () =>
      host.emit('talk:state', {
        phase: 'idle',
        text: '',
        partial: '',
        level: 0,
        last: { at: Date.now() + 1, text: 'hi' },
      }),
    );
    await tick();
    expect(q('onboarding-continue')!.textContent).toBe('open qrtz');
    act(() => root.unmount());
  });

  it('"set up snap now" opens snap before flow is through, with its own accessibility ask', async () => {
    const host = fakeHost({ nanoInstalled: false });
    const { q, click, root } = await mount(host);
    await click('setup-snap-now');
    expect(q('setup-snap')!.dataset.state).toBe('active');
    await click('setup-snap-ax-allow');
    expect(host.seen('permissions:request')[0]!.payload).toEqual({
      permission: 'accessibility',
    });
    act(() => root.unmount());
  });

  it('a switched-off app has no step; with both off the screen just finishes', async () => {
    const host = fakeHost({
      nanoInstalled: false,
      config: {
        modules: { nano: { installed: false }, echo: { enabled: false } },
      },
    });
    const { q, root } = await mount(host);
    expect(q('setup-flow')).toBeNull();
    expect(q('setup-snap')!.dataset.state).toBe('active');
    expect(q('setup-snap')!.textContent).toContain('1');
    act(() => root.unmount());
  });

  it('nano installed (dev build): its system audio row lists below the steps, and needs restart after an ask', async () => {
    const host = fakeHost();
    host.state.grantOnRequest = false;
    const { state, click, root } = await mount(host);
    expect(state('screen-recording')).toBe('not granted');
    expect(state('microphone')).toBeUndefined();
    await click('onboarding-perm-screen-recording-open');
    expect(state('screen-recording')).toBe('needs restart');
    await click('onboarding-perm-screen-recording-restart');
    expect(host.seen('app:restart')).toHaveLength(1);
    act(() => root.unmount());
  });

  it('nano installed while it is open (config:changed): the system audio row appears', async () => {
    const host = fakeHost({ nanoInstalled: false });
    const { q, state, root } = await mount(host);
    expect(q('onboarding-perm-screen-recording-state')).toBeNull();
    host.state.nanoInstalled = true;
    await act(async () =>
      host.emit('config:changed', {
        onboarding: { done: false },
        app: { experimentalApps: true },
        modules: { nano: { installed: true } },
      }),
    );
    await tick();
    expect(state('screen-recording')).toBe('not granted');
    act(() => root.unmount());
  });

  it('finishes through the host (onboarding:finish), never config:set', async () => {
    const host = fakeHost();
    const { click, onDone, root } = await mount(host);
    await click('onboarding-continue');
    expect(host.seen('onboarding:finish')).toHaveLength(1);
    expect(host.seen('config:set')).toHaveLength(0);
    expect(host.state.done).toBe(true);
    expect(onDone).toHaveBeenCalledOnce();
    act(() => root.unmount());
  });

  it('keeps the steps and the finish button hidden until config:get answers', async () => {
    const host = fakeHost();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const invoke = host.transport.invoke;
    host.transport.invoke = async (e) => {
      if (e.channel === 'config:get') await gate;
      return invoke(e);
    };
    const { q, root } = await mount(host);
    expect(q('onboarding-continue')).toBeNull();
    expect(q('setup-flow')).toBeNull();
    await act(async () => release());
    await tick();
    expect(q('onboarding-continue')).not.toBeNull();
    expect(q('setup-flow')).not.toBeNull();
    act(() => root.unmount());
  });
});
