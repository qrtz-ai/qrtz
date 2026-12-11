import { pushKeyLabel, toggleKeyLabel, type TalkEntry } from '@qrtz/core';

/** `elevenlabs` only appears in history from before the cloud engine was removed (ADR 0076). */
const ENGINE: Record<TalkEntry['engine'], string> = {
  elevenlabs: 'elevenlabs',
  'on-device': 'on-device',
};

/** "10:42 · Notes · on-device · 412 ms" (latency = key-up → text in the app). */
export function entryMeta(e: TalkEntry, locale?: string): string {
  const time = new Date(e.at).toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const parts = [time];
  if (e.app) parts.push(e.app);
  parts.push(e.failover ? `${ENGINE[e.engine]} (fallback)` : ENGINE[e.engine]);
  const ms = e.latency.insertedMs ?? e.latency.finalMs;
  if (ms !== undefined) parts.push(`${Math.round(ms)} ms`);
  return parts.join(' · ');
}

/** The dictionary's limits (packages/core/src/talk/contract.ts `DictionaryEntry`, `talk:set-dictionary`). */
const MAX_TERMS = 500;
const MAX_ALIASES = 10;
const fits = (s: string) => s.length >= 1 && s.length <= 80;

/** One pasted line as a dictionary entry, or null when it isn't one (blank, a comment, too long). */
function lineEntries(
  line: string,
): { term: string; aliases: string[] }[] | null {
  const l = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
  if (!l || l.startsWith('#')) return [];
  const list = (s: string) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  let out: { term: string; aliases: string[] }[];
  if (l.includes('=') && !/=>/.test(l)) {
    // flow's own shape: "qrtz = cue arts, cue artz" (written = heard).
    const t = parseTerm(l);
    out = t ? [t] : [];
  } else {
    // A replacement list from another app: "cue arts -> qrtz" / "cue arts → qrtz" (heard → written).
    const arrow = /^(.+?)\s*(?:->|=>|→)\s*(.+)$/.exec(l);
    out = arrow
      ? [{ term: arrow[2]!.trim(), aliases: list(arrow[1]!) }]
      : // A plain word list: one per line, or several on a line with commas.
        list(l).map((term) => ({ term, aliases: [] }));
  }
  if (
    !out.length ||
    out.some(
      (e) =>
        !fits(e.term) ||
        e.aliases.length > MAX_ALIASES ||
        !e.aliases.every(fits),
    )
  )
    return null;
  return out;
}

/**
 * QRT-405: a pasted list merged into the dictionary. Takes flow's "term = heard, heard", another app's replacement
 * lines ("heard -> term", "heard → term"), or plain words (one per line, or comma-separated), with bullets or numbers
 * in front. A term already there (any case) gains the new heard-as spellings; the rest are added, up to the
 * dictionary's 500. `skipped` counts lines that couldn't be used (too long, too many spellings, over the limit).
 */
export function importTerms(
  text: string,
  existing: { term: string; aliases: string[] }[],
): {
  entries: { term: string; aliases: string[] }[];
  added: number;
  updated: number;
  skipped: number;
} {
  const entries = existing.map((e) => ({ ...e, aliases: [...e.aliases] }));
  const index = new Map(entries.map((e, i) => [e.term.toLowerCase(), i]));
  let added = 0;
  let skipped = 0;
  const touched = new Set<number>();
  for (const line of text.split(/\r?\n/)) {
    const got = lineEntries(line);
    if (got === null) {
      skipped++;
      continue;
    }
    for (const e of got) {
      const at = index.get(e.term.toLowerCase());
      if (at !== undefined) {
        const have = entries[at]!;
        const known = new Set(
          [have.term, ...have.aliases].map((a) => a.toLowerCase()),
        );
        const fresh = e.aliases.filter((a) => !known.has(a.toLowerCase()));
        if (!fresh.length) continue;
        if (have.aliases.length + fresh.length > MAX_ALIASES) {
          skipped++;
          continue;
        }
        have.aliases.push(...fresh);
        if (at < existing.length) touched.add(at);
        continue;
      }
      if (entries.length >= MAX_TERMS) {
        skipped++;
        continue;
      }
      index.set(e.term.toLowerCase(), entries.length);
      entries.push({ term: e.term, aliases: [...new Set(e.aliases)] });
      added++;
    }
  }
  return { entries, added, updated: touched.size, skipped };
}

