//! QRT-458: say the punctuation, anywhere. Spoken punctuation becomes the mark, on the device:
//!
//! "hi Sarah comma can we meet tomorrow question mark" → "hi Sarah, can we meet tomorrow?".
//!
//! Comma, period / full stop, question mark, exclamation mark / point, colon, semicolon / semi colon,
//! dash / em dash, open / close quote (and quotes), paren / parenthesis, bracket, new line, new paragraph,
//! "all caps" before one word, and "caps on … caps off". A sentence mark or a new paragraph capitalizes the
//! next word. Quotes, parentheses and brackets attach to the inside word.
//!
//! Noun guards keep ordinary speech as words: a determiner, preposition, copula or naming verb right before
//! the phrase ("a comma", "the colon", "which key is question mark"), a modifier ("a big question mark",
//! "mad dash"), a known noun adjunct ("grace period", "the trial period", "a new line of products"), and a
//! hyphen glued to the word ("pre-dash", "dash-like"). "period of course" is the mark; "a period of time" is
//! not.
//!
//! Runs after cleanup and only with cleanup on, before spoken lists and emoji (the service), and only when
//! say punctuation is on. A snippet's saved text is expanded later, so it is typed exactly as written.

/// Words that make the next phrase a noun ("a comma", "the colon", "an open quote").
const DETERMINERS: &[&str] = &[
    "a", "an", "the", "this", "that", "these", "those", "my", "your", "his", "her", "its", "our", "their",
    "no", "another", "any", "each", "every", "some",
];

/// Prepositions and conjunctions that introduce the mark as a noun ("of comma", "with period"). "on" and
/// "in" are not here: "still on question mark" and "still on period" are the mark.
const INTRODUCERS: &[&str] = &[
    "with", "without", "of", "for", "to", "from", "by", "after", "before", "than", "like", "as", "about",
    "into", "onto", "at", "plus", "minus", "and", "or", "nor", "but", "versus", "vs", "via", "per",
    "between",
];

/// Copulas and naming verbs. "which key is question mark" and "called Question Mark" stay words;
/// "the answer period" still becomes "the answer."
const COPULAS: &[&str] = &[
    "is", "are", "was", "were", "am", "be", "been", "being", "isn't", "aren't", "wasn't", "weren't", "it's",
    "that's", "what's", "here's", "there's",
];

/// Verbs that take the mark as an object ("add a comma" is already a determiner; "type comma", "say period").
const VERBS: &[&str] = &[
    "add", "adds", "added", "adding", "type", "types", "typed", "typing", "say", "says", "said", "use",
    "uses", "used", "using", "put", "puts", "putting", "insert", "inserts", "inserted", "need", "needs",
    "needed", "want", "wants", "wanted", "called", "named", "spelled", "spelt", "means", "mean", "press",
    "pressed", "hit", "write", "writes", "wrote", "include", "includes", "remove", "delete", "enter",
    "missing", "spell",
];

/// Adjectives that modify the mark as a noun ("a big question mark", "an emphatic exclamation point").
const MODIFIERS: &[&str] = &[
    "big", "little", "small", "huge", "giant", "large", "tiny", "final", "last", "single", "extra", "double",
    "trailing", "closing", "opening", "inverted", "stray", "lone", "emphatic", "serial", "oxford", "bold",
    "heavy", "missing", "another",
];

/// "the word comma", "which symbol".
const WORD_NOUNS: &[&str] = &[
    "word",
    "words",
    "letter",
    "letters",
    "character",
    "characters",
    "symbol",
    "symbols",
    "punctuation",
    "key",
    "keys",
    "button",
    "name",
    "term",
    "terms",
];

/// Noun adjuncts before "period" ("grace period", "the trial period", "time period", "pay period").
const PERIOD_BEFORE: &[&str] = &[
    "trial",
    "grace",
    "time",
    "pay",
    "waiting",
    "notice",
    "fiscal",
    "billing",
    "rental",
    "probation",
    "probationary",
    "incubation",
    "honeymoon",
    "transition",
    "transitional",
    "class",
    "school",
    "art",
    "history",
    "victorian",
    "medieval",
    "jurassic",
    "menstrual",
    "warranty",
    "cooling",
    "lock",
    "peak",
    "blackout",
    "enrollment",
    "election",
    "gestation",
    "introductory",
    "promotional",
    "accounting",
    "monthly",
    "dry",
    "reporting",
    "growth",
    "rest",
    "lunch",
    "break",
    "study",
    "testing",
    "initial",
    "current",
    "previous",
    "next",
    "late",
    "missed",
    "whole",
    "entire",
    "brief",
    "extended",
    "short",
    "long",
    "cool",
    "off",
    "review",
    "comment",
    "budget",
    "free",
    "first",
];

/// "period of time" / "period of growth" are the noun. "period of course" is the mark ("… period. Of course").
const PERIOD_OF_NOT: &[&str] = &["course"];

/// "period piece", "period drama".
const PERIOD_AFTER: &[&str] = &["piece", "pieces", "drama", "dramas", "costume", "costumes"];

/// "colon cancer", "the colon" is already a determiner.
const COLON_AFTER: &[&str] = &[
    "cancer",
    "cancers",
    "polyp",
    "polyps",
    "health",
    "cleanse",
    "cleansing",
    "irrigation",
    "scope",
];

