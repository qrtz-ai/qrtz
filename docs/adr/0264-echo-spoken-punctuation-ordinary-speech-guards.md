# ADR 0264: Echo, spoken punctuation keeps ordinary "dash to", "hyphen dash", "all caps please" and

"… separated" as words, and finds "caps off" in linear time

- Status: accepted (echo cycle, 2026-12-18)
- Code: `crates/qrtz-talk/src/punctuation.rs` (`last_caps_off`, `find_caps_off`, `refused`, `DASH_NOUN_AFTER`),
  `crates/qrtz-talk/tests/snippets_budget.rs` (`repeated_caps_on_with_no_caps_off_fits_the_budget`)
- Commit: `33aed023`

## Context

PR #32 (QRT-458) merged onto `origin/main` at `1db69460` (2026-12-18 5:41 PM PT). It added `spoken_punctuation`
between cleanup and spoken lists on release, on by default (`talk.sayPunctuation`). Reviewing it found:

1. **Quadratic "caps off" search.** Every "caps on" that was not refused scanned forward to the end of the text for a
   "caps off". With no "caps off" anywhere, 20k chars of `"caps on "` took ~43 ms in release.
2. **Ordinary-speech false positives.**
   - `"dash to the store"` → `"— to the store"`
   - `"hyphen dash"` → `"hyphen —"`
   - `"all caps please"` → `"PLEASE"`
   - `"colon separated"` → `": separated"`, `"semicolon separated"` / `"semi colon separated"` → `"; separated"`
   - same pattern, found this cycle: `"comma separated list"` → `", separated list"`, `"dash separated values"` →
     `"— separated values"`

## Decision

Each guard only refuses (leaves the words as spoken); none adds a conversion.

1. **Linear "caps off" lookup.** One backward pass finds the last unguarded "caps off". A "caps off" at or after a
   given "caps on" exists exactly when that last one is at or after it. The pass runs once per text, and only when a
   "caps on" asks. Output is unchanged.
2. **"dash" followed by "to" or "separated" stays a word** (`"dash to the store"`, `"dash separated values"`).
3. **"dash" right after "hyphen" stays a word** (`"hyphen dash"`).
4. **"all caps" followed by "please" stays words** (`"all caps please"`, `"make the title all caps please"`).
5. **"colon", "semicolon" / "semi colon" and "comma" followed by "separated" stay words.** "separate" is not
   refused: `"note colon separate the files"` is still `"note: separate the files"`.

Tests: 29 false-positive vectors and 18 positive vectors in `punctuation.rs` (the real marks beside the new guards
still convert), plus 6 vectors for the "caps off" lookup (a "caps off" before a "caps on" does not open it, a guarded
"the caps off" does not close it). With the old implementation the new false-positive test fails
(`"dash to the store"` → `"— to the store"`). The budget test times spoken punctuation on 20k chars of
`"caps on "`, `"caps on hello "` and `"Caps on, "` and fails over 2 ms in release (47 ms before, ~1.5 ms after).

## Latency & polish

- Release `snippets_budget` (591 words, cleanup + punctuation + lists + emoji + 100 snippets, median of 41):
  near-miss **1.716 → 1.74 ms**, firing **1.710 → 1.73 ms** (ceiling 2 ms).
- Spoken punctuation on 20k chars of `"caps on "`: **43.3 → 1.07 ms** (probe), **47.2 → ~1.55 ms** (budget test).
- Polish set (cleanup only, as scored by `polish_set.rs`): unchanged, **377 / 380** exact, edit distance **39**
  (0.28 % of 13716), regressions **0**, keep **0 / 689**.
- Full chain (cleanup → punctuation → lists → emoji) on every polish and cleanup vector: output byte-identical
  before and after, so no vector regressed.

## Known issue, not changed here (needs a decision)

Running the full chain over the vectors shows QRT-458 rewrites 6 false-positive ("keep") vectors that cleanup leaves
alone:

- `"What do I add at the end, question mark"` → `"What do I add at the end,?"`
- `"Open qrtz.ai question mark"` → `"Open qrtz.ai?"`
- `"I have one question mark"` → `"I have one?"`
- `"Stop at the adapter period"` → `"Stop at the adapter."`
- `"Add a comma and finish period"` → `"Add a comma and finish."`
- `"Write the word comma and stop period"` → `"Write the word comma and stop."`

Four of them are also `cleanup.json` vectors. `polish_set.rs` and `vectors.rs` score `rule_cleanup` only, so they
stay green. Not fixed here: "question mark" / "period" at the end of a dictation is exactly the shape QRT-458 means to
convert (`"Is the meeting still on question mark"` → `"… on?"`), and the cleanup guards for these (ADR 0189) depend on
how the sentence starts. Picking which of these stay words needs a decision on QRT-458's intended scope.

## Rejected

- **"dash" followed by "over"**: `"dash over to the store"` is the verb, but "over" can follow a dictated dash
  (`"read it dash over and over"`), so it is not unambiguous.
- **Refusing "all caps" before "now", "only", "everything", "letters"**: these can be the word to shout
  (`"all caps now"` → `"NOW"`).
- **Refusing "colon" / "comma" before "delimited"**: plausible ordinary speech ("colon delimited"), but not in the
  reviewed list and no evidence yet; left for a later cycle with its own vectors.
- **Timing the whole chain on the 20k-char "caps on" input**: cleanup alone takes ~4 ms there, so the chain cannot
  meet 2 ms on that input whatever punctuation does. The regression test times spoken punctuation only.
- Carried over: email/URL ITN (p19/p20, ADR 0223), p41 (ADR 0188), content-word doubles, "it it's".
