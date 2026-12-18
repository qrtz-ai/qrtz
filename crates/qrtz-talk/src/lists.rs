//! QRT-456: dictate a list by voice. Spoken list cues become list lines, on the device:
//!
//! - **Bullets**: two or more "bullet point", "next bullet" or "new bullet" cues, each starting an item:
//!   "bullet point milk bullet point eggs bullet point bread" → "- Milk\n- Eggs\n- Bread".
//! - **Numbered**: "first … second … third …" (three or more, in order, starting at first) or "number one … number
//!   two … number three …": "First, buy milk. Second, call mom. Third, pay rent." → "1. Buy milk\n2. Call mom\n
//!   3. Pay rent".
//! - Words before the first cue stay as an intro line ("Groceries:\n- Milk\n- Eggs").
//!
//! Guards keep ordinary speech as words: the list starts the dictation, a line or a sentence, or follows ":"; an
//! ordinal right after "at", "came", "the", "my"… or right before "of", "time", "place", "thing"… is not a cue; every
//! item needs words; one "bullet point" on its own stays words. Markers are Markdown ("- ", "1. "), which reads in
//! any app and becomes a real list in Markdown editors, Slack and Notion. List items lose the "." / "," / ";" a
//! recogniser or cleanup put at their end (a "?" or "!" stays).
//!
//! Runs after cleanup and only with cleanup on (the service), before spoken emoji and snippets, so a snippet's saved
//! text is typed exactly as written.

/// Bullet cues (lowercase words).
const BULLET_CUES: &[&[&str]] = &[&["bullet", "point"], &["next", "bullet"], &["new", "bullet"]];

/// Ordinal cues for a numbered list, in order (index + 1 is the number).
const ORDINALS: &[&str] = &[
    "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
];

/// "number one" … "number ten".
const CARDINALS: &[&str] = &[
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
];

/// A word right before an ordinal that makes it part of the sentence ("at first", "came second", "the second").
const NOT_BEFORE_ORDINAL: &[&str] = &[
    "at", "came", "come", "comes", "coming", "finished", "finish", "placed", "place", "ranked", "rank",
    "tied", "the", "a", "an", "my", "your", "his", "her", "our", "their", "its", "this", "that", "these",
    "those", "very", "twenty", "thirty", "forty", "fifty", "and", "or", "in", "on", "of", "to", "for", "be",
    "is", "was", "were", "being", "been",
];

/// A word right after an ordinal that makes it a noun phrase or an adverb ("first of all", "second time").
const NOT_AFTER_ORDINAL: &[&str] = &[
    "of",
    "time",
    "times",
    "place",
    "places",
    "thing",
    "things",
    "step",
    "steps",
    "half",
    "quarter",
    "one",
    "two",
    "floor",
    "floors",
    "grade",
    "base",
    "class",
    "hand",
    "person",
    "name",
    "aid",
    "lady",
    "gentleman",
    "amendment",
    "impression",
    "impressions",
    "choice",
    "day",
    "week",
    "month",
    "year",
    "night",
    "round",
    "try",
    "attempt",
    "generation",
    "cousin",
    "language",
    "responder",
    "responders",
    "and",
    "or",
    "off",
    "up",
    "down",
    "gear",
    "date",
];

/// A word right before "bullet point" that makes it a noun phrase ("the bullet point", "a bullet point").
const NOT_BEFORE_BULLET: &[&str] = &[
    "the", "a", "an", "this", "that", "these", "those", "each", "every", "my", "your", "our", "its", "one",
    "main", "key", "first", "second", "third", "last", "single", "bullet", "no", "any",
];

#[derive(Debug, Clone, Copy)]
struct Word {
    start: usize,
    end: usize,
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '\'' || c == '\u{2019}'
}