/// "mad dash", "hundred yard dash", and "em" / "en" so a guarded "em dash" doesn't still convert "dash".
const DASH_BEFORE: &[&str] = &[
    "mad",
    "sudden",
    "quick",
    "hundred",
    "yard",
    "desperate",
    "fifty",
    "forty",
    "thirty",
    "twenty",
    "en",
    "em",
    "semi",
];

/// "a dash of salt", "dash cam", "dash home", "dash off".
const DASH_AFTER: &[&str] = &[
    "of", "cam", "camera", "light", "lights", "home", "off", "away", "out", "across", "toward", "towards",
    "back", "forward", "into", "through", "around", "down", "up",
];

/// ADR 0264: "dash to the store", "dash separated values" name the dash or the run, not the mark.
const DASH_NOUN_AFTER: &[&str] = &["to", "separated"];

/// "a new line of products", "our new line", "write a new paragraph". Wider than cleanup's determiner list
/// on purpose: cleanup already turned the real commands into breaks, so anything still spelled out is a noun.
const NEW_BEFORE: &[&str] = &[
    "a", "an", "the", "this", "that", "these", "those", "my", "your", "his", "its", "our", "their", "no",
    "another", "any", "each", "every", "some", "brand", "whole", "fresh", "product",
];

const NEW_AFTER: &[&str] = &[
    "of",
    "item",
    "items",
    "credit",
    "products",
    "product",
    "business",
    "work",
    "text",
    "code",
    "clothing",
    "thinking",
    "reasoning",
];

/// "in all caps", "with all caps", "use all caps for the title".
const ALL_CAPS_BEFORE: &[&str] = &[
    "in", "with", "of", "for", "use", "using", "used", "write", "set", "put", "type", "into",
];

/// The word after "all caps" is not the one to shout ("in all caps for titles", "all caps on …").
const ALL_CAPS_NEXT_REFUSE: &[&str] = &[
    "the", "a", "an", "of", "for", "to", "and", "or", "nor", "in", "on", "off", "with", "from", "by", "at",
    "as", "if", "then", "but", "that", "this", "these", "those",
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Comma,
    Period,
    Question,
    Exclaim,
    Colon,
    Semi,
    Dash,
    OpenQuote,
    CloseQuote,
    OpenParen,
    CloseParen,
    OpenBracket,
    CloseBracket,
    NewLine,
    NewParagraph,
    AllCaps,
    CapsOn,
    CapsOff,
}

struct Command {
    words: &'static [&'static str],
    kind: Kind,
}

/// Longer phrases first, so "em dash" wins over "dash" and "full stop" over a stray word.
const COMMANDS: &[Command] = &[
    Command {
        words: &["exclamation", "mark"],
        kind: Kind::Exclaim,
    },
    Command {
        words: &["exclamation", "point"],
        kind: Kind::Exclaim,
    },
    Command {
        words: &["question", "mark"],
        kind: Kind::Question,
    },
    Command {
        words: &["full", "stop"],
        kind: Kind::Period,
    },
    Command {
        words: &["semi", "colon"],
        kind: Kind::Semi,
    },
    Command {
        words: &["em", "dash"],
        kind: Kind::Dash,
    },
    Command {
        words: &["open", "quotes"],
        kind: Kind::OpenQuote,
    },
    Command {
        words: &["close", "quotes"],
        kind: Kind::CloseQuote,
    },
    Command {
        words: &["open", "quote"],
        kind: Kind::OpenQuote,
    },
    Command {
        words: &["close", "quote"],
        kind: Kind::CloseQuote,
    },
    Command {
        words: &["open", "parenthesis"],
        kind: Kind::OpenParen,
    },
    Command {
        words: &["close", "parenthesis"],
        kind: Kind::CloseParen,
    },
    Command {
        words: &["open", "paren"],
        kind: Kind::OpenParen,
    },
    Command {
        words: &["close", "paren"],
        kind: Kind::CloseParen,
    },
    Command {
        words: &["open", "bracket"],
        kind: Kind::OpenBracket,
    },
    Command {
        words: &["close", "bracket"],
        kind: Kind::CloseBracket,
    },
    Command {
        words: &["new", "paragraph"],
        kind: Kind::NewParagraph,
    },
    Command {
        words: &["new", "line"],
        kind: Kind::NewLine,
    },
    Command {
        words: &["all", "caps"],
        kind: Kind::AllCaps,
    },
    Command {
        words: &["caps", "on"],
        kind: Kind::CapsOn,
    },
    Command {
        words: &["caps", "off"],
        kind: Kind::CapsOff,
    },
    Command {
        words: &["comma"],
        kind: Kind::Comma,
    },
    Command {
        words: &["period"],
        kind: Kind::Period,
    },
    Command {
        words: &["colon"],
        kind: Kind::Colon,
    },
    Command {
        words: &["semicolon"],
        kind: Kind::Semi,
    },
    Command {
        words: &["dash"],
        kind: Kind::Dash,
    },
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pending {
    None,
    /// A comma, colon, semicolon or dash: drop one following auto "." and keep a single space.
    Mark,
    /// "." / "?" / "!": drop a doubled sentence mark and capitalize the next word.
    Sentence,
    /// An opening quote, paren or bracket, or a break: don't keep the space that was before the next word.
    Attach,
}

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

fn at<'a>(text: &'a str, words: &[Word], i: usize) -> &'a str {
    &text[words[i].start..words[i].end]
}

