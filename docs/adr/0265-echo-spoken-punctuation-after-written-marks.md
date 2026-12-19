# ADR 0265: Echo, spoken punctuation leaves a mark word alone when a mark is already written before it

- Status: accepted (echo cycle, 2026-12-18)
- Code: `crates/qrtz-talk/src/punctuation.rs` (`written_mark_before`, `DOTTED_ABBREVIATIONS`, guard in `refused`)
- Commit: see docs/echo/dictation-tuning.md §84

## Context

ADR 0264 found that QRT-458's `spoken_punctuation` rewrites 6 false-positive ("keep") vectors on the full chain
(cleanup → punctuation → lists → emoji). One of them is k87, `"What do I add at the end, question mark"`, which
became `"What do I add at the end,?"`. The recogniser had already written the comma, so the spoken "question mark"
is the thing being asked about, and the output `",?"` is never right.

The same shape shows up more widely: a mark word right after a mark the recogniser already wrote.

- `"First, comma second"` → `"First,, second"`
- `"Dear Sir, comma I am writing"` → `"Dear Sir,, I am writing."`
- `"Really? Question mark."` → `"Really??"`
- `"Done. Period"` → `"Done.."`
- `"Hello. Comma world"` → `"Hello., world."`
- `"Note, colon see below"` → `"Note,: see below."`

## Decision

In `spoken_punctuation`, the commands comma, period / full stop, question mark, exclamation mark / point, colon and
semicolon / semi colon are refused (left as words) when the gap between the previous word (or the start of the
text) and the command holds a mark the recogniser wrote:

- `,` `?` `!` `;` `:` or `…` anywhere in the gap, or
- a `.` that ends a sentence. A `.` after a single letter (`p.m.`, `U.S.`, `J. R.`, `e.g.`), a number, or a known
  abbreviation (`DOTTED_ABBREVIATIONS`: cleanup's ADR 0120 list plus `fig`, `no`, `vol`) belongs to that token, so
  `"at 9 a.m. comma sharp"` still becomes `"at 9 a.m., sharp"` and `"Bring snacks, drinks, etc. question mark"`
  still becomes `"Bring snacks, drinks, etc.?"`.

The guard only refuses; it never adds a conversion and never deletes the spoken word (see rejected). It does not
apply to dash, quotes, parentheses, brackets, new line / new paragraph, "all caps" or "caps on": `"Hello, dash world"`,
`"Wait, new line please"`, `"Great. All caps yes"` and `"She left. Open quote bye close quote"` still convert.
Cost: one scan of the short gap before a mark command, only when a mark command is found.

Tests: 31 false-positive vectors and 31 positive vectors in `punctuation.rs`. With the ADR 0264 code the new
false-positive test fails (`"What do I add at the end, question mark"` → `"What do I add at the end,?"`).

## Rejected

- **Dropping the spoken word when the same mark is already written** (`"Dear Sir, comma I am writing"` →
  `"Dear Sir, I am writing."`): nicer when the speaker dictated the comma, but wrong when they named it
  (`"She said hello, comma and left"`). Ambiguous, so the word stays as spoken.
- **Treating every `.` before the command as a written mark**: refused `"at 9 a.m. comma sharp"`, `"The U.S. comma Canada"`,
  `"etc. comma"` and `"Ph.D. comma"`, which lost their commas. Replaced by the abbreviation / initial / number check.
- **Guarding `"one question mark"`** (k93 `"I have one question mark"` → `"I have one?"`): `"Is that the one question mark"`,
  `"Which one question mark"` and `"Do you want this one question mark"` are real questions that should become `"?"`.
- **Guarding `"question mark"` after a dotted domain** (k91 `"Open qrtz.ai question mark"` → `"Open qrtz.ai?"`):
  `"Is it example.com question mark"` and `"Check example.com question mark"` are questions; ambiguous.
- **Guarding a trailing `"period"` after `"stop"` / `"finish"` or after `"adapter"`** (k510, k512, k513): `"Please stop period"`
  and `"Stop at the adapter period"` read naturally as spoken sentence ends, which is what QRT-458 converts. Still
  needs a decision on QRT-458's intended scope (ADR 0264).
- **Refusing a mark word that follows another mark word** (`"Full stop period"` → `".."`, `"Thanks comma period"` →
  `"Thanks,."`): `"Thanks comma period"` may well be dictated `","` then `"."`. Left for a later cycle with evidence.
- Carried over from ADR 0264: "dash over"; "all caps" before now/only/everything/letters; "colon/comma delimited".