fn words_of(text: &str) -> Vec<Word> {
    let mut words = Vec::new();
    let mut start: Option<usize> = None;
    for (i, c) in text.char_indices() {
        match (is_word_char(c), start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                words.push(Word { start: s, end: i });
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        words.push(Word {
            start: s,
            end: text.len(),
        });
    }
    words
}

fn lower(text: &str, w: Word) -> String {
    text[w.start..w.end].to_lowercase().replace('\u{2019}', "'")
}

/// The text between two words holds only spaces, tabs, and at most a comma (a cue's words are said together).
fn joined(gap: &str) -> bool {
    let t = gap.replace(',', "");
    gap.matches(',').count() <= 1 && !t.is_empty() && t.chars().all(|c| c == ' ' || c == '\t')
}

/// Does a list cue at word `k` start the dictation, a line, a sentence, or follow ":"? Only punctuation and spaces
/// may sit between.
fn starts_a_unit(text: &str, words: &[Word], k: usize, intro_colon_ok: bool) -> bool {
    let before = if k == 0 {
        &text[..words[0].start]
    } else {
        &text[words[k - 1].end..words[k].start]
    };
    let t = before.trim_end_matches([' ', '\t']);
    if t.is_empty() {
        // The very start, or only spaces after a line break checked below.
        return k == 0 || before.contains('\n');
    }
    if before.contains('\n') {
        return true;
    }
    let last = t.chars().last().unwrap_or(' ');
    matches!(last, '.' | '!' | '?' | ';' | '\n') || (intro_colon_ok && last == ':')
}

/// The words of an item: trimmed, without a leading "," / ":" / "." / "-" and a trailing "." / "," / ";" / ":".
fn item_text(s: &str) -> String {
    let t = s
        .trim()
        .trim_start_matches([',', ':', '.', ';', '-', '–', '—', ' '])
        .trim()
        .trim_end_matches(['.', ',', ';', ':', ' '])
        .trim();
    capitalize(t)
}

fn capitalize(t: &str) -> String {
    let mut chars = t.chars();
    match chars.next() {
        Some(c) if c.is_lowercase() => c.to_uppercase().collect::<String>() + chars.as_str(),
        _ => t.to_owned(),
    }
}

/// The intro before a list: kept as is, minus a trailing "," / ";" (a ":" or a sentence's "." stays).
fn intro_text(s: &str) -> String {
    s.trim().trim_end_matches([',', ';', ' ']).trim_end().to_owned()
}

fn assemble(intro: &str, items: &[String], numbered: bool) -> String {
    let mut out = String::new();
    let intro = intro_text(intro);
    if !intro.is_empty() {
        out.push_str(&intro);
        out.push('\n');
    }
    for (i, item) in items.iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        if numbered {
            out.push_str(&(i + 1).to_string());
            out.push_str(". ");
        } else {
            out.push_str("- ");
        }
        out.push_str(item);
    }
    out
}

/// Words that never end a list item: immediately before a cue (spaces only) they always start a noun phrase
/// ("the second option", "a bullet point", "my third draft", "per second"). Lowercase "a" only, so "plan A"
/// can still end an item ("First plan A second plan B third plan C").
fn is_dangling_determiner(text: &str, w: Word) -> bool {
    let raw = &text[w.start..w.end];
    if raw == "a" {
        return true;
    }
    matches!(
        lower(text, w).as_str(),
        "the" | "an" | "my" | "your" | "our" | "their" | "its" | "every" | "per"
    )
}

/// Bullet cues: (first word, words in the cue) for each valid cue.
fn bullet_cues(text: &str, words: &[Word]) -> Vec<(usize, usize)> {
    let mut cues = Vec::new();
    let mut k = 0;
    while k < words.len() {
        let hit = BULLET_CUES.iter().find(|cue| {
            k + cue.len() <= words.len()
                && cue.iter().enumerate().all(|(j, w)| lower(text, words[k + j]) == *w)
                && (1..cue.len()).all(|j| joined(&text[words[k + j - 1].end..words[k + j].start]))
                // "bullet points are useful": a plural isn't the cue.
                && !(cue.len() == 2 && cue[1] == "point" && {
                    let e = words[k + 1].end;
                    text[e..].starts_with('s')
                })
        });
        if let Some(cue) = hit {
            // A determiner right before, with only spaces between, makes a noun phrase ("add a bullet point",
            // "check the bullet point list"). Words that can end an item ("one", "first", "that", "her", "A")
            // are still allowed before a later cue ("bullet point one bullet point two").
            let space_before = k > 0 && text[words[k - 1].end..words[k].start].chars().all(|c| c == ' ');
            let prev_ok = if !space_before {
                true
            } else if cues.is_empty() {
                !NOT_BEFORE_BULLET.contains(&lower(text, words[k - 1]).as_str())
            } else {
                !is_dangling_determiner(text, words[k - 1])
            };
            if prev_ok {
                cues.push((k, cue.len()));
            }
            k += cue.len();
        } else {
            k += 1;
        }
    }
    cues
}

fn bullets(text: &str, words: &[Word]) -> Option<String> {
    let cues = bullet_cues(text, words);
    if cues.len() < 2 {
        return None;
    }
    let (first, _) = cues[0];
    // "Bullet point" said twice is a list wherever it starts; only a noun phrase before the first cue refuses it
    // (checked in `bullet_cues`). An intro of a few words stays on its own line.
    let mut items = Vec::new();
    for (n, &(k, len)) in cues.iter().enumerate() {
        let from = words[k + len - 1].end;
        let to = cues.get(n + 1).map_or(text.len(), |&(next, _)| words[next].start);
        let item = item_text(&text[from..to]);
        if item.is_empty() {
            return None;
        }
        items.push(item);
    }
    Some(assemble(&text[..words[first].start], &items, false))
}

