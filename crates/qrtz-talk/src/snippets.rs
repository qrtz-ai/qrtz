//! QRT-426: snippets. A short cue the user says ("my calendar link") and the saved text flow types in its place
//! ("https://cal.com/jared"). Runs after cleanup (and with cleanup off), so the saved text goes in exactly as written:
//! no capital added, no period after it, the dictionary and the spoken-number rules never touch it.
//!
//! Matching is on whole words, case-insensitive, with any run of spaces, hyphens or commas between the cue's words (the
//! recogniser and cleanup may write "my calendar-link" or "my, calendar link"). When the whole dictation is just the
//! cue (with a sentence mark or comma at the end, which cleanup may add), the text is the snippet alone. One pass,
//! longest cue first, so a snippet's own text is never expanded again.

/// One snippet: what you say, and what flow types.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Snippet {
    pub say: String,
    pub text: String,
}

/// The most snippets read from the config (the zod schema caps it too).
pub const MAX_SNIPPETS: usize = 100;
/// The longest cue, in characters.
pub const MAX_SAY_CHARS: usize = 60;
/// The longest saved text, in characters.
pub const MAX_TEXT_CHARS: usize = 2000;

/// A cue must start with a letter or digit: the in-sentence scan only starts at a word character, so a cue like "@home"
/// could match only as a whole dictation. It is refused (here, in the config schema and by `talk:set-snippets`).
///
/// The snippets in a `talk.snippets` value, leniently: anything that isn't `{say, text}` strings, an empty cue or text, or
/// one over the limits is skipped; the first of two cues that say the same words wins.
pub fn from_config(v: &serde_json::Value) -> Vec<Snippet> {
    let mut out: Vec<Snippet> = Vec::new();
    let Some(items) = v.as_array() else {
        return out;
    };
    for item in items.iter().take(MAX_SNIPPETS) {
        let (Some(say), Some(text)) = (item["say"].as_str(), item["text"].as_str()) else {
            continue;
        };
        let say = say.split_whitespace().collect::<Vec<_>>().join(" ");
        if say.is_empty()
            || text.trim().is_empty()
            || say.chars().count() > MAX_SAY_CHARS
            || text.chars().count() > MAX_TEXT_CHARS
            || !say.chars().next().is_some_and(char::is_alphanumeric)
        {
            continue;
        }
        if out.iter().any(|s| same_words(&s.say, &say)) {
            continue;
        }
        out.push(Snippet {
            say,
            text: text.to_owned(),
        });
    }
    out
}

fn same_words(a: &str, b: &str) -> bool {
    let w = |s: &str| words(s).into_iter().map(|w| w.to_lowercase()).collect::<Vec<_>>();
    w(a) == w(b)
}

/// The cue's words: split on spaces, hyphens and commas.
fn words(say: &str) -> Vec<String> {
    say.split(|c: char| c.is_whitespace() || c == '-' || c == ',')
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '\'' || c == '\u{2019}'
}

fn is_gap(c: char) -> bool {
    c.is_whitespace() || c == '-' || c == ','
}

/// Does `word` start at byte `at` of `text`, ignoring case? Its end, if so.
fn word_at(text: &str, at: usize, word: &str) -> Option<usize> {
    let mut it = text[at..].char_indices();
    for w in word.chars() {
        let (_, t) = it.next()?;
        if !t.to_lowercase().eq(w.to_lowercase()) {
            return None;
        }
    }
    Some(it.next().map_or(text.len(), |(i, _)| at + i))
}

/// Does the cue (its words) start at byte `at` (a word start)? Its end, if so (at a word edge).
fn cue_at(text: &str, at: usize, cue: &[String]) -> Option<usize> {
    let mut end = word_at(text, at, &cue[0])?;
    for w in &cue[1..] {
        let gap = text[end..].find(|c: char| !is_gap(c)).unwrap_or(text.len() - end);
        if gap == 0 {
            return None;
        }
        end = word_at(text, end + gap, w)?;
    }
    if text[end..].chars().next().is_some_and(is_word_char) {
        return None;
    }
    Some(end)
}

/// A character's lowercase form (at most three characters) as a fixed key, padded with NUL.
fn lower_key(c: char) -> [char; 3] {
    let mut k = ['\0'; 3];
    for (slot, l) in k.iter_mut().zip(c.to_lowercase()) {
        *slot = l;
    }
    k
}

