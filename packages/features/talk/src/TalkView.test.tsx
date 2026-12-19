// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { QrtzClient, SpeechSetupStatus } from '@qrtz/core';
import { QrtzClientProvider } from '@qrtz/core/react';
import { ipcSamples } from '@qrtz/core/ipc/samples';
import { primaryButtons, ThemeProvider } from '@qrtz/ui';
import TalkView from './TalkView';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const none: SpeechSetupStatus = {
  configured: true,
  installed: null,
  bytes: 0,
  latest: '1.0.0',
  latestBytes: 628_000_000,
  waiting: null,
  listExpired: false,
  download: { state: 'idle', done: 0, total: 0 },
};
const downloading: SpeechSetupStatus = {
  ...none,
  download: { state: 'downloading', done: 1, total: 628_000_000 },
};
const installed: SpeechSetupStatus = {
  ...none,
  installed: '1.0.0',
  bytes: 628_000_000,
};

type Call = { channel: string; req: unknown };

/** echo's view with a fresh config (`{}`: every module on) and `speech:status` answered by `status()`. */
async function mount(
  status: () => Promise<SpeechSetupStatus>,
  initial: Record<string, unknown> = {},
  /** The unscoped `speech:status` (the speech notice's); the samples' "installed" when absent. */
  globalStatus?: () => Promise<SpeechSetupStatus>,
  /** Per-channel answers that win over the samples (QRT-402: a rejecting `talk:copy`). */
  answers: Record<string, (req: unknown) => Promise<unknown>> = {},
) {
  const calls: Call[] = [];
  // Several hooks listen to the same event (echo's switch and the speech notice both follow `speech:status`).
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  let cfg = initial;
  const client = {
    subApp: 'talk',
    invoke: async (channel: string, req: unknown) => {
      calls.push({ channel, req });
      if (answers[channel]) return answers[channel](req);
      if (channel === 'config:get') return cfg;
      if (channel === 'config:set') {
        cfg = { ...cfg, ...(req as { patch: object }).patch };
        return cfg;
      }
      if (
        channel === 'speech:status' &&
        (req as { extensions?: string[] })?.extensions
      )
        return status();
      if (channel === 'speech:status' && globalStatus) return globalStatus();
      if (channel === 'speech:download') return downloading;
      return (ipcSamples as Record<string, { response: unknown }>)[channel]
        ?.response;
    },
    on: (event: string, fn: (p: unknown) => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(fn);
      listeners.set(event, set);
      return () => set.delete(fn);
    },
  } as unknown as QrtzClient;
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () =>
    root.render(
      <ThemeProvider mode="light">
        <QrtzClientProvider client={client}>
          <TalkView />
        </QrtzClientProvider>
      </ThemeProvider>,
    ),
  );
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  await settle();
  expect(primaryButtons(el)).toBeLessThanOrEqual(1);
  const q = (id: string) =>
    el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const emit = (event: string, p: unknown) =>
    act(async () => listeners.get(event)?.forEach((fn) => fn(p)));
  return { calls, q, settle, emit, unmount: () => root.unmount() };
}