fn word_eq(word: &str, lit: &str) -> bool {
    if word.eq_ignore_ascii_case(lit) {
        return true;
    }
    word.contains('\u{2019}') && word.replace('\u{2019}', "'").eq_ignore_ascii_case(lit)
}

fn is_in(word: &str, list: &[&str]) -> bool {
    list.iter().any(|p| word_eq(word, p))
}

fn contains_ascii_ci(haystack: &[u8], needle: &[u8]) -> bool {
    haystack
        .windows(needle.len())
        .any(|w| w.eq_ignore_ascii_case(needle))
}

/// "new line" / "full stop" with any run of spaces or tabs between the words.
fn has_spaced_phrase(text: &[u8], a: &[u8], b: &[u8]) -> bool {
    let mut i = 0;
    while i + a.len() <= text.len() {
        let boundary = i == 0 || !text[i - 1].is_ascii_alphanumeric();
        if boundary && text[i..i + a.len()].eq_ignore_ascii_case(a) {
            let mut j = i + a.len();
            if j < text.len() && matches!(text[j], b' ' | b'\t') {
                while j < text.len() && matches!(text[j], b' ' | b'\t') {
                    j += 1;
                }
                let end = j + b.len();
                if end <= text.len()
                    && text[j..end].eq_ignore_ascii_case(b)
                    && (end == text.len() || !text[end].is_ascii_alphanumeric())
                {
                    return true;
                }
            }
        }
        i += 1;
    }
    false
}

fn may_contain(text: &str) -> bool {
    const NEEDLES: &[&[u8]] = &[
        b"comma",
        b"period",
        b"colon",
        b"dash",
        b"quote",
        b"paren",
        b"bracket",
        b"caps",
        b"exclamation",
        b"question",
    ];
    let b = text.as_bytes();
    NEEDLES.iter().any(|n| contains_ascii_ci(b, n))
        || has_spaced_phrase(b, b"new", b"line")
        || has_spaced_phrase(b, b"new", b"paragraph")
        || has_spaced_phrase(b, b"full", b"stop")
}

fn words_match(text: &str, words: &[Word], i: usize, phrase: &[&str]) -> bool {
    if i + phrase.len() > words.len() {
        return false;
    }
    for (j, p) in phrase.iter().enumerate() {
        if !at(text, words, i + j).eq_ignore_ascii_case(p) {
            return false;
        }
        if j > 0 {
            let gap = &text[words[i + j - 1].end..words[i + j].start];
            if gap.is_empty() || !gap.chars().all(|c| c == ' ' || c == '\t') {
                return false;
            }
        }
    }
    true
}

fn gap_has_hyphen(gap: &str) -> bool {
    gap.contains(['-', '\u{2013}'])
}

/// A hyphen glued to the command ("pre-dash", "dash-like", "semi-colon") is a word, not a mark.
fn hyphen_glued(text: &str, words: &[Word], i: usize, n: usize) -> bool {
    if i > 0 {
        if gap_has_hyphen(&text[words[i - 1].end..words[i].start]) {
            return true;
        }
    } else if text[..words[i].start]
        .trim_end_matches([' ', '\t'])
        .ends_with(['-', '\u{2013}'])
    {
        return true;
    }
    let end = words[i + n - 1].end;
    if i + n < words.len() {
        gap_has_hyphen(&text[end..words[i + n].start])
    } else {
        text[end..]
            .trim_start_matches([' ', '\t'])
            .starts_with(['-', '\u{2013}'])
    }
}

fn prev<'a>(text: &'a str, words: &[Word], i: usize) -> Option<&'a str> {
    i.checked_sub(1).map(|j| at(text, words, j))
}

fn mark_before(word: &str) -> bool {
    is_in(word, DETERMINERS)
        || is_in(word, INTRODUCERS)
        || is_in(word, COPULAS)
        || is_in(word, VERBS)
        || is_in(word, MODIFIERS)
        || is_in(word, WORD_NOUNS)
}

/// "Is there question mark" (the noun, its article dropped), not "Are you there question mark".
fn copula_there(text: &str, words: &[Word], i: usize) -> bool {
    i >= 2 && is_in(at(text, words, i - 1), &["there", "here"]) && is_in(at(text, words, i - 2), COPULAS)
}

fn is_digits(word: &str) -> bool {
    !word.is_empty() && word.bytes().all(|b| b.is_ascii_digit())
}

/// Where the last unguarded "caps off" sits, found in one backward pass (ADR 0264). Scanning forward from every
/// unmatched "caps on" was quadratic: 20k chars of "caps on " took ~43 ms.
fn last_caps_off(text: &str, words: &[Word]) -> Option<usize> {
    for k in (0..words.len().saturating_sub(1)).rev() {
        if words_match(text, words, k, &["caps", "off"]) {
            let guarded = k > 0 && is_in(at(text, words, k - 1), DETERMINERS);
            if !guarded {
                return Some(k);
            }
        }
    }
    None
}

/// Is there an unguarded "caps off" at or after the given word index?
fn find_caps_off(last: Option<usize>, from: usize) -> bool {
    last.is_some_and(|k| k >= from)
}

fn lexical_command_at(text: &str, words: &[Word], i: usize) -> bool {
    COMMANDS
        .iter()
        .any(|c| c.kind != Kind::CapsOff && words_match(text, words, i, c.words))
}

#[derive(Clone, Copy, Default)]
struct Depth {
    quote: u32,
    paren: u32,
    bracket: u32,
}

