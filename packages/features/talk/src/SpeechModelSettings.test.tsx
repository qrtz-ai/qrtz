// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { QrtzClient, UltraModelState } from '@qrtz/core';
import { QrtzClientProvider } from '@qrtz/core/react';
import { ThemeProvider } from '@qrtz/ui';
import {
  SpeechModelSettings,
  speechModelNote,
  ultraFailureReason,
} from './SpeechModelSettings';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const SIZE = 632_162_964;
const state = (s: Partial<UltraModelState>): UltraModelState => ({
  state: 'not_installed',
  sizeBytes: SIZE,
  done: 0,
  total: 0,
  error: null,
  ...s,
});

function mount(
  value: 'standard' | 'ultra' | undefined,
  answer: (channel: string, req: unknown) => UltraModelState,
) {
  const calls: { channel: string; req: unknown }[] = [];
  const client = {
    subApp: 'talk',
    invoke: async (channel: string, req: unknown) => {
      calls.push({ channel, req });
      return answer(channel, req);
    },
    on: () => () => {},
  } as unknown as QrtzClient;
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  const render = () =>
    act(async () =>
      root.render(
        <ThemeProvider mode="light">
          <QrtzClientProvider client={client}>
            <SpeechModelSettings value={value} />
          </QrtzClientProvider>
        </ThemeProvider>,
      ),
    );
  const q = <T extends HTMLElement = HTMLElement>(id: string) =>
    el.querySelector<T>(`[data-testid="${id}"]`);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  return { calls, el, root, render, q, settle };
}

describe("flow's speech model (QRT-388)", () => {
  it('defaults to parakeet v2 and says ultra downloads only when picked', async () => {
    const m = mount(undefined, () => state({}));
    await m.render();
    await m.settle();
    const pick = m.q<HTMLSelectElement>('talk-speech-model')!;
    expect(pick.value).toBe('standard');
    expect(pick.textContent).toContain('parakeet ultra · 632 mb');
    expect(m.q('talk-speech-model-note')?.textContent).toContain(
      'downloads (632 mb) only if you pick it',
    );
    expect(m.calls.map((c) => c.channel)).toEqual(['talk:ultra-model']);
    expect(m.q('talk-ultra-delete')).toBeNull();
    m.root.unmount();
  });

  it('picking ultra asks the host (which writes the setting and starts the download) and shows progress', async () => {
    const m = mount('standard', (channel) =>
      channel === 'talk:ultra-model-use'
        ? state({ state: 'downloading', done: SIZE / 4, total: SIZE })
        : state({}),
    );
    await m.render();
    await m.settle();
    const pick = m.q<HTMLSelectElement>('talk-speech-model')!;
    await act(async () => {
      pick.value = 'ultra';
      pick.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await m.settle();
    expect(
      m.calls.find((c) => c.channel === 'talk:ultra-model-use')?.req,
    ).toEqual({
      ultra: true,
    });
    // Never module:set-settings: the host writes talk.speechModel with the download.
    expect(m.calls.some((c) => c.channel === 'module:set-settings')).toBe(
      false,
    );
    expect(m.q('talk-ultra-progress')?.getAttribute('aria-valuenow')).toBe(
      '25',
    );
    expect(m.q('talk-speech-model-note')?.textContent).toContain(
      "158 mb of 632 mb. flow keeps using parakeet v2 until it's done",
    );
    expect(m.q('talk-ultra-delete')?.textContent).toBe('cancel download');
    m.root.unmount();
  });

  it('switching back to v2 keeps the download; delete frees it and goes back to v2', async () => {
    let installed = true;
    const m = mount('ultra', (channel) => {
      if (channel === 'talk:ultra-model-delete') installed = false;
      return state({ state: installed ? 'installed' : 'not_installed' });
    });
    await m.render();
    await m.settle();
    expect(m.q('talk-speech-model-note')?.textContent).toContain(
      'flow uses parakeet ultra',
    );
    const pick = m.q<HTMLSelectElement>('talk-speech-model')!;
    await act(async () => {
      pick.value = 'standard';
      pick.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await m.settle();
    expect(
      m.calls.find((c) => c.channel === 'talk:ultra-model-use')?.req,
    ).toEqual({
      ultra: false,
    });
    expect(m.q('talk-speech-model-note')?.textContent).toContain(
      'switching back is instant',
    );
    expect(m.q('talk-ultra-delete')?.textContent).toBe('delete parakeet ultra');
    await act(async () => m.q('talk-ultra-delete')!.click());
    await m.settle();
    expect(m.calls.some((c) => c.channel === 'talk:ultra-model-delete')).toBe(
      true,
    );
    expect(m.q('talk-ultra-delete')).toBeNull();
    expect(m.q<HTMLSelectElement>('talk-speech-model')!.value).toBe('standard');
    m.root.unmount();
  });

  it('a failed download says why and offers a retry', async () => {
    const m = mount('ultra', () =>
      state({ state: 'failed', error: 'checksum' }),
    );
    await m.render();
    await m.settle();
    expect(m.q('talk-ultra-failed')?.textContent).toContain(
      "parakeet ultra didn't download: a downloaded file didn't match what we expected, so it wasn't used. flow keeps using parakeet v2.",
    );
    await act(async () => m.q('talk-ultra-retry')!.click());
    expect(
      m.calls.find((c) => c.channel === 'talk:ultra-model-use')?.req,
    ).toEqual({
      ultra: true,
    });
    m.root.unmount();
  });

  it('ultra picked but not downloaded (quit mid-download) offers the download again (QRT-391)', async () => {
    const m = mount('ultra', (channel) =>
      channel === 'talk:ultra-model-use'
        ? state({ state: 'downloading', done: 0, total: SIZE })
        : state({}),
    );
    await m.render();
    await m.settle();
    expect(m.q<HTMLSelectElement>('talk-speech-model')!.value).toBe('ultra');
    expect(m.q('talk-ultra-download')?.textContent).toBe(
      'download parakeet ultra',
    );
    await act(async () => m.q('talk-ultra-download')!.click());
    await m.settle();
    expect(
      m.calls.find((c) => c.channel === 'talk:ultra-model-use')?.req,
    ).toEqual({
      ultra: true,
    });
    expect(m.q('talk-ultra-download')).toBeNull();
    expect(m.q('talk-ultra-progress')).not.toBeNull();
    m.root.unmount();
  });

  it('parakeet v2 picked never shows the ultra download button', async () => {
    const m = mount('standard', () => state({}));
    await m.render();
    await m.settle();
    expect(m.q('talk-ultra-download')).toBeNull();
    m.root.unmount();
  });

  it('the note covers every state', () => {
    expect(speechModelNote('ultra', null)).toBe('');
    expect(speechModelNote('ultra', state({}))).toContain(
      "isn't downloaded yet (632 mb)",
    );
    expect(speechModelNote('ultra', state({ state: 'failed' }))).toBe('');
  });
});

describe('ultraFailureReason (QRT-399)', () => {
  it('says why in words, never the raw code', () => {
    for (const code of [
      'network',
      'checksum',
      'busy',
      'paused',
      'download.failed',
      'something-new',
      null,
      undefined,
    ]) {
      const r = ultraFailureReason(code);
      expect(r.length).toBeGreaterThan(0);
      expect(r).toBe(r.toLowerCase());
      if (code) expect(r).not.toContain(code);
    }
    expect(ultraFailureReason('network')).toContain(
      "couldn't reach the download server",
    );
    expect(ultraFailureReason('download.failed')).toBe('something went wrong');
  });
});
