import { describe, expect, it } from 'vitest';
import { importSummary, importTerms } from './format';

describe('dictionary import (QRT-405)', () => {
  it("reads flow's shape, another app's replacements and plain word lists", () => {
    const r = importTerms(
      [
        'qrtz = cue arts, cue artz',
        'cue arts -> qrtz',
        'grace hopper → Grace Hopper',
        '- Parakeet',
        '2. Bozniak',
        'FluidAudio, Wren',
        '# a comment',
        '',
      ].join('\n'),
      [],
    );
    expect(r.entries).toEqual([
      { term: 'qrtz', aliases: ['cue arts', 'cue artz'] },
      { term: 'Grace Hopper', aliases: ['grace hopper'] },
      { term: 'Parakeet', aliases: [] },
      { term: 'Bozniak', aliases: [] },
      { term: 'FluidAudio', aliases: [] },
      { term: 'Wren', aliases: [] },
    ]);
    expect(r.added).toBe(6);
    expect(r.updated).toBe(0);
    expect(r.skipped).toBe(0);
  });

  it('merges into words already there (any case) and skips what does not fit', () => {
    const r = importTerms(
      [
        'QRTZ = cue arts',
        'Parakeet',
        'x'.repeat(81),
        'flow = ' + Array.from({ length: 11 }, (_, i) => `a${i}`).join(', '),
      ].join('\r\n'),
      [
        { term: 'qrtz', aliases: ['quartz'] },
        { term: 'parakeet', aliases: [] },
      ],
    );
    expect(r.entries).toEqual([
      { term: 'qrtz', aliases: ['quartz', 'cue arts'] },
      { term: 'parakeet', aliases: [] },
    ]);
    expect(r).toMatchObject({ added: 0, updated: 1, skipped: 2 });
    expect(importSummary(r)).toBe(
      '1 word gets new spellings · 2 lines skipped',
    );
  });

  it('stops at 500 words', () => {
    const have = Array.from({ length: 499 }, (_, i) => ({
      term: `w${i}`,
      aliases: [],
    }));
    const r = importTerms('one\ntwo\nthree', have);
    expect(r.entries.length).toBe(500);
    expect(r).toMatchObject({ added: 1, skipped: 2 });
    expect(importSummary(r)).toBe('adds 1 word · 2 lines skipped');
    expect(importSummary({ added: 0, updated: 0, skipped: 0 })).toBe(
      'nothing new to add',
    );
  });
});