describe("echo's view offers parakeet in place (ADR 0175)", () => {
  it('a fresh qrtz has echo on and offers the download', async () => {
    const v = await mount(async () => none);
    expect(v.q('talk')).not.toBeNull();
    // On/off lives on the apps page, and dictation starts from the key: no switch or dictate button here.
    expect(v.q('echo-switch')).toBeNull();
    expect(v.q('talk-toggle')).toBeNull();
    const offer = v.q('echo-offer');
    expect(offer).not.toBeNull();
    // The standard model view: name, real size, and where it comes from (all lowercase).
    expect(offer!.textContent).toContain('speech model');
    expect(offer!.textContent).toContain('not downloaded · 628 mb');
    expect(offer!.textContent).toContain('downloads once from hugging face');
    expect(v.q('echo-download')?.textContent).toBe('download');
    await act(async () => v.q('echo-download')!.click());
    await v.settle();
    expect(
      v.calls.filter((c) => c.channel === 'speech:download').map((c) => c.req),
    ).toEqual([{ extensions: ['echo'] }]);
    // The model is required: the gate stays until it's installed, and nothing touched the config.
    expect(v.q('echo-offer')).not.toBeNull();
    expect(v.q('echo-offer-blocked')?.hasAttribute('inert')).toBe(true);
    expect(v.calls.some((c) => c.channel === 'config:set')).toBe(false);
    v.unmount();
  });

  it('shows only the offer, not also the speech notice with its settings link, until a download starts', async () => {
    const v = await mount(
      async () => none,
      {},
      async () => none,
    );
    expect(v.q('echo-offer')).not.toBeNull();
    expect(v.q('speech-notice')).toBeNull();
    expect(v.q('speech-notice-open')).toBeNull();
    await act(async () => v.q('echo-download')!.click());
    await v.emit('speech:status', downloading);
    await v.settle();
    // Downloading: the same gate shows the progress bar, still with no separate notice.
    expect(v.q('echo-offer')?.dataset.state).toBe('downloading');
    expect(v.q('echo-offer')?.textContent).toContain('downloading · 0%');
    expect(v.q('speech-notice')).toBeNull();
    v.unmount();
  });

  it('a failed download shows its reason in the offer, which still replaces the notice', async () => {
    const failed: SpeechSetupStatus = {
      ...none,
      download: { state: 'error', done: 0, total: 0, error: 'network' },
    };
    const v = await mount(
      async () => failed,
      {},
      async () => failed,
    );
    expect(v.q('echo-offer')?.textContent).toContain(
      "couldn't download · network",
    );
    expect(v.q('speech-notice')).toBeNull();
    v.unmount();
  });

  it('blocks with the progress while a download runs, and lifts once parakeet is installed', async () => {
    let s = downloading;
    const v = await mount(async () => s);
    expect(v.q('talk')).not.toBeNull();
    expect(v.q('echo-offer')?.dataset.state).toBe('downloading');
    expect(v.q('echo-download')).toBeNull();
    // The download finishes: the view reads echo's status again and the gate lifts.
    s = installed;
    await v.emit('speech:status', installed);
    await v.settle();
    expect(v.q('echo-offer')).toBeNull();
    expect(
      v.calls.filter(
        (c) =>
          c.channel === 'speech:status' &&
          (c.req as { extensions?: string[] })?.extensions,
      ).length,
    ).toBeGreaterThan(1);
    v.unmount();
  });

  it('offers again when a download fails', async () => {
    const v = await mount(async () => ({
      ...none,
      download: { state: 'error', done: 0, total: 0, error: 'network' },
    }));
    expect(v.q('echo-offer')).not.toBeNull();
    v.unmount();
  });

  it('offers nothing while echo is off, and points to apps', async () => {
    const v = await mount(async () => none, {
      modules: { echo: { enabled: false } },
    });
    expect(v.q('talk-off')?.textContent).toContain(
      'turn it on in apps to dictate with fn',
    );
    expect(v.q('echo-offer')).toBeNull();
    expect(v.q('echo-switch')).toBeNull();
    v.unmount();
  });
});

describe("echo's speech notice checks only echo's models (QRT-277)", () => {
  it("says nothing when parakeet is installed but nano's models are not", async () => {
    // The global status covers every switched-on module (nano's Nemotron sets too): not installed.
    const v = await mount(
      async () => installed,
      {},
      async () => none,
    );
    expect(v.q('echo-offer')).toBeNull();
    expect(v.q('speech-notice')).toBeNull();
    // A streamed (global) status event doesn't bring the notice back either.
    await v.emit('speech:status', none);
    await v.settle();
    expect(v.q('speech-notice')).toBeNull();
    expect(
      v.calls.some(
        (c) =>
          c.channel === 'speech:status' &&
          !(c.req as { extensions?: string[] })?.extensions,
      ),
    ).toBe(false);
    v.unmount();
  });
});

