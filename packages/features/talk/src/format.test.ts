import { describe, expect, it } from 'vitest';
import {
  entryMeta,
  matchesSearch,
  dictateWith,
  parseTerm,
  startHint,
  statsLine,
  teachFix,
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

describe('teachFix (QRT-428)', () => {
  const text = 'ship it to cue arts today, Cue  Arts said so';
  it('adds what flow heard as a spelling of what you said, and fixes the dictation', () => {
    const r = teachFix(text, ' cue arts ', 'qrtz', []);
    expect(r).toEqual({
      entries: [{ term: 'qrtz', aliases: ['cue arts'] }],
      fixed: 'ship it to qrtz today, qrtz said so',
      known: false,
    });
  });
  it('merges into an existing word (any case) and keeps the rest untouched', () => {
    const dict = [
      { term: 'Qrtz', aliases: ['quartz'] },
      { term: 'flow', aliases: [] },
    ];
    const r = teachFix(text, 'cue arts', 'qrtz', dict);
    expect('entries' in r && r.entries).toEqual([
      { term: 'Qrtz', aliases: ['quartz', 'cue arts'] },
      { term: 'flow', aliases: [] },
    ]);
    expect(dict[0]!.aliases).toEqual(['quartz']);
  });
  it('says known when the spelling is already there', () => {
    const r = teachFix(text, 'Cue Arts', 'qrtz', [
      { term: 'qrtz', aliases: ['cue arts'] },
    ]);
    expect('known' in r && r.known).toBe(true);
  });
  it('matches whole words only, with or without a hyphen between them', () => {
    expect(teachFix('rescue arts', 'cue arts', 'qrtz', [])).toEqual({
      reason: '"cue arts" isn\'t in this dictation',
    });
    const r = teachFix('cue-arts rocks', 'cue arts', 'qrtz', []);
    expect('fixed' in r && r.fixed).toBe('qrtz rocks');
  });
  it('treats regex characters in what was heard literally', () => {
    const r = teachFix('call c++ (now)', 'c++', 'C plus plus', []);
    expect('fixed' in r && r.fixed).toBe('call C plus plus (now)');
    expect(teachFix('call c (now)', 'c.', 'C', [])).toHaveProperty('reason');
  });
  it('gives a reason instead when it cannot help', () => {
    expect(teachFix(text, '', 'qrtz', [])).toHaveProperty('reason');
    expect(teachFix(text, 'cue arts', 'CUE ARTS', [])).toEqual({
      reason: 'those are the same word',
    });
    expect(teachFix(text, 'cue arts', 'x'.repeat(81), [])).toHaveProperty(
      'reason',
    );
    const full = [
      { term: 'qrtz', aliases: Array.from({ length: 10 }, (_, i) => `q${i}`) },
    ];
    expect(teachFix(text, 'cue arts', 'qrtz', full)).toEqual({
      reason: '"qrtz" already has 10 spellings',
    });
    const big = Array.from({ length: 500 }, (_, i) => ({
      term: `w${i}`,
      aliases: [],
    }));
    expect(teachFix(text, 'cue arts', 'qrtz', big)).toEqual({
      reason: 'the dictionary is full (500 words)',
    });
  });
});
