import { describe, expect, it } from 'vitest';
import { MAX_SNIPPETS, cueOf, snippetProblem } from './Snippets';

describe('snippet checks (QRT-426)', () => {
  it('normalises the cue', () => {
    expect(cueOf('  my   calendar	link ')).toBe('my calendar link');
  });
  it('needs a cue with a word and some text, once', () => {
    expect(snippetProblem('', 'x', [])).toBe('empty');
    expect(snippetProblem('sig', '   ', [])).toBe('empty');
    expect(snippetProblem('...', 'x', [])).toBe(
      'start with a letter or number',
    );
    expect(snippetProblem('@home', 'x', [])).toBe(
      'start with a letter or number',
    );
    expect(snippetProblem('Sig', 'x', [{ say: 'sig', text: 'y' }])).toBe(
      'you already have that one',
    );
    expect(snippetProblem('sig', 'x', [])).toBeNull();
    const full = Array.from({ length: MAX_SNIPPETS }, (_, i) => ({
      say: `s${i}`,
      text: 'x',
    }));
    expect(snippetProblem('new one', 'x', full)).toBe('up to 100 snippets');
  });
});