/** "adds 12 words · 2 get new spellings · 1 line skipped" (only the parts that apply). */
export function importSummary(r: {
  added: number;
  updated: number;
  skipped: number;
}): string {
  const n = (k: number, one: string, many: string) =>
    `${k} ${k === 1 ? one : many}`;
  const parts: string[] = [];
  if (r.added) parts.push(`adds ${n(r.added, 'word', 'words')}`);
  if (r.updated)
    parts.push(`${n(r.updated, 'word gets', 'words get')} new spellings`);
  if (r.skipped) parts.push(`${n(r.skipped, 'line', 'lines')} skipped`);
  return parts.length ? parts.join(' · ') : 'nothing new to add';
}

/** QRT-394: the typing speed "time saved" compares against (a typical typist; Wispr Flow and others use about 40). */
export const TYPING_WPM = 40;

/** Words in a dictation's text (runs of non-space). */
export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Same calendar day on this Mac. */
function sameDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return (
    x.getFullYear() === y.getFullYear() &&
    x.getMonth() === y.getMonth() &&
    x.getDate() === y.getDate()
  );
}

/**
 * QRT-394: today's dictations at a glance, from history alone (nothing new is stored): words, speaking speed, and the
 * minutes saved against typing the same words at {@link TYPING_WPM}. Null when nothing was dictated today.
 */
export function todayStats(
  entries: Pick<TalkEntry, 'at' | 'text' | 'durationMs'>[],
  now: number = Date.now(),
): { words: number; wpm: number | null; savedMin: number } | null {
  let words = 0;
  let ms = 0;
  for (const e of entries) {
    if (!sameDay(e.at, now)) continue;
    words += wordCount(e.text);
    ms += Math.max(0, e.durationMs || 0);
  }
  if (!words) return null;
  const speakingMin = ms / 60_000;
  const wpm = speakingMin > 0 ? Math.round(words / speakingMin) : null;
  const savedMin = Math.max(0, Math.round(words / TYPING_WPM - speakingMin));
  return { words, wpm, savedMin };
}

/** "today · 1,284 words · 148 wpm · 24 min saved" (each part only when it means something). */
export function statsLine(
  s: NonNullable<ReturnType<typeof todayStats>>,
  locale?: string,
): string {
  const parts = [
    `today · ${s.words.toLocaleString(locale)} ${s.words === 1 ? 'word' : 'words'}`,
  ];
  if (s.wpm) parts.push(`${s.wpm.toLocaleString(locale)} wpm`);
  if (s.savedMin >= 1)
    parts.push(
      s.savedMin >= 60
        ? `${Math.floor(s.savedMin / 60)} h ${s.savedMin % 60} min saved`
        : `${s.savedMin} min saved`,
    );
  return parts.join(' · ');
}

/** QRT-394: does a history entry match the search (its text or app, any case)? Blank matches all. */
export function matchesSearch(
  e: Pick<TalkEntry, 'text' | 'app'>,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return e.text.toLowerCase().includes(q) || !!e.app?.toLowerCase().includes(q);
}