describe('echo on its bundled copy', () => {
  it('shows a small lowercase notice when the host reports the fallback, on and off', async () => {
    for (const enabled of [true, false]) {
      const v = await mount(async () => installed, {
        modules: { echo: { enabled, bundledFallback: true } },
      });
      const n = v.q('echo-bundled-notice');
      expect(n?.textContent).toBe(
        "flow is using the copy built into qrtz: its update couldn't start",
      );
      expect(n?.textContent).toBe(n?.textContent?.toLowerCase());
      v.unmount();
    }
  });

  it('shows nothing without it, and the consent says mb', async () => {
    const v = await mount(async () => installed);
    expect(v.q('echo-bundled-notice')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bMB\b/);
    v.unmount();
  });
});

describe('flow history copy and delete (QRT-402)', () => {
  const entry = {
    id: 't1',
    at: '2026-12-08T17:00:00.000Z',
    text: 'hello from flow',
    engine: 'on-device',
    latency: {},
  };
  it('a failed copy shows the error instead of failing silently', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [entry],
      'talk:copy': async () => {
        throw new Error('clipboard unavailable');
      },
    });
    expect(v.q('talk-error')).toBeNull();
    await act(async () => v.q('talk-entry')!.click());
    await v.settle();
    expect(v.calls.some((c) => c.channel === 'talk:copy')).toBe(true);
    expect(v.q('talk-error')?.textContent).toContain(
      "couldn't copy that dictation",
    );
    expect(document.body.textContent).not.toContain('copied');
    v.unmount();
  });
});

describe('flow snippets (QRT-426)', () => {
  const type = (input: HTMLElement, value: string) =>
    act(async () => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('adds a snippet to talk.snippets and lists it', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:set-snippets': async (req) =>
        (req as { snippets: unknown[] }).snippets,
    });
    expect(v.q('talk-snippets')?.textContent).toContain('say a short cue');
    expect(v.q('talk-snippet-list')).toBeNull();
    const add = v.q('talk-snippet-add') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await type(v.q('talk-snippet-say')!, '  my   calendar link ');
    await type(v.q('talk-snippet-text')!, 'https://cal.com/jared');
    expect(add.disabled).toBe(false);
    await act(async () => add.click());
    await v.settle();
    const sets = v.calls.filter((c) => c.channel === 'talk:set-snippets');
    expect(sets.map((c) => c.req)).toEqual([
      {
        snippets: [{ say: 'my calendar link', text: 'https://cal.com/jared' }],
      },
    ]);
    // Flow's view never writes config itself (the host refuses it); the dedicated channel carries the list.
    expect(v.calls.some((c) => c.channel === 'config:set')).toBe(false);
    expect(v.q('talk-snippet-list')?.textContent).toContain(
      'https://cal.com/jared',
    );
    expect((v.q('talk-snippet-say') as HTMLInputElement).value).toBe('');
    v.unmount();
  });

  it('refuses a cue you already have, and removes one', async () => {
    const v = await mount(
      async () => installed,
      {
        talk: {
          snippets: [
            { say: 'sign off', text: 'Best, Jared' },
            { say: 'my email', text: 'j@qrtz.ai' },
          ],
        },
      },
      undefined,
      {
        'talk:set-snippets': async (req) =>
          (req as { snippets: unknown[] }).snippets,
      },
    );
    expect(
      v.q('talk-snippet-list')?.querySelectorAll('[data-testid="talk-snippet"]')
        .length,
    ).toBe(2);
    await type(v.q('talk-snippet-say')!, 'Sign Off');
    await type(v.q('talk-snippet-text')!, 'x');
    expect((v.q('talk-snippet-add') as HTMLButtonElement).disabled).toBe(true);
    expect(v.q('talk-snippet-problem')?.textContent).toBe(
      'you already have that one',
    );
    await act(async () =>
      v
        .q('talk-snippet-list')!
        .querySelector<HTMLElement>('[aria-label="remove snippet sign off"]')!
        .click(),
    );
    await v.settle();
    const last = v.calls
      .filter((c) => c.channel === 'talk:set-snippets')
      .at(-1);
    expect(last?.req).toEqual({
      snippets: [{ say: 'my email', text: 'j@qrtz.ai' }],
    });
    v.unmount();
  });
});

