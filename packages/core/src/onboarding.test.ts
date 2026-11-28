import { describe, expect, it } from 'vitest';
import {
  finishLabel,
  flowStep,
  heardSince,
  pushKeyLabel,
  setupModel,
  setupModelProgress,
  snapStep,
  snapTryShortcut,
  toggleKeyLabel,
  windowSnapped,
  type SetupSpeech,
} from './onboarding';

const speech = (
  installed: string | null,
  state = 'idle',
  done = 0,
  total = 0,
  configured = true,
): SetupSpeech => ({
  configured,
  installed,
  download: { state, done, total },
});

describe('setupModel (QRT-384)', () => {
  it('reads the scoped speech status as one word', () => {
    expect(setupModel(null)).toBe('checking');
    expect(setupModel(speech(null))).toBe('missing');
    expect(setupModel(speech('1.0.0'))).toBe('ready');
    for (const s of ['checking', 'downloading', 'paused', 'installing'])
      expect(setupModel(speech(null, s))).toBe('downloading');
    // An update downloading over an installed model still reads busy, not ready.
    expect(setupModel(speech('1.0.0', 'downloading'))).toBe('downloading');
    expect(setupModel(speech(null, 'error'))).toBe('error');
    expect(setupModel(speech(null, 'idle', 0, 0, false))).toBe('unavailable');
  });
  it('progress only while downloading with a known size', () => {
    expect(setupModelProgress(speech(null, 'downloading', 50, 200))).toBe(0.25);
    expect(setupModelProgress(speech(null, 'downloading', 0, 0))).toBeNull();
    expect(setupModelProgress(speech(null, 'installing', 5, 10))).toBeNull();
    expect(setupModelProgress(null)).toBeNull();
  });
});

describe('flowStep (QRT-384)', () => {
  const base = {
    on: true,
    model: 'missing' as const,
    mic: 'not-determined',
    ax: 'denied',
    started: false,
    heard: false,
  };
  it('a fresh install starts at one press', () => {
    expect(flowStep(base)).toBe('start');
  });
  it('after the press, or with the model already coming: the microphone', () => {
    expect(flowStep({ ...base, started: true })).toBe('microphone');
    expect(flowStep({ ...base, model: 'downloading' })).toBe('microphone');
    expect(flowStep({ ...base, model: 'ready' })).toBe('microphone');
    expect(flowStep({ ...base, mic: 'denied', model: 'ready' })).toBe(
      'microphone',
    );
  });
  it('then accessibility, then the model, then try it, then done', () => {
    const mic = { ...base, started: true, mic: 'granted' };
    expect(flowStep(mic)).toBe('accessibility');
    const ax = { ...mic, ax: 'granted' };
    expect(flowStep({ ...ax, model: 'downloading' })).toBe('model');
    expect(flowStep({ ...ax, model: 'error' })).toBe('model');
    expect(flowStep({ ...ax, model: 'ready' })).toBe('try');
    expect(flowStep({ ...ax, model: 'ready', heard: true })).toBe('done');
  });
  it('a permission macOS has no switch for counts as granted', () => {
    expect(
      flowStep({
        ...base,
        mic: 'unsupported',
        ax: 'unsupported',
        model: 'ready',
      }),
    ).toBe('try');
  });
  it('flow switched off: no step at all', () => {
    expect(flowStep({ ...base, on: false, heard: true })).toBe('off');
  });
});

describe('snapStep (QRT-384)', () => {
  it('accessibility, then starting or try, then done', () => {
    const b = { on: true, ax: 'denied', running: true, snapped: false };
    expect(snapStep(b)).toBe('accessibility');
    expect(snapStep({ ...b, ax: 'granted' })).toBe('try');
    // Not read yet: assume running (no flash of "starting").
    expect(snapStep({ ...b, ax: 'granted', running: null })).toBe('try');
    expect(snapStep({ ...b, ax: 'granted', running: false })).toBe('starting');
    expect(snapStep({ ...b, ax: 'granted', snapped: true })).toBe('done');
    expect(snapStep({ ...b, on: false })).toBe('off');
  });
});

describe('the try-it keys (QRT-384)', () => {
  it("shows the shortcut snap actually holds, else left half's default", () => {
    expect(snapTryShortcut({ leftHalf: 'ctrl+alt+left' })).toEqual({
      action: 'leftHalf',
      keys: '⌃⌥ left',
    });
    expect(snapTryShortcut({ rightHalf: 'alt+cmd+right' })).toEqual({
      action: 'rightHalf',
      keys: '⌥⌘ right',
    });
    expect(snapTryShortcut({})).toEqual({
      action: 'leftHalf',
      keys: '⌥⌘ left',
    });
    expect(snapTryShortcut(null).keys).toBe('⌥⌘ left');
  });
  it("names flow's hold key, and its toggle shortcut when there is no hold key", () => {
    expect(pushKeyLabel(undefined)).toBe('fn');
    expect(pushKeyLabel('fn')).toBe('fn');
    expect(pushKeyLabel('right-option')).toBe('right ⌥');
    expect(pushKeyLabel('right-command')).toBe('right ⌘');
    expect(pushKeyLabel('')).toBeNull();
    expect(toggleKeyLabel('CommandOrControl+Shift+Space')).toBe('⇧⌘ space');
    expect(toggleKeyLabel('')).toBeNull();
  });
});

describe('the try-it checks (QRT-384)', () => {
  it('only a finished dictation with text after the step opened counts', () => {
    expect(heardSince({ at: 10, text: 'hi' }, 5)).toBe(true);
    expect(heardSince({ at: 4, text: 'hi' }, 5)).toBe(false);
    expect(heardSince({ at: 10, text: '  ' }, 5)).toBe(false);
    expect(heardSince(undefined, 5)).toBe(false);
  });
  it('a real resize counts, a move or a jitter does not', () => {
    expect(windowSnapped({ w: 1100, h: 760 }, { w: 720, h: 875 })).toBe(true);
    expect(windowSnapped({ w: 1100, h: 760 }, { w: 1100, h: 760 })).toBe(false);
    expect(windowSnapped({ w: 1100, h: 760 }, { w: 1102, h: 759 })).toBe(false);
    expect(windowSnapped(null, { w: 1, h: 1 })).toBe(false);
  });
  it('the finish button opens qrtz once both steps are through, else finishes later', () => {
    expect(finishLabel('done', 'done')).toBe('open qrtz');
    expect(finishLabel('off', 'done')).toBe('open qrtz');
    expect(finishLabel('try', 'done')).toBe('finish later');
    expect(finishLabel('done', 'accessibility')).toBe('finish later');
  });
});