/** "qrtz = cue arts, cue arts" → { term: 'qrtz', aliases: [...] }. */
export function parseTerm(
  input: string,
): { term: string; aliases: string[] } | null {
  const [term, rest] = input.split('=').map((s) => s?.trim() ?? '');
  if (!term) return null;
  return {
    term,
    aliases: (rest ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/**
 * QRT-404: how to start a dictation with your own keys, not a hard-coded "fn": "hold right ⌥ to talk in any app, or
 * press ⌘⇧ space". When neither key is set, it says where to set one.
 */
export function startHint(talk: {
  pushKey?: string;
  toggleHotkey?: string;
}): string {
  const hold = pushKeyLabel(talk.pushKey);
  const toggle = toggleKeyLabel(talk.toggleHotkey);
  if (hold && toggle)
    return `hold ${hold} to talk in any app, or press ${toggle}`;
  if (hold) return `hold ${hold} to talk in any app`;
  if (toggle) return `press ${toggle} to start and stop talking in any app`;
  return "no talk key is set: pick one in flow's settings";
}

/** QRT-404: the dictate words for "flow is off" ("dictate with right ⌘"), falling back to plain "dictate". */
export function dictateWith(talk: {
  pushKey?: string;
  toggleHotkey?: string;
}): string {
  const key = pushKeyLabel(talk.pushKey) ?? toggleKeyLabel(talk.toggleHotkey);
  return key ? `dictate with ${key}` : 'dictate';
}

/** `s` with its runs of space collapsed and trimmed. */
const squash = (s: string) => s.trim().replace(/\s+/g, ' ');

/** A case-insensitive, whole-word match of `phrase` (its words joined by any space or a hyphen, like the host's). */
function phraseRegex(phrase: string): RegExp {
  const words = squash(phrase)
    .split(' ')
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${words.join('[\\s-]+')}(?![\\p{L}\\p{N}])`,
    'giu',
  );
}

/**
 * QRT-428: fix a misheard word in one dictation and teach flow the spelling. "heard" (what the dictation says) is
 * added as a heard-as spelling of "written", so every later dictation gets it right; the entry's own text comes back
 * corrected (`fixed`) for the preview. A reason instead when it can't be done: "heard" isn't in that dictation, the
 * two are the same, or a dictionary limit (500 words, 10 spellings each) is in the way. `known` is true when the
 * dictionary already had that spelling (nothing to save).
 */
export function teachFix(
  text: string,
  heardIn: string,
  writtenIn: string,
  dict: { term: string; aliases: string[] }[],
):
  | {
      entries: { term: string; aliases: string[] }[];
      fixed: string;
      known: boolean;
    }
  | { reason: string } {
  const heard = squash(heardIn);
  const written = squash(writtenIn);
  if (!heard || !written)
    return { reason: 'type what flow heard and what you said' };
  if (!fits(heard) || !fits(written))
    return { reason: 'keep each one under 80 characters' };
  if (heard.toLowerCase() === written.toLowerCase())
    return { reason: 'those are the same word' };
  const re = phraseRegex(heard);
  if (!re.test(text)) return { reason: `"${heard}" isn't in this dictation` };
  re.lastIndex = 0;
  const fixed = text.replace(re, () => written);
  const entries = dict.map((e) => ({ ...e, aliases: [...e.aliases] }));
  const at = entries.findIndex(
    (e) => e.term.toLowerCase() === written.toLowerCase(),
  );
  if (at >= 0) {
    const have = entries[at]!;
    if (have.aliases.some((a) => a.toLowerCase() === heard.toLowerCase()))
      return { entries, fixed, known: true };
    if (have.aliases.length >= MAX_ALIASES)
      return { reason: `"${have.term}" already has ${MAX_ALIASES} spellings` };
    have.aliases.push(heard);
    return { entries, fixed, known: false };
  }
  if (entries.length >= MAX_TERMS)
    return { reason: `the dictionary is full (${MAX_TERMS} words)` };
  entries.push({ term: written, aliases: [heard] });
  return { entries, fixed, known: false };
}

/** What flow's toggle-shortcut recorder makes of one key press (QRT-393). */
export type ShortcutPress = { accelerator: string } | { reason: string } | null;

const ACCEL_KEYS: Record<string, string> = {
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Enter: 'Return',
  ' ': 'Space',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

/** Shortcuts macOS (or every app) already owns: a global shortcut on them would fight the system. */
const RESERVED: Record<string, string> = {
  'Command+Space': 'Spotlight already uses ⌘ space',
  'Command+Tab': '⌘ tab switches apps',
  'Command+Q': '⌘ Q quits apps',
  'Command+W': '⌘ W closes windows',
  'Command+H': '⌘ H hides apps',
  'Command+M': '⌘ M minimizes windows',
  'Control+Command+Space': 'the emoji picker already uses ⌃⌘ space',
  'Command+Alt+Escape': '⌥⌘ esc is Force Quit',
};

/**
 * A key press in the toggle-shortcut recorder as an accelerator the host registers ("Control+Alt+Space"), a reason it
 * can't be the shortcut, or null while only modifiers are down (keep listening). Letters use `code` so ⌥ (which changes
 * `key` on a Mac) still records the letter itself. A shortcut needs ⌃, ⌥ or ⌘ (shift alone types text), except the
 * function keys, which stand alone.
 */
export function acceleratorFromKey(e: {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): ShortcutPress {
  if (['Control', 'Alt', 'Shift', 'Meta', 'CapsLock', 'Fn'].includes(e.key))
    return null;
  let key: string | undefined = ACCEL_KEYS[e.key];
  if (!key && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  if (!key && /^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  const fn = /^F([1-9]|1[0-9]|20)$/.test(e.key);
  if (!key && fn) key = e.key;
  if (!key) return { reason: "flow can't use that key; try a letter or space" };
  if (!fn && !e.ctrlKey && !e.altKey && !e.metaKey)
    return { reason: 'hold ⌃, ⌥ or ⌘ with it so typing never triggers it' };
  const accelerator = [
    e.ctrlKey && 'Control',
    e.altKey && 'Alt',
    e.shiftKey && 'Shift',
    e.metaKey && 'Command',
    key,
  ]
    .filter(Boolean)
    .join('+');
  const reserved = RESERVED[accelerator];
  if (reserved) return { reason: `${reserved}; pick another` };
  return { accelerator };
}