describe('flow dictionary import (QRT-405)', () => {
  it('pastes a list, previews it, and saves the merged dictionary', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:dictionary': async () => [{ term: 'qrtz', aliases: [] }],
      'talk:set-dictionary': async (req) =>
        (req as { entries: unknown[] }).entries,
    });
    expect(v.q('talk-import')).toBeNull();
    await act(async () => v.q('talk-term-import')!.click());
    const apply = v.q('talk-import-apply') as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    const area = v.q('talk-import-text') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(area, 'cue arts -> qrtz\nParakeet\nBozniak');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(v.q('talk-import-summary')?.textContent).toBe(
      'adds 2 words · 1 word gets new spellings',
    );
    expect(apply.disabled).toBe(false);
    await act(async () => apply.click());
    await v.settle();
    expect(
      v.calls
        .filter((c) => c.channel === 'talk:set-dictionary')
        .map((c) => c.req),
    ).toEqual([
      {
        entries: [
          { term: 'qrtz', aliases: ['cue arts'] },
          { term: 'Parakeet', aliases: [] },
          { term: 'Bozniak', aliases: [] },
        ],
      },
    ]);
    expect(v.q('talk-import')).toBeNull();
    expect(
      v.q('talk-dictionary')!.querySelectorAll('[data-testid="talk-term"]')
        .length,
    ).toBe(3);
    v.unmount();
  });
});

describe('flow history search and today line (QRT-394)', () => {
  const entry = (id: string, text: string, app: string, ago = 0) => ({
    id,
    at: Date.now() - ago,
    text,
    engine: 'on-device',
    durationMs: 30_000,
    latency: {},
    app,
  });
  it("filters history as you type and shows today's words", async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [
        entry('a', 'ship the build on friday', 'Slack'),
        entry('b', 'remind me to call Grace', 'Notes'),
      ],
    });
    expect(v.q('talk-history')?.textContent).toContain('today · 10 words');
    const rows = () =>
      v.q('talk-history')!.querySelectorAll('[data-testid="talk-entry"]');
    expect(rows().length).toBe(2);
    const search = v.q('talk-history-search')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(search, 'GRACE');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(rows().length).toBe(1);
    expect(rows()[0]!.textContent).toContain('call Grace');
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(search, 'monday');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(rows().length).toBe(0);
    expect(v.q('talk-history')?.textContent).toContain('no dictations match');
    expect(v.q('talk-history')?.textContent).not.toContain(
      'nothing dictated yet',
    );
    v.unmount();
  });
  it('shows no search and no today line with no history', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [],
    });
    expect(v.q('talk-history-search')).toBeNull();
    expect(v.q('talk-history')?.textContent).not.toContain('today ·');
    expect(v.q('talk-history')?.textContent).toContain('nothing dictated yet');
    // QRT-404: with nothing today, the line says how to start, with the default keys.
    expect(v.q('talk-history')?.textContent).toContain(
      'hold fn to talk in any app, or press',
    );
    v.unmount();
  });
  it('names the hold key you picked, not a hard-coded fn (QRT-404)', async () => {
    const v = await mount(
      async () => installed,
      { talk: { pushKey: 'right-command', toggleHotkey: '' } },
      undefined,
      { 'talk:history': async () => [] },
    );
    expect(v.q('talk-history')?.textContent).toContain(
      'hold right ⌘ to talk in any app',
    );
    expect(v.q('talk-history')?.textContent).not.toContain('press');
    v.unmount();
  });
});