/// A closer inside an opener is the pair ("open paren a close paren" → "(a)"), not the noun "a close paren".
fn closer_inside(kind: Kind, depth: Depth) -> bool {
    match kind {
        Kind::CloseQuote => depth.quote > 0,
        Kind::CloseParen => depth.paren > 0,
        Kind::CloseBracket => depth.bracket > 0,
        _ => false,
    }
}

fn bump_depth(kind: Kind, depth: &mut Depth) {
    match kind {
        Kind::OpenQuote => depth.quote += 1,
        Kind::CloseQuote => depth.quote = depth.quote.saturating_sub(1),
        Kind::OpenParen => depth.paren += 1,
        Kind::CloseParen => depth.paren = depth.paren.saturating_sub(1),
        Kind::OpenBracket => depth.bracket += 1,
        Kind::CloseBracket => depth.bracket = depth.bracket.saturating_sub(1),
        _ => {}
    }
}

fn refused(
    text: &str,
    words: &[Word],
    i: usize,
    cmd: &Command,
    depth: Depth,
    caps_off: &dyn Fn() -> Option<usize>,
) -> bool {
    let n = cmd.words.len();
    if hyphen_glued(text, words, i, n) {
        return true;
    }
    // ADR 0265: a mark word right after a mark the recogniser already wrote ("end, question mark",
    // "Really? Question mark.", "Done. Period") stays a word; converting it typed ",?", "??" or "..".
    if matches!(
        cmd.kind,
        Kind::Comma | Kind::Period | Kind::Question | Kind::Exclaim | Kind::Colon | Kind::Semi
    ) && written_mark_before(text, words, i)
    {
        return true;
    }
    let prev = prev(text, words, i);
    let after = i + n;
    let next = words.get(after).map(|_| at(text, words, after));
    let next2 = words.get(after + 1).map(|_| at(text, words, after + 1));
    match cmd.kind {
        Kind::NewLine | Kind::NewParagraph => {
            prev.is_some_and(|p| is_in(p, NEW_BEFORE)) || next.is_some_and(|w| is_in(w, NEW_AFTER))
        }
        Kind::CloseQuote | Kind::CloseParen | Kind::CloseBracket if closer_inside(cmd.kind, depth) => false,
        Kind::OpenQuote
        | Kind::CloseQuote
        | Kind::OpenParen
        | Kind::CloseParen
        | Kind::OpenBracket
        | Kind::CloseBracket => prev.is_some_and(|p| is_in(p, DETERMINERS)),
        Kind::AllCaps => match next {
            None => true,
            Some(w)
                if is_in(w, ALL_CAPS_NEXT_REFUSE)
                    || word_eq(w, "please")
                    || lexical_command_at(text, words, after) =>
            {
                true
            }
            _ => prev.is_some_and(|p| is_in(p, DETERMINERS) || is_in(p, ALL_CAPS_BEFORE)),
        },
        Kind::CapsOn => {
            prev.is_some_and(|p| is_in(p, DETERMINERS) || is_in(p, ALL_CAPS_BEFORE))
                || !find_caps_off(caps_off(), after)
        }
        Kind::CapsOff => true,
        Kind::Dash => {
            prev.is_some_and(|p| mark_before(p) || is_in(p, DASH_BEFORE) || word_eq(p, "hyphen"))
                || next.is_some_and(|w| is_in(w, DASH_AFTER) || is_in(w, DASH_NOUN_AFTER))
        }
        Kind::Period => {
            if prev.is_some_and(|p| mark_before(p) || is_in(p, PERIOD_BEFORE))
                || next.is_some_and(|w| is_in(w, PERIOD_AFTER))
            {
                return true;
            }
            // "a period of time" is the noun (also caught by the determiner). "thanks period of course" is the mark.
            if next.is_some_and(|w| word_eq(w, "of")) && !next2.is_some_and(|w| is_in(w, PERIOD_OF_NOT)) {
                return true;
            }
            false
        }
        Kind::Colon => {
            prev.is_some_and(|p| mark_before(p) || word_eq(p, "semi"))
                || next.is_some_and(|w| is_in(w, COLON_AFTER) || word_eq(w, "separated"))
        }
        Kind::Comma => {
            prev.is_some_and(|p| mark_before(p) || is_in(p, &["serial", "oxford"]))
                || next.is_some_and(|w| word_eq(w, "separated"))
        }
        Kind::Question | Kind::Exclaim => {
            prev.is_some_and(|p| mark_before(p) || is_digits(p)) || copula_there(text, words, i)
        }
        Kind::Semi => prev.is_some_and(mark_before) || next.is_some_and(|w| word_eq(w, "separated")),
    }
}

fn match_command(
    text: &str,
    words: &[Word],
    i: usize,
    shout: bool,
    depth: Depth,
    caps_off: &dyn Fn() -> Option<usize>,
) -> Option<(usize, Kind)> {
    for cmd in COMMANDS {
        if !words_match(text, words, i, cmd.words) {
            continue;
        }
        if cmd.kind == Kind::CapsOff {
            if shout {
                return Some((cmd.words.len(), Kind::CapsOff));
            }
            continue;
        }
        if refused(text, words, i, cmd, depth, caps_off) {
            continue;
        }
        return Some((cmd.words.len(), cmd.kind));
    }
    None
}