/// A numbered cue at word `k`: (number, words in the cue).
fn numbered_cue(text: &str, words: &[Word], k: usize) -> Option<(usize, usize)> {
    let w = lower(text, words[k]);
    if let Some(i) = ORDINALS.iter().position(|o| *o == w) {
        return Some((i + 1, 1));
    }
    if w == "number" && k + 1 < words.len() && joined(&text[words[k].end..words[k + 1].start]) {
        let n = lower(text, words[k + 1]);
        if let Some(i) = CARDINALS.iter().position(|c| *c == n) {
            return Some((i + 1, 2));
        }
        if let Ok(d) = n.parse::<usize>() {
            if (1..=20).contains(&d) {
                return Some((d, 2));
            }
        }
    }
    None
}

fn numbered(text: &str, words: &[Word]) -> Option<String> {
    // Candidate cues, each with its number.
    let mut cands: Vec<(usize, usize, usize)> = Vec::new(); // (word, cue length, number)
    let mut k = 0;
    while k < words.len() {
        if let Some((n, len)) = numbered_cue(text, words, k) {
            cands.push((k, len, n));
            k += len;
        } else {
            k += 1;
        }
    }
    // A run starting at "first" / "number one" that opens a unit, then 2, 3, … in order, at least three.
    for (ci, &(k, len, n)) in cands.iter().enumerate() {
        if n != 1 || !starts_a_unit(text, words, k, true) {
            continue;
        }
        if k > 0
            && NOT_BEFORE_ORDINAL.contains(&lower(text, words[k - 1]).as_str())
            && text[words[k - 1].end..words[k].start]
                .chars()
                .all(|c| c == ' ' || c == ',')
        {
            continue;
        }
        // First cue must itself have an item and not be a noun phrase ("first of all", "first time").
        if !ordinal_after_ok(text, words, k, len) {
            continue;
        }
        let mut run = vec![(k, len)];
        let mut want = 2;
        for &(k2, len2, n2) in &cands[ci + 1..] {
            // Skip non-cue ordinals ("a second", "the second option", "second time", "came second") so they
            // neither split ordinary prose nor steal a slot from the real "Second," cue later in the dictation.
            if n2 == want && valid_later_cue(text, words, k2, len2) {
                run.push((k2, len2));
                want += 1;
            }
        }
        if run.len() < 3 {
            continue;
        }
        let mut items = Vec::new();
        let mut ok = true;
        for (n, &(k, len)) in run.iter().enumerate() {
            let from = words[k + len - 1].end;
            let to = run.get(n + 1).map_or(text.len(), |&(next, _)| words[next].start);
            let item = item_text(&text[from..to]);
            if item.is_empty() || !item.chars().any(char::is_alphanumeric) {
                ok = false;
                break;
            }
            items.push(item);
        }
        if ok {
            return Some(assemble(&text[..words[k].start], &items, true));
        }
    }
    None
}

fn ordinal_after_ok(text: &str, words: &[Word], k: usize, len: usize) -> bool {
    let after = k + len;
    if after >= words.len() {
        return false;
    }
    let next_word = lower(text, words[after]);
    let gap = &text[words[after - 1].end..words[after].start];
    !(NOT_AFTER_ORDINAL.contains(&next_word.as_str()) && gap.chars().all(|c| c == ' '))
}

/// Whether a later numbered cue (2, 3, …) is a real list cue rather than prose ("the second option",
/// "wait a second", "second time", "came second").
fn valid_later_cue(text: &str, words: &[Word], k: usize, len: usize) -> bool {
    if !ordinal_after_ok(text, words, k, len) {
        return false;
    }
    if k > 0 && text[words[k - 1].end..words[k].start].chars().all(|c| c == ' ') {
        if is_dangling_determiner(text, words[k - 1]) {
            return false;
        }
        if matches!(
            lower(text, words[k - 1]).as_str(),
            "came" | "finished" | "placed" | "ranked" | "tied" | "at"
        ) {
            return false;
        }
    }
    true
}

fn contains_ascii_ci(haystack: &[u8], needle: &[u8]) -> bool {
    haystack
        .windows(needle.len())
        .any(|w| w.eq_ignore_ascii_case(needle))
}