describe('flow history: fix a word (QRT-428)', () => {
  const entry = {
    id: 't1',
    at: '2026-12-10T17:00:00.000Z',
    text: 'send it to cue arts today',
    engine: 'on-device',
    latency: {},
  };
  const type = (input: HTMLElement, value: string) =>
    act(async () => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const openFix = async (v: Awaited<ReturnType<typeof mount>>) => {
    await act(async () => {
      v.q('talk-entry')!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
      );
    });
    const item = document.querySelector<HTMLElement>(
      '[data-testid="talk-entry-fix"]',
    );
    expect(item?.textContent).toBe('fix a word');
    await act(async () => item!.click());
  };

  it('teaches the dictionary what flow heard, from the history menu', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [entry],
      'talk:dictionary': async () => [{ term: 'flow', aliases: [] }],
      'talk:set-dictionary': async (req) =>
        (req as { entries: unknown[] }).entries,
    });
    expect(v.q('talk-fix')).toBeNull();
    await openFix(v);
    const apply = v.q('talk-fix-apply') as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    await type(v.q('talk-fix-heard')!, 'cue art');
    await type(v.q('talk-fix-written')!, 'qrtz');
    expect(v.q('talk-fix-preview')?.textContent).toBe(
      '"cue art" isn\'t in this dictation',
    );
    expect(apply.disabled).toBe(true);
    await type(v.q('talk-fix-heard')!, 'cue arts');
    expect(v.q('talk-fix-preview')?.textContent).toBe('send it to qrtz today');
    expect(apply.disabled).toBe(false);
    await act(async () => apply.click());
    await v.settle();
    expect(
      v.calls
        .filter((c) => c.channel === 'talk:set-dictionary')
        .map((c) => c.req),
    ).toEqual([
      {
        entries: [
          { term: 'flow', aliases: [] },
          { term: 'qrtz', aliases: ['cue arts'] },
        ],
      },
    ]);
    expect(v.q('talk-fix')).toBeNull();
    // The dictionary shows the new word with what flow heard.
    expect(v.q('talk-dictionary')?.textContent).toContain('cue arts');
    // Nothing was copied: the fix only teaches flow.
    expect(v.calls.some((c) => c.channel === 'talk:copy')).toBe(false);
    v.unmount();
  });

  it('a failed save says so and keeps the panel open', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [entry],
      'talk:set-dictionary': async () => {
        throw new Error('nope');
      },
    });
    await openFix(v);
    await type(v.q('talk-fix-heard')!, 'cue arts');
    await type(v.q('talk-fix-written')!, 'qrtz');
    await act(async () => (v.q('talk-fix-apply') as HTMLButtonElement).click());
    await v.settle();
    expect(v.q('talk-error')?.textContent).toContain(
      "couldn't teach flow that word",
    );
    expect(v.q('talk-fix')).not.toBeNull();
    await act(async () => v.q('talk-fix-cancel')!.click());
    expect(v.q('talk-fix')).toBeNull();
    v.unmount();
  });
});

describe('flow dictionary never overwrites words it could not load (QRT-452)', () => {
  const type = (input: HTMLElement, value: string) =>
    act(async () => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('a failed load says so and nothing can save over the dictionary', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:dictionary': async () => {
        throw new Error('nope');
      },
      'talk:set-dictionary': async (req) =>
        (req as { entries: unknown[] }).entries,
    });
    expect(v.q('talk-error')?.textContent).toContain(
      "couldn't load the dictionary",
    );
    await type(v.q('talk-term-input')!, 'Parakeet');
    const add = v.q('talk-term-add') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    // Submitting the form anyway (Return in the input) writes nothing and keeps what was typed.
    await act(async () => {
      add.closest('form')?.requestSubmit();
    });
    await act(async () => v.q('talk-term-import')!.click());
    expect((v.q('talk-import-apply') as HTMLButtonElement).disabled).toBe(true);
    await v.settle();
    expect(v.calls.some((c) => c.channel === 'talk:set-dictionary')).toBe(
      false,
    );
    expect((v.q('talk-term-input') as HTMLInputElement).value).toBe('Parakeet');
    v.unmount();
  });

  it('once loaded, a new word is added to the saved ones', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:dictionary': async () => [{ term: 'qrtz', aliases: ['cue arts'] }],
      'talk:set-dictionary': async (req) =>
        (req as { entries: unknown[] }).entries,
    });
    await type(v.q('talk-term-input')!, 'Parakeet');
    const add = v.q('talk-term-add') as HTMLButtonElement;
    expect(add.disabled).toBe(false);
    await act(async () => add.click());
    await v.settle();
    expect(
      v.calls
        .filter((c) => c.channel === 'talk:set-dictionary')
        .map((c) => c.req),
    ).toEqual([
      {
        entries: [
          { term: 'qrtz', aliases: ['cue arts'] },
          { term: 'Parakeet', aliases: [] },
        ],
      },
    ]);
    v.unmount();
  });
});

