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