fn push_gap(out: &mut String, gap: &str, pending: Pending, before_command: bool) {
    let mut g = gap;
    match pending {
        Pending::Sentence => g = g.trim_start_matches(['.', '!', '?']),
        Pending::Attach => g = g.trim_start_matches([' ', '\t']),
        Pending::Mark => {
            if let Some(rest) = g.strip_prefix('.') {
                if rest.is_empty() || rest.starts_with([' ', '\t', '\n']) {
                    g = rest;
                }
            }
        }
        Pending::None => {}
    }
    if before_command {
        out.push_str(g.trim_end_matches([' ', '\t']));
        return;
    }
    if matches!(pending, Pending::Mark | Pending::Sentence)
        && !g.is_empty()
        && !g.contains('\n')
        && g.chars().all(|c| c == ' ' || c == '\t')
    {
        out.push(' ');
        return;
    }
    out.push_str(g);
}

fn push_capitalized(out: &mut String, w: &str) {
    let mut cs = w.chars();
    if let Some(c) = cs.next() {
        for up in c.to_uppercase() {
            out.push(up);
        }
        out.push_str(cs.as_str());
    }
}

fn push_break(out: &mut String, paragraphs: bool) {
    if paragraphs {
        while out.ends_with('\n') {
            out.pop();
        }
        out.push_str("\n\n");
    } else if !out.ends_with('\n') {
        out.push('\n');
    }
}

fn push_open(out: &mut String, mark: char) {
    if !out.is_empty() && !out.ends_with([' ', '\n', '\t', '"', '(', '[', '{']) {
        out.push(' ');
    }
    out.push(mark);
}

fn push_close(out: &mut String, mark: char) {
    if out.ends_with([' ', '\t']) {
        out.pop();
    }
    out.push(mark);
}

fn push_dash(out: &mut String) {
    if !out.is_empty() && !out.ends_with([' ', '\n', '\t']) {
        out.push(' ');
    }
    out.push('\u{2014}');
}

/// ADR 0265: abbreviations whose "." is not a sentence end (cleanup's ADR 0120 list, plus a few more).
const DOTTED_ABBREVIATIONS: &[&str] = &[
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "approx", "inc", "ltd", "corp", "mt",
    "dept", "ave", "blvd", "fig", "no", "vol",
];

/// ADR 0265: the gap between the previous word (or the start) and the command holds a mark the recogniser wrote:
/// `,` `.` `?` `!` `;` `:` or `…`, or a "." that ends a sentence. A "." after a single letter ("p.m.", "U.S.",
/// "J. R."), a number, or a known abbreviation ("etc.", "Dr.", "No.") belongs to that token, so
/// "at 9 a.m. comma sharp" still becomes "at 9 a.m., sharp".
fn written_mark_before(text: &str, words: &[Word], i: usize) -> bool {
    let from = i.checked_sub(1).map_or(0, |j| words[j].end);
    let gap = &text[from..words[i].start];
    if gap.contains([',', '?', '!', ';', ':', '\u{2026}']) {
        return true;
    }
    if !gap.contains('.') {
        return false;
    }
    let Some(j) = i.checked_sub(1) else {
        return true;
    };
    let prev = at(text, words, j);
    let dotted_token = prev.chars().count() == 1
        || prev.chars().all(|c| c.is_ascii_digit())
        || is_in(prev, DOTTED_ABBREVIATIONS);
    !dotted_token
}

