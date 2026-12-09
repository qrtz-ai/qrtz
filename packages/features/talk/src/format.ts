import type { TalkEntry } from '@qrtz/core';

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