describe('flow history says so when it could not be loaded (QRT-457)', () => {
  const entry = {
    id: 't1',
    at: '2026-12-08T17:00:00.000Z',
    text: 'hello from flow',
    engine: 'on-device',
    latency: {},
  };
  it('a failed first load says "couldn\'t load history" once, with the reason and try again (QRT-464)', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => {
        throw new Error('nope');
      },
    });
    await v.settle();
    expect(v.q('talk-error')).toBeNull();
    const empty = v.q('empty-state');
    expect(empty?.textContent).toContain("couldn't load history");
    expect(empty?.textContent).toContain('nope');
    expect(v.q('talk-history-retry')?.textContent).toBe('try again');
    expect(v.q('talk-history')?.textContent).not.toContain(
      'nothing dictated yet',
    );
    v.unmount();
  });

  it('an empty history that loaded still says "nothing dictated yet"', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [],
    });
    await v.settle();
    expect(v.q('talk-history')?.textContent).toContain('nothing dictated yet');
    expect(v.q('talk-error')).toBeNull();
    v.unmount();
  });

  it('a later load that works shows the history and clears the message', async () => {
    let fail = true;
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => {
        if (fail) throw new Error('nope');
        return [entry];
      },
    });
    await v.settle();
    expect(v.q('talk-history')?.textContent).toContain("couldn't load history");
    fail = false;
    await v.emit('talk:history-changed', {});
    await v.settle();
    const section = v.q('talk-history')?.textContent ?? '';
    expect(section).not.toContain("couldn't load history");
    expect(section).toContain('hello from flow');
    expect(v.q('talk-error')).toBeNull();
    v.unmount();
  });

  it('"try again" on the failed state loads the history again (QRT-460)', async () => {
    let fail = true;
    let calls = 0;
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => {
        calls += 1;
        if (fail) throw new Error('nope');
        return [entry];
      },
    });
    await v.settle();
    const retry = v.q('talk-history-retry') as HTMLButtonElement | null;
    expect(retry?.textContent).toBe('try again');
    const before = calls;
    fail = false;
    await act(async () => retry!.click());
    await v.settle();
    expect(calls).toBe(before + 1);
    expect(v.q('talk-history')?.textContent).toContain('hello from flow');
    expect(v.q('talk-history-retry')).toBeNull();
    expect(v.q('talk-error')).toBeNull();
    v.unmount();
  });

  it('a failed retry shows the callout, and a later load clears both (QRT-464)', async () => {
    let fail = true;
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => {
        if (fail) throw new Error('disk is busy');
        return [entry];
      },
    });
    await v.settle();
    expect(v.q('talk-error')).toBeNull();
    expect(v.q('empty-state')?.textContent).toContain('disk is busy');
    await act(async () => v.q('talk-history-retry')!.click());
    await v.settle();
    expect(v.q('talk-error')?.textContent).toContain("couldn't load history");
    expect(v.q('talk-error')?.textContent).toContain('disk is busy');
    expect(v.q('empty-state')?.textContent).toContain("couldn't load history");
    expect(v.q('talk-history-retry')).not.toBeNull();
    fail = false;
    await act(async () => v.q('talk-history-retry')!.click());
    await v.settle();
    expect(v.q('talk-error')).toBeNull();
    expect(v.q('empty-state')).toBeNull();
    const section = v.q('talk-history')?.textContent ?? '';
    expect(section).toContain('hello from flow');
    expect(section).not.toContain("couldn't load history");
    expect(section).not.toContain('disk is busy');
    v.unmount();
  });

  it('an empty history that loaded has no "try again"', async () => {
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => [],
    });
    await v.settle();
    expect(v.q('talk-history-retry')).toBeNull();
    v.unmount();
  });

  it('a failed reload keeps the dictations already shown', async () => {
    let fail = false;
    const v = await mount(async () => installed, {}, undefined, {
      'talk:history': async () => {
        if (fail) throw new Error('nope');
        return [entry];
      },
    });
    await v.settle();
    expect(v.q('talk-history')?.textContent).toContain('hello from flow');
    fail = true;
    await v.emit('talk:history-changed', {});
    await v.settle();
    expect(v.q('talk-history')?.textContent).toContain('hello from flow');
    expect(v.q('talk-error')?.textContent).toContain("couldn't load history");
    v.unmount();
  });
});