/// The dictation with a spoken list laid out as list lines, or unchanged when it isn't one (see the module doc).
pub fn spoken_lists(text: &str) -> String {
    let bytes = text.as_bytes();
    let maybe_bullets = contains_ascii_ci(bytes, b"bullet");
    let maybe_numbered = !maybe_bullets
        && (contains_ascii_ci(bytes, b"first")
            || contains_ascii_ci(bytes, b"number one")
            || contains_ascii_ci(bytes, b"number 1"));
    if !maybe_bullets && !maybe_numbered {
        return text.to_owned();
    }
    let words = words_of(text);
    if words.is_empty() {
        return text.to_owned();
    }
    if maybe_bullets {
        if let Some(b) = bullets(text, &words) {
            return b;
        }
    }
    if let Some(n) = numbered(text, &words) {
        return n;
    }
    text.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bullet_cues_become_a_bulleted_list() {
        assert_eq!(
            spoken_lists("Bullet point milk bullet point eggs bullet point bread."),
            "- Milk\n- Eggs\n- Bread"
        );
        assert_eq!(
            spoken_lists("Bullet point milk. Bullet point eggs."),
            "- Milk\n- Eggs"
        );
        assert_eq!(
            spoken_lists("Next bullet milk next bullet eggs"),
            "- Milk\n- Eggs"
        );
        assert_eq!(
            spoken_lists("New bullet milk, new bullet eggs."),
            "- Milk\n- Eggs"
        );
    }

    #[test]
    fn an_intro_before_the_list_stays_on_its_own_line() {
        assert_eq!(
            spoken_lists("Groceries: bullet point milk bullet point eggs"),
            "Groceries:\n- Milk\n- Eggs"
        );
        assert_eq!(
            spoken_lists("Hi team\nBullet point launch on Friday\nBullet point fix the bug."),
            "Hi team\n- Launch on Friday\n- Fix the bug"
        );
        assert_eq!(
            spoken_lists("Here's the plan. First, buy milk. Second, call mom. Third, pay rent."),
            "Here's the plan.\n1. Buy milk\n2. Call mom\n3. Pay rent"
        );
    }

    #[test]
    fn ordinals_become_a_numbered_list() {
        assert_eq!(
            spoken_lists("First buy milk second call mom third pay rent."),
            "1. Buy milk\n2. Call mom\n3. Pay rent"
        );
        assert_eq!(
            spoken_lists("First, buy milk. Second, call mom. Third, pay rent."),
            "1. Buy milk\n2. Call mom\n3. Pay rent"
        );
        assert_eq!(
            spoken_lists("Number one, milk. Number two, eggs. Number three, bread."),
            "1. Milk\n2. Eggs\n3. Bread"
        );
        assert_eq!(
            spoken_lists("First buy milk\nSecond call mom\nThird pay rent\nFourth sleep"),
            "1. Buy milk\n2. Call mom\n3. Pay rent\n4. Sleep"
        );
    }

    #[test]
    fn a_question_or_exclamation_in_an_item_stays() {
        assert_eq!(
            spoken_lists("Bullet point are we ready? Bullet point yes!"),
            "- Are we ready?\n- Yes!"
        );
    }

    #[test]
    fn ordinary_speech_stays_words() {
        for t in [
            "Bullet points are useful.",
            "Add a bullet point here.",
            "The bullet point of the argument is cost.",
            "Bullet point milk.",
            "The first thing is milk.",
            "At first I was worried.",
            "First of all we need milk second we need eggs third we need bread.",
            "I came first second and third.",
            "He finished first.",
            "We leave on the first.",
            "First, thanks for coming. It was great.",
            "First buy milk second call mom.",
            "This is my second time here.",
            "",
            "Hello there.",
        ] {
            assert_eq!(spoken_lists(t), t, "{t:?}");
        }
    }

    #[test]
    fn a_long_dictation_with_no_list_is_returned_as_is_fast() {
        let t = "we should ship the release on friday and tell everyone ".repeat(200);
        let at = std::time::Instant::now();
        assert_eq!(spoken_lists(&t), t);
        assert!(at.elapsed() < std::time::Duration::from_millis(50));
    }
}

#[cfg(test)]
mod more_tests {
    use super::*;

    #[test]
    fn items_that_are_numbers_or_ordinals_still_split() {
        assert_eq!(
            spoken_lists("Bullet point one bullet point two bullet point three."),
            "- One\n- Two\n- Three"
        );
        assert_eq!(spoken_lists("Bullet point 1 bullet point 2"), "- 1\n- 2");
    }

