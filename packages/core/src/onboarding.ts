import {
  SNAP_DEFAULT_SHORTCUTS,
  shortcutSymbols,
  type SnapAction,
} from './snap';

/**
 * QRT-384: the first-run setup's steps, as data. One screen with two steps, flow then snap; each step asks for one
 * thing at a time, says why in one sentence, and moves on by itself when the live state changes (no relaunch).
 * Pure functions here; the screen (apps/desktop `Onboarding.tsx`) and the two module steps (`@qrtz/feature-talk/setup`,
 * `@qrtz/feature-snap/setup`) render them.
 */

/** A macOS permission's live state as `permissions:get` reports it ('granted', 'denied', 'not-determined', …). */
export type LivePermission = string | undefined;

/** Where flow's speech model stands, from `speech:status` scoped to echo. `null` status: still reading. */
export type SetupModel =
  | 'checking'
  | 'missing'
  | 'downloading'
  | 'ready'
  | 'error'
  | 'unavailable';

/** The slice of `SpeechSetupStatus` the setup reads. */
export interface SetupSpeech {
  configured: boolean;
  installed: string | null;
  download: { state: string; done: number; total: number; error?: string };
}

const BUSY = new Set(['checking', 'downloading', 'paused', 'installing']);

export function setupModel(s: SetupSpeech | null | undefined): SetupModel {
  if (!s) return 'checking';
  if (!s.configured) return 'unavailable';
  if (BUSY.has(s.download.state)) return 'downloading';
  if (s.installed) return 'ready';
  if (s.download.state === 'error') return 'error';
  return 'missing';
}

/** 0..1 while downloading with a known size, else null (a spinner). */
export function setupModelProgress(
  s: SetupSpeech | null | undefined,
): number | null {
  if (!s || s.download.state !== 'downloading' || !s.download.total)
    return null;
  return Math.max(0, Math.min(1, s.download.done / s.download.total));
}

/**
 * flow's step, in the order a first run meets them:
 * - `start`: nothing begun. One press downloads the speech model (in the background) and asks for the microphone.
 * - `microphone`: the model is coming (or here); the microphone isn't allowed yet.
 * - `accessibility`: flow types where the cursor is, so it needs accessibility (the same grant snap uses).
 * - `model`: both allowed; the speech model is still on its way (progress shows; nothing waits on the user).
 * - `try`: everything is ready: hold the key and say something.
 * - `done`: flow heard the user once.
 * - `off`: flow is switched off (or not installed): the step isn't shown.
 */
export type FlowStep =
  | 'off'
  | 'start'
  | 'microphone'
  | 'accessibility'
  | 'model'
  | 'try'
  | 'done';

export function flowStep(i: {
  on: boolean;
  model: SetupModel;
  mic: LivePermission;
  ax: LivePermission;
  /** The user pressed "set up flow" in this run of the screen. */
  started: boolean;
  /** flow heard something since the screen opened. */
  heard: boolean;
}): FlowStep {
  if (!i.on) return 'off';
  if (i.heard) return 'done';
  const micOk = granted(i.mic);
  const modelBegun = i.model === 'downloading' || i.model === 'ready';
  if (!micOk) return i.started || modelBegun ? 'microphone' : 'start';
  if (!granted(i.ax)) return 'accessibility';
  if (i.model !== 'ready') return 'model';
  return 'try';
}

/**
 * snap's step:
 * - `off`: snap is switched off: the step isn't shown.
 * - `accessibility`: snap moves windows with qrtz's accessibility grant (one grant for every app).
 * - `starting`: allowed, but snap's helper isn't up yet (it starts with qrtz while snap is on).
 * - `try`: press the shortcut to snap this window.
 * - `done`: this window moved.
 */
export type SnapStep = 'off' | 'accessibility' | 'starting' | 'try' | 'done';

export function snapStep(i: {
  on: boolean;
  ax: LivePermission;
  running: boolean | null;
  snapped: boolean;
}): SnapStep {
  if (!i.on) return 'off';
  if (i.snapped) return 'done';
  if (!granted(i.ax)) return 'accessibility';
  if (i.running === false) return 'starting';
  return 'try';
}

/** The snap actions the try-it offers, in order: the first one snap actually holds is shown. */
const TRY_ACTIONS: readonly SnapAction[] = [
  'leftHalf',
  'rightHalf',
  'fullscreen',
];

/**
 * The shortcut the snap try-it shows: the first of left half / right half / fullscreen that snap holds (its live
 * `registered`), else left half's default (snap's status isn't read yet). Symbols as snap's page shows them.
 */
export function snapTryShortcut(
  registered: Record<string, string> | null | undefined,
): {
  action: SnapAction;
  keys: string;
} {
  for (const a of TRY_ACTIONS) {
    const b = registered?.[a];
    if (b) return { action: a, keys: shortcutSymbols(b) };
  }
  return {
    action: 'leftHalf',
    keys: shortcutSymbols(SNAP_DEFAULT_SHORTCUTS.leftHalf),
  };
}

/** flow's push-to-talk key, as words for "hold fn and say something". '' (no hold key): null. */
export function pushKeyLabel(key: string | undefined): string | null {
  switch (key ?? 'fn') {
    case 'fn':
      return 'fn';
    case 'right-option':
      return 'right ⌥';
    case 'right-command':
      return 'right ⌘';
    case 'right-control':
      return 'right ⌃';
    default:
      return null;
  }
}

/** "⌃⇧ space"-style words for flow's toggle shortcut (Electron accelerator), for when there is no hold key. */
export function toggleKeyLabel(accel: string | undefined): string | null {
  if (!accel) return null;
  const map: Record<string, string> = {
    commandorcontrol: 'cmd',
    cmdorctrl: 'cmd',
    command: 'cmd',
    cmd: 'cmd',
    control: 'ctrl',
    ctrl: 'ctrl',
    option: 'alt',
    alt: 'alt',
    shift: 'shift',
  };
  const parts = accel.split('+').map((p) => p.trim());
  const key = (parts.pop() ?? '').toLowerCase();
  const mods = parts.map((p) => map[p.toLowerCase()] ?? p.toLowerCase());
  return shortcutSymbols([...mods, key].join('+'));
}

/**
 * True when a `talk:state` (or the history) shows a dictation that finished after `since` with some text: flow heard
 * the user. Only finished dictations count, never the live partial.
 */
export function heardSince(
  last: { at: number; text: string } | undefined | null,
  since: number,
): boolean {
  return !!last && last.at >= since && last.text.trim().length > 0;
}

/**
 * True when this window's size changed by more than a few pixels since the snap try-it showed (snap resized it).
 * Moving the window alone never counts, and neither does a 1-2 px jitter.
 */
export function windowSnapped(
  from: { w: number; h: number } | null,
  now: { w: number; h: number },
): boolean {
  if (!from) return false;
  return Math.abs(from.w - now.w) > 8 || Math.abs(from.h - now.h) > 8;
}

/** The primary button at the bottom: "open qrtz" once both steps are through, else "finish later". */
export function finishLabel(flow: FlowStep, snap: SnapStep): string {
  const through = (s: string) => s === 'done' || s === 'off';
  return through(flow) && through(snap) ? 'open qrtz' : 'finish later';
}

function granted(p: LivePermission): boolean {
  return p === 'granted' || p === 'unsupported';
}