/// The dictation with every cue replaced by its saved text (see the module doc).
pub fn expand_snippets(text: &str, snippets: &[Snippet]) -> String {
    if snippets.is_empty() || text.is_empty() {
        return text.to_owned();
    }
    let mut cues: Vec<(Vec<String>, &str)> = snippets
        .iter()
        .map(|s| (words(&s.say), s.text.as_str()))
        .filter(|(w, _)| !w.is_empty())
        .collect();
    // Longest cue first: "my work email" wins over "my work".
    cues.sort_by(|a, b| b.0.len().cmp(&a.0.len()));
    // The whole dictation is the cue (cleanup may have capitalised it and put a mark after it).
    let core = text
        .trim()
        .trim_end_matches(['.', '!', '?', ',', ';', ':'])
        .trim_end();
    for (cue, saved) in &cues {
        if cue_at(core, 0, cue) == Some(core.len()) {
            return (*saved).to_owned();
        }
    }
    // ADR 0262: the cues by their first character, lowercased (`word_at` compares a character's whole lowercase
    // form, so this is the same test it makes first). Each bucket keeps the longest-first order.
    let mut first: std::collections::HashMap<[char; 3], Vec<usize>> = std::collections::HashMap::new();
    for (i, (cue, _)) in cues.iter().enumerate() {
        if let Some(c) = cue[0].chars().next() {
            first.entry(lower_key(c)).or_default().push(i);
        }
    }
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    let mut at = 0;
    let mut prev: Option<char> = None;
    while at < text.len() {
        let c = text[at..].chars().next().unwrap_or(' ');
        if !prev.is_some_and(is_word_char) && is_word_char(c) {
            // ADR 0262: only the cues whose first letter matches this word's (a cue can match nowhere else), in the
            // same longest-first order, so the first cue that matches is the one the full scan would pick.
            let hit = first.get(&lower_key(c)).and_then(|idx| {
                idx.iter()
                    .find_map(|&i| cue_at(text, at, &cues[i].0).map(|e| (e, cues[i].1)))
            });
            if let Some((end, saved)) = hit {
                out.push_str(&text[last..at]);
                out.push_str(saved);
                last = end;
                at = end;
                prev = text[..end].chars().next_back();
                continue;
            }
        }
        prev = Some(c);
        at += c.len_utf8();
    }
    out.push_str(&text[last..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn s(say: &str, text: &str) -> Snippet {
        Snippet {
            say: say.into(),
            text: text.into(),
        }
    }

    /// ADR 0262: the scan before the first-letter buckets, kept as the oracle.
    fn expand_reference(text: &str, snippets: &[Snippet]) -> String {
        if snippets.is_empty() || text.is_empty() {
            return text.to_owned();
        }
        let mut cues: Vec<(Vec<String>, &str)> = snippets
            .iter()
            .map(|s| (words(&s.say), s.text.as_str()))
            .filter(|(w, _)| !w.is_empty())
            .collect();
        cues.sort_by(|a, b| b.0.len().cmp(&a.0.len()));
        let core = text
            .trim()
            .trim_end_matches(['.', '!', '?', ',', ';', ':'])
            .trim_end();
        for (cue, saved) in &cues {
            if cue_at(core, 0, cue) == Some(core.len()) {
                return (*saved).to_owned();
            }
        }
        let mut out = String::with_capacity(text.len());
        let (mut last, mut at, mut prev) = (0, 0, None::<char>);
        while at < text.len() {
            let c = text[at..].chars().next().unwrap_or(' ');
            if !prev.is_some_and(is_word_char) && is_word_char(c) {
                if let Some((end, saved)) = cues
                    .iter()
                    .find_map(|(cue, saved)| cue_at(text, at, cue).map(|e| (e, *saved)))
                {
                    out.push_str(&text[last..at]);
                    out.push_str(saved);
                    last = end;
                    at = end;
                    prev = text[..end].chars().next_back();
                    continue;
                }
            }
            prev = Some(c);
            at += c.len_utf8();
        }
        out.push_str(&text[last..]);
        out
    }

    /// ADR 0262: the bucketed scan gives byte-identical output to the full scan on generated dictations and cue sets
    /// (mixed case, hyphens and commas between words, shared prefixes, non-ASCII letters whose lowercase differs).
    #[test]
    fn first_letter_buckets_match_the_full_scan() {
        const WORDS: &[&str] = &[
            "my",
            "My",
            "MY",
            "link",
            "Link",
            "calendar",
            "calendar-link",
            "work",
            "email",
            "the",
            "The",
            "İstanbul",
            "istanbul",
            "Straße",
            "STRASSE",
            "Élan",
            "élan",
            "o'brien",
            "O\u{2019}Brien",
            "x",
            "42",
            "ship",
            "it",
            "it's",
            "_tmp",
            "über",
            "Über",
        ];
        const GAPS: &[&str] = &[" ", "  ", ", ", "-", ". ", "\n", " - ", ",", "! ", "\t"];
        let mut seed: u64 = 0x9E37_79B9_7F4A_7C15;
        let mut next = |n: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed % n as u64) as usize
        };
        let mut checked = 0;
        for _ in 0..3000 {
            let mut text = String::new();
            for i in 0..(1 + next(14)) {
                if i > 0 {
                    text.push_str(GAPS[next(GAPS.len())]);
                }
                text.push_str(WORDS[next(WORDS.len())]);
            }
            if next(3) == 0 {
                text.push('.');
            }
            let mut sn = Vec::new();
            for j in 0..next(6) {
                let mut say = String::new();
                for k in 0..(1 + next(3)) {
                    if k > 0 {
                        say.push(' ');
                    }
                    say.push_str(WORDS[next(WORDS.len())]);
                }
                sn.push(s(&say, &format!("<{j}>")));
            }
            assert_eq!(
                expand_snippets(&text, &sn),
                expand_reference(&text, &sn),
                "text {text:?} snippets {sn:?}"
            );
            checked += 1;
        }
        assert_eq!(checked, 3000);
    }

    #[test]
    fn the_whole_dictation_becomes_the_saved_text_exactly() {
        let sn = [s("my calendar link", "https://cal.com/jared")];
        assert_eq!(expand_snippets("My calendar link.", &sn), "https://cal.com/jared");
        assert_eq!(expand_snippets("my calendar link", &sn), "https://cal.com/jared");
        assert_eq!(
            expand_snippets(" My calendar-link? ", &sn),
            "https://cal.com/jared"
        );
    }

    #[test]
    fn a_cue_inside_a_sentence_is_replaced_in_place() {
        let sn = [s("my calendar link", "https://cal.com/jared")];
        assert_eq!(
            expand_snippets("Grab a time here: my calendar link. Thanks!", &sn),
            "Grab a time here: https://cal.com/jared. Thanks!"
        );
        assert_eq!(
            expand_snippets("Here's My Calendar Link and my calendar link", &sn),
            "Here's https://cal.com/jared and https://cal.com/jared"
        );
    }

    #[test]
    fn only_whole_words_match() {
        let sn = [s("sig", "— Jared")];
        assert_eq!(
            expand_snippets("A signal and a sig.", &sn),
            "A signal and a — Jared."
        );
        assert_eq!(expand_snippets("design", &sn), "design");
        let sn = [s("my email", "j@qrtz.ai")];
        assert_eq!(expand_snippets("my emails are full", &sn), "my emails are full");
        assert_eq!(expand_snippets("tommy email", &sn), "tommy email");
    }

    #[test]
    fn longest_cue_wins_and_saved_text_is_not_expanded_again() {
        let sn = [
            s("my email", "j@qrtz.ai"),
            s("my work email", "jared@work.com"),
            s("jared", "JARED"),
        ];
        assert_eq!(
            expand_snippets("send it to my work email", &sn),
            "send it to jared@work.com"
        );
        assert_eq!(
            expand_snippets("send it to my email", &sn),
            "send it to j@qrtz.ai"
        );
    }

    #[test]
    fn multi_line_text_and_unicode_are_kept() {
        let sn = [s("sign off", "Best,\nJared")];
        assert_eq!(
            expand_snippets("Thanks for the help. Sign off", &sn),
            "Thanks for the help. Best,\nJared"
        );
        let sn = [s("café hours", "8–4 every day")];
        assert_eq!(
            expand_snippets("Café hours, please", &sn),
            "8–4 every day, please"
        );
    }

    #[test]
    fn no_snippets_or_no_cue_keeps_the_text() {
        assert_eq!(expand_snippets("hello there", &[]), "hello there");
        assert_eq!(
            expand_snippets("hello there", &[s("my link", "x")]),
            "hello there"
        );
        assert_eq!(expand_snippets("", &[s("my link", "x")]), "");
    }

    #[test]
    fn config_is_read_leniently() {
        let v = json!([
            {"say": "  my   link ", "text": "https://x.y"},
            {"say": "MY LINK", "text": "dup"},
            {"say": "", "text": "x"},
            {"say": "blank", "text": "   "},
            {"say": "...", "text": "x"},
            {"say": "@home", "text": "x"},
            {"say": 3, "text": "x"},
            "nope",
            {"say": "x".repeat(61), "text": "x"},
            {"say": "big", "text": "x".repeat(2001)},
            {"say": "sig", "text": "— J"}
        ]);
        assert_eq!(
            from_config(&v),
            vec![s("my link", "https://x.y"), s("sig", "— J")]
        );
        assert!(from_config(&json!(null)).is_empty());
        assert!(from_config(&json!({"say": "a", "text": "b"})).is_empty());
    }
}
