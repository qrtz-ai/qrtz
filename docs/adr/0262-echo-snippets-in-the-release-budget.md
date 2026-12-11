# ADR 0262: Echo, snippets count against the 2 ms release budget; cues are tried by first letter

- Status: accepted (echo cycle, 2026-12-11)
- Ticket: QRT-436
- Code: crates/qrtz-talk/src/snippets.rs (`lower_key`, first-letter buckets in `expand_snippets`, oracle test
  `first_letter_buckets_match_the_full_scan`), crates/qrtz-talk/tests/snippets_budget.rs (new)
- Commit: `44c3ddba`

## Context

QRT-426 (0.4.14) added snippets: after cleanup, on release, `expand_snippets` swaps a spoken cue for saved text.
That puts a second step on the key-up-to-text path, but ADR 0182's budget test (`cleanup_budget.rs`) only times
`cleanup_dictation`. The scan tried every cue at every word start, so its cost grows with snippets × words.

Measured on the box (release build, 495-word budget dictation, median of 41 runs):

| Chain                                            | Before (`0a672f48`) | After (`44c3ddba`) |
| ------------------------------------------------ | ------------------- | ------------------ |
| cleanup alone                                    | 0.56 ms             | 0.56 ms (same)     |
| cleanup + 100 near-miss cues (worst case)        | 1.90–1.94 ms        | 1.22 ms            |
| cleanup + 100 cues, three firing all through     | 1.86 ms             | 1.22 ms            |
| snippets alone, 100 ordinary cues ("my link N")  | ~1.0 ms             | 0.16 ms            |

Before, a user with the maximum 100 snippets used ~95 % of the 2 ms budget on a long dictation, and on a busy
machine single runs went over (max 2.6–5.0 ms).

## Decision

1. Group cues by their first character's full lowercase form (a `[char; 3]` key; `char::to_lowercase` yields at
   most three). At a word start only that bucket is tried. Buckets keep the stable longest-first order, so the first
   cue that matches is the one the full scan would have picked: `word_at` already fails on any cue whose first
   lowercase character differs. Output is byte-identical; a test compares it to the old scan on 3000 generated
   dictations and cue sets (mixed case, hyphens/commas between words, shared prefixes, İ/ß/É/Ü, curly apostrophes).
2. New `tests/snippets_budget.rs`: cleanup then snippets with `MAX_SNIPPETS` cues of `MAX_SAY_CHARS` that follow
   the dictation word for word and fail on their last word (worst case), plus a run where cues fire in every repeat.
   Same 2 ms ceiling (×30 in debug) as ADR 0182.

No transcript changes, no timing change in capture, segmenting, decode, drain or insert. Polish set unchanged
(377 / 380 exact, edit distance 39, regressions 0, keep 0 / 689).

## Rejected

- **Aho–Corasick / trie over cue words:** faster still, but more code for a case already at 0.16–0.6 ms; the bucket
  is a strict equivalence that's easy to prove.
- **Lowering `MAX_SNIPPETS`:** changes a user-facing limit Jared set (QRT-426); not needed.
- **Moving snippets to segment time (during speech):** a cue can span a segment cut, and cleanup runs on the whole
  text first; would change what gets matched.
