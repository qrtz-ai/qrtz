# ADR 0263: Echo, spoken lists refuse dangling-determiner noun phrases before later cues and skip non-cue ordinals

- Status: accepted (echo cycle, 2026-12-18)
- Code: `crates/qrtz-talk/src/lists.rs` (`is_dangling_determiner`, `valid_later_cue`, `ordinal_after_ok`,
  `contains_ascii_ci`, `bullet_cues`, `numbered`, `spoken_lists`)
- Commit: `5067319f`

## Context

QRT-456 (0.4.19) added `spoken_lists` after `cleanup_dictation` on release. Reviewing the new pass found two
unambiguous false-positive bugs in how later cues (2, 3, … or a second bullet cue) were matched:

1. **Dangling determiners before later cues were ignored.** For `n > 0` in `numbered()`, only six ranking/verb words
   (`came`, `finished`, `placed`, `ranked`, `tied`, `at`) were rejected before `second`/`third`/…, ignoring
   determiners like `the`, `a`, `my`, `your`, `our`, `their`, `its`, `every`, `per`. Similarly, `bullet_cues()`
   skipped `NOT_BEFORE_BULLET` completely once one cue was found (`!cues.is_empty()`). Ordinary prose starting with
   `First,` or `Bullet point` was corrupted:
   - `"First, check the second option and the third option."` → `"1. Check the\n2. Option and the\n3. Option"`
   - `"First, give me a second to check a third option."` → `"1. Give me a\n2. To check a\n3. Option"`
   - `"Bullet point check the bullet point list."` → `"- Check the\n- List"`
2. **Non-cue ordinals inside a real list stole the `want` slot.** `numbered()` built `run` greedily before validating
   later cues, so `"First, wait a second and check the logs. Second, restart the server. Third, notify the team."`
   picked `"a second"` as item 2 (`"1. Wait a\n2. And check the logs. Second, restart the server\n3. Notify the team"`),
   and `"First, check the second time it ran. Second, fix the bug. Third, deploy."` failed the whole list when
   `"second time"` tripped `NOT_AFTER_ORDINAL`.
3. **Unnecessary allocation on the fast path.** `spoken_lists` called `text.to_lowercase()` on every dictation without
   `"bullet"` just to check for `"first"` / `"number one"` / `"number 1"`.

## Decision

1. Add `is_dangling_determiner`: rejects `the`, `an`, `my`, `your`, `our`, `their`, `its`, `every`, `per`
   (case-insensitive) and lowercase `a` immediately before a later cue with only spaces between. Uppercase `A`
   (`"First plan A second plan B third plan C"`) and words that can legitimately end a list item (`her`, `this`,
   `that`, `these`, `those`, `one`, `each`, `any`, `no`, `his`, `half`, `twenty`) remain allowed.
2. Apply `is_dangling_determiner` to later bullet cues (`!cues.is_empty()`) and to later numbered cues via
   `valid_later_cue`.
3. Filter later numbered cues with `valid_later_cue` while building `run`, so non-cue ordinals (`"a second"`,
   `"the second option"`, `"second time"`, `"came second"`, or a trailing ordinal with no item) are skipped instead
   of splitting prose or stealing a slot from the real cue.
4. Replace `text.to_lowercase()` on the fast path with zero-allocation ASCII case-insensitive byte-window checks
   (`contains_ascii_ci`).

Tests: 14 false-positive refusal cases + 12 positive cases (including slot-stealing lists and items ending in `her`,
`that`, `this`, `A`).

## Latency & polish

- Release `snippets_budget` (591 words, full chain cleanup + lists + emoji + 100 snippets, median of 41):
  - near-miss cues: **1.623 → 1.605 ms** (ceiling 2 ms)
  - firing cues: **1.629 → 1.587 ms** (ceiling 2 ms)
- Release `cleanup_budget` (495 words): **0.567 ms** median (unchanged; ceiling 2 ms).
- Polish set unchanged: **377 / 380** exact, edit distance **39** (0.28 % of 13716), regressions **0**, keep **0 / 689**.

## Rejected

- **Applying full `NOT_BEFORE_ORDINAL` / `NOT_BEFORE_BULLET` to later cues:** would break valid unpunctuated list
  items ending in pronouns, demonstratives, or numbers (`"First call her second pay rent third sleep"`,
  `"First fix that second check this third ship it"`, `"Bullet point one bullet point two"`,
  `"First plan A second plan B third plan C"`).
- **Rejecting `"twenty"` / `"thirty"` / `"forty"` / `"fifty"` before later ordinals:** could break a counting list
  like `"First buy twenty second buy thirty third buy forty"`; kept out of the strict dangling-determiner set.
- **Requiring punctuation before every later cue:** would break unpunctuated dictation (`"First buy milk second call
  mom third pay rent"`), which QRT-456 explicitly supports.