/// The dictation with spoken punctuation replaced by marks (see the module doc).
pub fn spoken_punctuation(text: &str) -> String {
    if !may_contain(text) {
        return text.to_owned();
    }
    let words = words_of(text);
    if words.is_empty() {
        return text.to_owned();
    }
    let mut out = String::with_capacity(text.len());
    let mut cursor = 0;
    let mut i = 0;
    let mut cap_next = false;
    let mut shout = false;
    let mut shout_once = false;
    let mut pending = Pending::None;
    let mut depth = Depth::default();
    // ADR 0264: the "caps off" positions are found once, and only if some "caps on" asks for them.
    let caps_off = std::cell::OnceCell::new();
    let caps_off = || *caps_off.get_or_init(|| last_caps_off(text, &words));
    while i < words.len() {
        if let Some((n, kind)) = match_command(text, &words, i, shout, depth, &caps_off) {
            push_gap(&mut out, &text[cursor..words[i].start], pending, true);
            pending = Pending::None;
            match kind {
                Kind::Comma => {
                    out.push(',');
                    pending = Pending::Mark;
                }
                Kind::Period => {
                    out.push('.');
                    cap_next = true;
                    pending = Pending::Sentence;
                }
                Kind::Question => {
                    out.push('?');
                    cap_next = true;
                    pending = Pending::Sentence;
                }
                Kind::Exclaim => {
                    out.push('!');
                    cap_next = true;
                    pending = Pending::Sentence;
                }
                Kind::Colon => {
                    out.push(':');
                    pending = Pending::Mark;
                }
                Kind::Semi => {
                    out.push(';');
                    pending = Pending::Mark;
                }
                Kind::Dash => {
                    push_dash(&mut out);
                    pending = Pending::Mark;
                }
                Kind::OpenQuote => {
                    push_open(&mut out, '"');
                    pending = Pending::Attach;
                }
                Kind::CloseQuote => push_close(&mut out, '"'),
                Kind::OpenParen => {
                    push_open(&mut out, '(');
                    pending = Pending::Attach;
                }
                Kind::CloseParen => push_close(&mut out, ')'),
                Kind::OpenBracket => {
                    push_open(&mut out, '[');
                    pending = Pending::Attach;
                }
                Kind::CloseBracket => push_close(&mut out, ']'),
                Kind::NewLine => {
                    push_break(&mut out, false);
                    pending = Pending::Attach;
                }
                Kind::NewParagraph => {
                    push_break(&mut out, true);
                    cap_next = true;
                    pending = Pending::Attach;
                }
                Kind::AllCaps => {
                    shout_once = true;
                    if out.is_empty() || out.ends_with([' ', '\n', '\t']) {
                        pending = Pending::Attach;
                    }
                }
                Kind::CapsOn => {
                    shout = true;
                    if out.is_empty() || out.ends_with([' ', '\n', '\t']) {
                        pending = Pending::Attach;
                    }
                }
                Kind::CapsOff => {
                    shout = false;
                    shout_once = false;
                }
            }
            bump_depth(kind, &mut depth);
            cursor = words[i + n - 1].end;
            i += n;
            continue;
        }
        push_gap(&mut out, &text[cursor..words[i].start], pending, false);
        pending = Pending::None;
        let w = at(text, &words, i);
        if shout || shout_once {
            out.push_str(&w.to_uppercase());
            shout_once = false;
            cap_next = false;
        } else if cap_next {
            push_capitalized(&mut out, w);
            cap_next = false;
        } else {
            out.push_str(w);
        }
        cursor = words[i].end;
        i += 1;
    }
    push_gap(&mut out, &text[cursor..], pending, false);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cleanup::cleanup_dictation;
    use crate::lists::spoken_lists;

    fn p(s: &str) -> String {
        spoken_punctuation(s)
    }

    #[test]
    fn the_users_sentence_becomes_marks_after_cleanup() {
        let cleaned = cleanup_dictation("hi Sarah comma can we meet tomorrow question mark", &[], true).text;
        assert_eq!(spoken_punctuation(&cleaned), "Hi Sarah, can we meet tomorrow?");
        assert_eq!(
            p("hi Sarah comma can we meet tomorrow question mark."),
            "hi Sarah, can we meet tomorrow?"
        );
        assert_eq!(
            p("hi Sarah comma can we meet tomorrow question mark"),
            "hi Sarah, can we meet tomorrow?"
        );
    }

    #[test]
    fn every_core_mark_with_spacing() {
        assert_eq!(p("eggs comma milk comma and bread"), "eggs, milk, and bread");
        assert_eq!(p("eggs comma milk comma and bread."), "eggs, milk, and bread.");
        assert_eq!(p("hello comma."), "hello,");
        assert_eq!(p("hello comma period"), "hello,.");
        assert_eq!(p("see you period thanks"), "see you. Thanks");
        assert_eq!(p("see you full stop thanks"), "see you. Thanks");
        assert_eq!(p("see you period."), "see you.");
        assert_eq!(p("see you period. Next"), "see you. Next");
        assert_eq!(p("done period i left"), "done. I left");
        assert_eq!(p("done period i'm here"), "done. I'm here");
        assert_eq!(p("on question mark really"), "on? Really");
        assert_eq!(p("on question mark."), "on?");
        assert_eq!(
            p("Is the meeting still on question mark"),
            "Is the meeting still on?"
        );
        assert_eq!(p("Are you there question mark"), "Are you there?");
        assert_eq!(p("wow exclamation point go"), "wow! Go");
        assert_eq!(p("wow exclamation mark."), "wow!");
        assert_eq!(p("plan colon ship it"), "plan: ship it");
        assert_eq!(p("plan colon."), "plan:");
        assert_eq!(p("ready semicolon go"), "ready; go");
        assert_eq!(p("ready semi colon go"), "ready; go");
        assert_eq!(p("ready semicolon."), "ready;");
        assert_eq!(p("hello dash world"), "hello — world");
        assert_eq!(p("hello em dash world"), "hello — world");
        assert_eq!(p("hello dash."), "hello —");
        assert_eq!(p("dash world"), "— world");
    }

    #[test]
    fn quotes_parens_and_brackets_attach_and_pair() {
        assert_eq!(
            p("she said open quote hello close quote today"),
            "she said \"hello\" today"
        );
        assert_eq!(p("open quote hello close quote"), "\"hello\"");
        assert_eq!(p("open quotes hello close quotes"), "\"hello\"");
        assert_eq!(
            p("she said open quote hello comma friend close quote"),
            "she said \"hello, friend\""
        );
        assert_eq!(p("see open paren note close paren please"), "see (note) please");
        assert_eq!(p("open parenthesis hello close parenthesis"), "(hello)");
        assert_eq!(p("item open bracket one close bracket"), "item [one]");
        assert_eq!(p("open paren open paren a close paren close paren"), "((a))");
        assert_eq!(p("open paren a close paren"), "(a)");
        assert_eq!(p("open quote a close quote"), "\"a\"");
        assert_eq!(p("hello comma open quote hi close quote"), "hello, \"hi\"");
    }

    #[test]
    fn caps_new_line_and_new_paragraph() {
        assert_eq!(p("all caps hello"), "HELLO");
        assert_eq!(p("say all caps hello"), "say HELLO");
        assert_eq!(p("all caps don't"), "DON'T");
        assert_eq!(p("caps on hello world caps off"), "HELLO WORLD");
        assert_eq!(p("please caps on yes caps off"), "please YES");
        assert_eq!(p("caps on hello comma world caps off"), "HELLO, WORLD");
        assert_eq!(p("caps on hello caps off now"), "HELLO now");
        assert_eq!(p("hello new line world"), "hello\nworld");
        assert_eq!(p("hello new paragraph world"), "hello\n\nWorld");
        assert_eq!(p("eggs new line milk new line bread"), "eggs\nmilk\nbread");
        assert_eq!(p("call her new line then send it"), "call her\nthen send it");
        assert_eq!(
            p("thanks period of course I'll come"),
            "thanks. Of course I'll come"
        );
    }

    #[test]
    fn case_does_not_matter_and_plurals_stay_words() {
        assert_eq!(p("Hello COMMA there"), "Hello, there");
        assert_eq!(p("Hello PERIOD next"), "Hello. Next");
        assert_eq!(p("Question mark really"), "? Really");
        for t in ["commas", "periods", "colons", "dashes", "semicolons", "quotes"] {
            assert_eq!(p(t), t, "{t}");
        }
    }

    #[test]
    fn noun_guards_keep_the_word() {
        for t in [
            "add a comma",
            "the comma",
            "a comma",
            "type comma",
            "say comma",
            "the word comma",
            "serial comma",
            "oxford comma",
            "the trial period",
            "the trial period ends Friday.",
            "a period of time",
            "this is a period of growth.",
            "grace period",
            "time period",
            "pay period",
            "waiting period",
            "class period",
            "period of time",
            "period of growth",
            "a big question mark",
            "Is it a big question mark",
            "That's still a big question mark.",
            "Which key is question mark",
            "The band was called Question Mark",
            "How do I type question mark",
            "Put a question mark",
            "Is there question mark",
            "error 404 question mark",
            "an exclamation point",
            "an emphatic exclamation point",
            "Shift 1 exclamation point",
            "a colon",
            "the colon",
            "my colon",
            "colon cancer",
            "a semicolon",
            "the semicolon",
            "a dash of salt",
            "mad dash",
            "hundred yard dash",
            "dash home",
            "an em dash",
            "the em dash",
            "a new line of products",
            "our new line in May",
            "write a new paragraph",
            "brand new line",
            "an open quote",
            "the open quote",
            "the close quote",
            "the open paren",
            "a close parenthesis",
            "the open bracket",
            "in all caps",
            "use all caps for the title",
            "the caps on the bottle",
            "all caps",
            "caps on hello",
            "pre-dash",
            "dash-like mark",
            "well-known",
            "semi-colon",
            "That's a good question.",
            "dashboard",
            "periodic review",
            "the question is open.",
        ] {
            assert_eq!(p(t), t, "{t:?}");
        }
    }

    #[test]
    fn spoken_lists_still_form_and_prose_lists_stay() {
        let t = p("First buy milk comma second call mom period third pay rent.");
        assert_eq!(t, "First buy milk, second call mom. Third pay rent.");
        assert_eq!(spoken_lists(&t), "1. Buy milk\n2. Call mom\n3. Pay rent");

        let b = p("Bullet point milk comma bullet point eggs period");
        assert_eq!(b, "Bullet point milk, bullet point eggs.");
        assert_eq!(spoken_lists(&b), "- Milk\n- Eggs");

        let n = p("number one milk comma number two eggs comma number three bread period");
        assert_eq!(n, "number one milk, number two eggs, number three bread.");
        assert_eq!(spoken_lists(&n), "1. Milk\n2. Eggs\n3. Bread");

        let prose = "First, check the second option and the third option.";
        assert_eq!(p(prose), prose);
        assert_eq!(spoken_lists(&p(prose)), prose);
    }

    #[test]
    fn a_second_pass_changes_nothing() {
        for t in [
            "hi Sarah comma can we meet tomorrow question mark.",
            "she said open quote hello comma friend close quote",
            "caps on hello world caps off",
            "hello new paragraph world",
            "a period of time",
            "hello — world",
            "",
            "...",
        ] {
            let once = p(t);
            assert_eq!(p(&once), once, "{t:?} -> {once:?}");
        }
    }

    #[test]
    fn a_long_dictation_with_no_command_is_returned_as_is() {
        let t = "we should ship the release on friday and tell everyone ".repeat(80);
        assert_eq!(p(&t), t);
    }

    /// ADR 0264: ordinary speech that QRT-458 turned into marks stays as spoken.
    #[test]
    fn ordinary_speech_with_mark_words_stays_words() {
        // False-positive vectors: the words are the noun, the verb or a request, not the mark.
        for t in [
            "dash to the store",
            "dash to the store.",
            "please dash to the store",
            "dash to the finish line",
            "100 meter dash to the finish",
            "hyphen dash",
            "a hyphen dash",
            "use hyphen dash underscore",
            "hyphen dash.",
            "dash separated values",
            "dash separated",
            "space dash separated",
            "all caps please",
            "all caps please.",
            "make the title all caps please",
            "the password is all caps please",
            "all caps please and thank you",
            "colon separated",
            "colon separated values",
            "names colon separated",
            "colon separated by commas",
            "Colon separated values",
            "semicolon separated",
            "semicolon separated list",
            "semi colon separated",
            "semi colon separated values",
            "comma separated",
            "comma separated list",
            "comma separated values",
        ] {
            assert_eq!(p(t), t, "{t:?}");
        }
    }

    /// ADR 0264: the real marks next to those words still become marks (positive vectors).
    #[test]
    fn marks_beside_the_new_guards_still_convert() {
        for (t, want) in [
            ("hello dash world", "hello — world"),
            ("dash world", "— world"),
            ("hello em dash world", "hello — world"),
            ("I need to dash home", "I need to dash home"),
            ("we dash to the store", "we dash to the store"),
            ("note dash see below", "note — see below"),
            ("all caps hello", "HELLO"),
            ("all caps stop", "STOP"),
            ("say all caps yes please", "say YES please"),
            ("put it in all caps please", "put it in all caps please"),
            ("note colon the following", "note: the following"),
            ("note colon separate the files", "note: separate the files"),
            ("plan colon ship it", "plan: ship it"),
            ("ingredients colon flour comma sugar", "ingredients: flour, sugar"),
            ("ready semicolon go", "ready; go"),
            ("ready semi colon go", "ready; go"),
            ("eggs comma milk comma and bread", "eggs, milk, and bread"),
            ("the values are comma separated", "the values are comma separated"),
        ] {
            assert_eq!(p(t), want, "{t:?}");
        }
    }

    /// ADR 0264: "caps off" before a later "caps on" doesn't open it; one after does; a guarded one doesn't.
    #[test]
    fn caps_on_looks_only_forward_for_caps_off() {
        assert_eq!(p("caps off caps on hello"), "caps off caps on hello");
        assert_eq!(p("caps off then caps on hello caps off"), "caps off then HELLO");
        assert_eq!(p("caps on hello the caps off"), "caps on hello the caps off");
        assert_eq!(p("caps on caps on hello caps off"), "HELLO");
        assert_eq!(p("caps on hello caps off caps on world"), "HELLO caps on world");
        assert_eq!(p("caps off"), "caps off");
    }

    /// ADR 0265: a mark word right after a mark the recogniser already wrote stays a word (false positives:
    /// converting typed ",?", ",,", "??", ".." or ".,").
    #[test]
    fn a_mark_word_after_a_written_mark_stays_a_word() {
        for t in [
            "What do I add at the end, question mark",
            "What do I add at the end, question mark.",
            "Really, question mark",
            "Is it done, question mark",
            "Stop, period",
            "Thanks, period",
            "Yes, full stop",
            "First, comma second",
            "Dear Sir, comma I am writing.",
            "Apples, comma, bananas",
            "Note, colon see below.",
            "Item, semicolon next",
            "Hello; comma world",
            "Hello: colon world",
            "See below; colon details.",
            "Really? Question mark.",
            "Is it over? Period.",
            "Are we done? Full stop.",
            "Which one is it? Comma or period.",
            "Really? Exclamation point.",
            "Done. Period",
            "Done. Period.",
            "Hello. Comma world.",
            "Okay. Comma. Next.",
            "Stop. Full stop.",
            "Okay. Question mark.",
            "Wow! Exclamation point.",
            "Yes! Period.",
            "Wait... comma what.",
            "Done... Comma next.",
            "U.S., comma",
        ] {
            assert_eq!(p(t), t, "{t:?}");
        }
    }

    /// ADR 0265: spoken marks after a plain word, a quote, or a dotted abbreviation / initial still convert, and
    /// breaks, caps, quotes and dashes after a written mark still work (positive vectors).
    #[test]
    fn marks_away_from_written_marks_still_convert() {
        for (t, want) in [
            (
                "hi Sarah comma can we meet tomorrow question mark.",
                "hi Sarah, can we meet tomorrow?",
            ),
            ("So, are you coming question mark", "So, are you coming?"),
            ("Well, why not question mark", "Well, why not?"),
            ("eggs comma milk comma and bread", "eggs, milk, and bread"),
            ("see you period thanks", "see you. Thanks"),
            ("Are you there question mark", "Are you there?"),
            ("she said \"hi\" comma bye", "she said \"hi\", bye"),
            (
                "she said open quote hello close quote comma then left",
                "she said \"hello\", then left",
            ),
            ("Meet at 3 p.m. comma then leave.", "Meet at 3 p.m., then leave."),
            ("at 9 a.m. comma sharp", "at 9 a.m., sharp"),
            ("The U.S. comma Canada.", "The U.S., Canada."),
            ("e.g. comma this.", "e.g., this."),
            ("i.e. comma that.", "i.e., that."),
            ("Ph.D. comma", "Ph.D.,"),
            ("J. R. comma", "J. R.,"),
            ("etc. comma more", "etc., more"),
            ("approx. comma", "approx.,"),
            ("No. 5 comma please.", "No. 5, please."),
            ("See fig. 2 comma then.", "See fig. 2, then."),
            (
                "Bring snacks, drinks, etc. question mark.",
                "Bring snacks, drinks, etc.?",
            ),
            ("St. Louis comma Missouri.", "St. Louis, Missouri."),
            ("google.com period", "google.com."),
            ("qrtz.ai comma docs", "qrtz.ai, docs"),
            ("3.5 period", "3.5."),
            ("Wait, new line please", "Wait,\nplease"),
            ("Done, new paragraph next", "Done,\n\nNext"),
            ("Great. All caps yes.", "Great. YES."),
            ("Stop. Caps on go caps off.", "Stop. GO."),
            ("She left. Open quote bye close quote.", "She left. \"bye\"."),
            ("Hi. Dash there.", "Hi. — there."),
            ("Hello, dash world", "Hello, — world"),
        ] {
            assert_eq!(p(t), want, "{t:?}");
        }
    }
}