    #[test]
    fn an_intro_without_punctuation_goes_on_its_own_line_for_bullets() {
        assert_eq!(
            spoken_lists("Groceries bullet point milk bullet point eggs."),
            "Groceries\n- Milk\n- Eggs"
        );
        assert_eq!(
            spoken_lists("Here are my goals bullet point ship flow bullet point hire two engineers."),
            "Here are my goals\n- Ship flow\n- Hire two engineers"
        );
    }

    #[test]
    fn noun_phrases_with_bullet_point_stay_words() {
        for t in [
            "Add a bullet point here and a bullet point there.",
            "The first bullet point and the second bullet point.",
            "I like bullet points and bullet points.",
        ] {
            assert_eq!(spoken_lists(t), t, "{t:?}");
        }
    }

    #[test]
    fn digit_number_cues_and_later_items_keep_their_marks() {
        assert_eq!(
            spoken_lists("Number 1 milk number 2 eggs number 3 bread."),
            "1. Milk\n2. Eggs\n3. Bread"
        );
        assert_eq!(
            spoken_lists("First, review the PR. Second, update the docs. Third, ship it. Thanks!"),
            "1. Review the PR\n2. Update the docs\n3. Ship it. Thanks!"
        );
    }

    #[test]
    fn a_numbered_list_mid_sentence_stays_words() {
        for t in [
            "The agenda is first budget second hiring third roadmap.",
            "So first buy milk second call mom third pay rent.",
            "On the first day second day third day.",
            "First place winner. Second place. Third place.",
        ] {
            assert_eq!(spoken_lists(t), t, "{t:?}");
        }
    }

    #[test]
    fn determiner_noun_phrases_never_split_later_cues() {
        for t in [
            "First, check the second option and the third option.",
            "First, give me a second to check a third option.",
            "First, review my second draft and your third draft.",
            "First, update our second server and their third server.",
            "First, inspect its second layer and every third line.",
            "First, measure requests per second and an eighth of the load.",
            "First, wait a second before calling the third vendor.",
            "First, I bought a second monitor and a third cable.",
            "Number one, check the number two option and the number three option.",
            "Bullet point check the bullet point list.",
            "Bullet point fix a bullet point in the docs.",
            "Bullet point update my bullet point style.",
            "Bullet point read our new bullet guide.",
            "Bullet point review every next bullet item.",
        ] {
            assert_eq!(spoken_lists(t), t, "{t:?}");
        }
    }

    #[test]
    fn non_cue_ordinals_and_bullets_inside_a_real_list_do_not_steal_slots() {
        assert_eq!(
            spoken_lists(
                "First, wait a second and check the logs. Second, restart the server. Third, notify the team."
            ),
            "1. Wait a second and check the logs\n2. Restart the server\n3. Notify the team"
        );
        assert_eq!(
            spoken_lists("First, review the second draft. Second, update the docs. Third, ship it."),
            "1. Review the second draft\n2. Update the docs\n3. Ship it"
        );
        assert_eq!(
            spoken_lists("First, check the second time it ran. Second, fix the bug. Third, deploy."),
            "1. Check the second time it ran\n2. Fix the bug\n3. Deploy"
        );
        assert_eq!(
            spoken_lists("First, we came second in the race. Second, we trained harder. Third, we won."),
            "1. We came second in the race\n2. We trained harder\n3. We won"
        );
        assert_eq!(
            spoken_lists("First, buy milk. Second, call mom. Third, pay rent. Wait a fourth second."),
            "1. Buy milk\n2. Call mom\n3. Pay rent. Wait a fourth second"
        );
        assert_eq!(
            spoken_lists("First, buy milk. Second, call mom. Third, pay rent. And that's the fourth."),
            "1. Buy milk\n2. Call mom\n3. Pay rent. And that's the fourth"
        );
        assert_eq!(
            spoken_lists("Bullet point fix the bullet point in the docs. Bullet point ship it."),
            "- Fix the bullet point in the docs\n- Ship it"
        );
    }

    #[test]
    fn items_ending_in_pronouns_or_uppercase_a_still_split() {
        assert_eq!(
            spoken_lists("First call her second pay rent third sleep."),
            "1. Call her\n2. Pay rent\n3. Sleep"
        );
        assert_eq!(
            spoken_lists("First fix that second check this third ship it."),
            "1. Fix that\n2. Check this\n3. Ship it"
        );
        assert_eq!(
            spoken_lists("First plan A second plan B third plan C."),
            "1. Plan A\n2. Plan B\n3. Plan C"
        );
        assert_eq!(
            spoken_lists("Bullet point check plan A bullet point check plan B."),
            "- Check plan A\n- Check plan B"
        );
        assert_eq!(
            spoken_lists("Bullet point fix that bullet point call her."),
            "- Fix that\n- Call her"
        );
    }
}
