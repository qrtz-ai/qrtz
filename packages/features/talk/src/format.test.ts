import { describe, expect, it } from 'vitest';
import {
  entryMeta,
  matchesSearch,
  dictateWith,
  parseTerm,
  startHint,
  statsLine,
  todayStats,
  wordCount,
} from './format';

describe('talk format', () => {
  it('parses dictionary input', () => {
    expect(parseTerm('qrtz = cue arts, quartz')).toEqual({
      term: 'qrtz',
      aliases: ['cue arts', 'quartz'],
    });
    expect(parseTerm('Grimes')).toEqual({ term: 'Grimes', aliases: [] });
    expect(parseTerm('  = x')).toBeNull();
  });
  it('meta line shows app, engine (fallback) and key-up → insert latency', () => {
    const m = entryMeta({
      id: 'a',
      at: 0,
      raw: 'r',
      text: 't',
      cleanup: 'rules',
      engine: 'on-device',
      failover: true,
      insert: 'paste',
      inserted: true,
      app: 'Notes',
      durationMs: 1000,
      latency: { insertedMs: 412.4, finalMs: 100 },
    });
    expect(m).toMatch(/Notes · on-device \(fallback\) · 412 ms$/);
  });
});

describe('history stats and search (QRT-394)', () => {
  const at = (h: number, m = 0, day = 9) =>
    new Date(2026, 11, day, h, m).getTime();
  const now = at(18);
  it('counts words', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('  hello   there\nfriend ')).toBe(3);
  });
  it("sums today's words, speaking speed and minutes saved against 40 wpm typing", () => {
    // 400 words spoken in 2 minutes today: 200 wpm; typing them takes 10 min, so 8 min saved.
    const words = Array.from({ length: 200 }, () => 'word').join(' ');
    const s = todayStats(
      [
        { at: at(9), text: words, durationMs: 60_000 },
        { at: at(17, 30), text: words, durationMs: 60_000 },
        { at: at(23, 0, 8), text: words, durationMs: 60_000 },
      ],
      now,
    );
    expect(s).toEqual({ words: 400, wpm: 200, savedMin: 8 });
    expect(statsLine(s!, 'en-US')).toBe(
      'today · 400 words · 200 wpm · 8 min saved',
    );
  });
  it('says nothing for a day with no dictation, and keeps short days honest', () => {
    expect(todayStats([], now)).toBeNull();
    expect(
      todayStats([{ at: at(9, 0, 8), text: 'hi', durationMs: 500 }], now),
    ).toBeNull();
    const s = todayStats([{ at: at(9), text: 'hi', durationMs: 0 }], now)!;
    expect(statsLine(s, 'en-US')).toBe('today · 1 word');
    expect(statsLine({ words: 5200, wpm: 150, savedMin: 95 }, 'en-US')).toBe(
      'today · 5,200 words · 150 wpm · 1 h 35 min saved',
    );
  });
  it('matches text or app, any case; blank matches all', () => {
    const e = { text: 'Ship it on Friday', app: 'Slack' };
    expect(matchesSearch(e, '')).toBe(true);
    expect(matchesSearch(e, ' friday ')).toBe(true);
    expect(matchesSearch(e, 'slack')).toBe(true);
    expect(matchesSearch(e, 'monday')).toBe(false);
    expect(matchesSearch({ text: 'x' }, 'slack')).toBe(false);
  });
});

describe('how to start (QRT-404)', () => {
  it('names your own hold key and toggle shortcut', () => {
    expect(startHint({ toggleHotkey: 'CommandOrControl+Shift+Space' })).toMatch(
      /^hold fn to talk in any app, or press \S/,
    );
    expect(startHint({ pushKey: 'right-option', toggleHotkey: '' })).toBe(
      'hold right ⌥ to talk in any app',
    );
    expect(startHint({ pushKey: '', toggleHotkey: 'Alt+Space' })).toMatch(
      /^press .+ to start and stop talking in any app$/,
    );
    expect(startHint({ pushKey: '', toggleHotkey: '' })).toBe(
      "no talk key is set: pick one in flow's settings",
    );
  });
  it('says which key flow dictates with when it is off', () => {
    expect(dictateWith({})).toBe('dictate with fn');
    expect(dictateWith({ pushKey: 'right-command' })).toBe(
      'dictate with right ⌘',
    );
    expect(dictateWith({ pushKey: '', toggleHotkey: '' })).toBe('dictate');
  });
});
