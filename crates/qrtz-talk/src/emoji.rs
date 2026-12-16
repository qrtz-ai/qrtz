//! QRT-449: say an emoji. A spoken emoji name followed by the word "emoji" becomes the emoji, like phone dictation:
//! "sounds good thumbs up emoji" → "sounds good 👍", "fire emoji" → "🔥". On the device, a table lookup.
//!
//! - Only when "emoji" is said right after a known name, so "I'm on fire" and "a new emoji" stay words.
//! - The name is up to [`MAX_NAME_WORDS`] words joined by spaces or hyphens ("thumbs-up emoji"), any case (cleanup
//!   capitalises a sentence start: "Fire emoji"). The longest known name wins ("red heart" over "heart").
//! - A period right after an emoji that ends the dictation is dropped (cleanup adds one; nobody ends a text "🔥.").
//! - Runs after cleanup and only with cleanup on (the service), and before snippets, so a snippet's saved text is
//!   typed exactly as written.

use std::collections::HashMap;
use std::sync::LazyLock;

/// The most words in a name ("rolling on the floor laughing").
pub const MAX_NAME_WORDS: usize = 5;

/// The word that asks for an emoji.
const TRIGGER: &str = "emoji";

/// Spoken names (lowercase, single spaces) and the emoji they stand for. Synonyms are separate rows.
pub const NAMES: &[(&str, &str)] = &[
    // Hands
    ("thumbs up", "👍"),
    ("thumb up", "👍"),
    ("thumbs down", "👎"),
    ("thumb down", "👎"),
    ("clap", "👏"),
    ("clapping", "👏"),
    ("clapping hands", "👏"),
    ("pray", "🙏"),
    ("praying", "🙏"),
    ("praying hands", "🙏"),
    ("folded hands", "🙏"),
    ("raised hands", "🙌"),
    ("raising hands", "🙌"),
    ("wave", "👋"),
    ("waving", "👋"),
    ("waving hand", "👋"),
    ("ok hand", "👌"),
    ("okay hand", "👌"),
    ("ok", "👌"),
    ("okay", "👌"),
    ("muscle", "💪"),
    ("flexed biceps", "💪"),
    ("flex", "💪"),
    ("strong arm", "💪"),
    ("fingers crossed", "🤞"),
    ("crossed fingers", "🤞"),
    ("peace", "✌️"),
    ("peace sign", "✌️"),
    ("victory hand", "✌️"),
    ("rock on", "🤘"),
    ("call me", "🤙"),
    ("fist bump", "👊"),
    ("handshake", "🤝"),
    ("heart hands", "🫶"),
    ("point up", "☝️"),
    ("pointing up", "☝️"),
    ("point right", "👉"),
    ("pointing right", "👉"),
    ("point left", "👈"),
    ("pointing left", "👈"),
    ("point down", "👇"),
    ("pointing down", "👇"),
    ("writing hand", "✍️"),
    ("nail polish", "💅"),
    // Faces
    ("smile", "🙂"),
    ("smiley", "🙂"),
    ("smiley face", "🙂"),
    ("smiling", "🙂"),
    ("smiling face", "🙂"),
    ("happy", "🙂"),
    ("happy face", "🙂"),
    ("grin", "😀"),
    ("grinning", "😀"),
    ("grinning face", "😀"),
    ("big smile", "😄"),
    ("blush", "😊"),
    ("blushing", "😊"),
    ("laughing", "😂"),
    ("laugh", "😂"),
    ("laughing crying", "😂"),
    ("crying laughing", "😂"),
    ("laugh crying", "😂"),
    ("tears of joy", "😂"),
    ("face with tears of joy", "😂"),
    ("joy", "😂"),
    ("lol", "😂"),
    ("rofl", "🤣"),
    ("rolling on the floor laughing", "🤣"),
    ("wink", "😉"),
    ("winking", "😉"),
    ("winky face", "😉"),
    ("winking face", "😉"),
    ("heart eyes", "😍"),
    ("star struck", "🤩"),
    ("star eyes", "🤩"),
    ("kiss", "😘"),
    ("kissing", "😘"),
    ("blowing a kiss", "😘"),
    ("blow a kiss", "😘"),
    ("cool", "😎"),
    ("sunglasses", "😎"),
    ("cool face", "😎"),
    ("thinking", "🤔"),
    ("thinking face", "🤔"),
    ("hmm", "🤔"),
    ("upside down", "🙃"),
    ("upside down face", "🙃"),
    ("eye roll", "🙄"),
    ("rolling eyes", "🙄"),
    ("eyes rolling", "🙄"),
    ("smirk", "😏"),
    ("smirking", "😏"),
    ("grimace", "😬"),
    ("grimacing", "😬"),
    ("sweat smile", "😅"),
    ("nervous", "😅"),
    ("nervous laugh", "😅"),
    ("relieved", "😌"),
    ("sad", "😢"),
    ("sad face", "😢"),
    ("crying", "😢"),
    ("cry", "😢"),
    ("sob", "😭"),
    ("sobbing", "😭"),
    ("loudly crying", "😭"),
    ("frown", "☹️"),
    ("frowning", "☹️"),
    ("worried", "😟"),
    ("disappointed", "😞"),
    ("confused", "😕"),
    ("neutral", "😐"),
    ("neutral face", "😐"),
    ("straight face", "😐"),
    ("expressionless", "😑"),
    ("angry", "😠"),
    ("angry face", "😠"),
    ("mad", "😡"),
    ("furious", "😡"),
    ("rage", "😡"),
    ("triumph", "😤"),
    ("huff", "😤"),
    ("scream", "😱"),
    ("screaming", "😱"),
    ("shocked", "😱"),
    ("mind blown", "🤯"),
    ("exploding head", "🤯"),
    ("tired", "😫"),
    ("weary", "😩"),
    ("sleepy", "😴"),
    ("sleeping", "😴"),
    ("yawn", "🥱"),
    ("yawning", "🥱"),
    ("sick", "🤒"),
    ("nauseated", "🤢"),
    ("hot face", "🥵"),
    ("cold face", "🥶"),
    ("freezing", "🥶"),
    ("pleading", "🥺"),
    ("pleading face", "🥺"),
    ("puppy eyes", "🥺"),
    ("puppy dog eyes", "🥺"),
    ("party face", "🥳"),
    ("partying face", "🥳"),
    ("tongue out", "😛"),
    ("silly", "🤪"),
    ("zany", "🤪"),
    ("crazy face", "🤪"),
    ("drooling", "🤤"),
    ("money face", "🤑"),
    ("monocle", "🧐"),
    ("nerd", "🤓"),
    ("nerd face", "🤓"),
    ("hug", "🤗"),
    ("hugging", "🤗"),
    ("hugging face", "🤗"),
    ("shush", "🤫"),
    ("shushing", "🤫"),
    ("zipper mouth", "🤐"),
    ("salute", "🫡"),
    ("saluting", "🫡"),
    ("melting", "🫠"),
    ("melting face", "🫠"),
    ("shrug", "🤷"),
    ("shrugging", "🤷"),
    ("facepalm", "🤦"),
    ("face palm", "🤦"),
    ("angel", "😇"),
    ("halo", "😇"),
    ("devil", "😈"),
    ("smiling devil", "😈"),
    ("skull", "💀"),
    ("dead", "💀"),
    ("skull and crossbones", "☠️"),
    ("clown", "🤡"),
    ("ghost", "👻"),
    ("alien", "👽"),
    ("robot", "🤖"),
    ("poop", "💩"),
    ("pile of poo", "💩"),
    ("see no evil", "🙈"),
    ("see no evil monkey", "🙈"),
    ("hear no evil", "🙉"),
    ("speak no evil", "🙊"),
    ("eyes", "👀"),
    ("brain", "🧠"),
    // Hearts
    ("heart", "❤️"),
    ("red heart", "❤️"),
    ("love heart", "❤️"),
    ("orange heart", "🧡"),
    ("yellow heart", "💛"),
    ("green heart", "💚"),
    ("blue heart", "💙"),
    ("purple heart", "💜"),
    ("black heart", "🖤"),
    ("white heart", "🤍"),
    ("pink heart", "🩷"),
    ("brown heart", "🤎"),
    ("broken heart", "💔"),
    ("sparkling heart", "💖"),
    ("two hearts", "💕"),
    // Celebration and symbols
    ("fire", "🔥"),
    ("flame", "🔥"),
    ("100", "💯"),
    ("hundred", "💯"),
    ("one hundred", "💯"),
    ("hundred points", "💯"),
    ("party", "🎉"),
    ("party popper", "🎉"),
    ("tada", "🎉"),
    ("ta da", "🎉"),
    ("celebrate", "🎉"),
    ("celebration", "🎉"),
    ("confetti", "🎊"),
    ("confetti ball", "🎊"),
    ("balloon", "🎈"),
    ("gift", "🎁"),
    ("present", "🎁"),
    ("birthday cake", "🎂"),
    ("cake", "🎂"),
    ("cheers", "🥂"),
    ("clinking glasses", "🥂"),
    ("champagne", "🍾"),
    ("trophy", "🏆"),
    ("gold medal", "🥇"),
    ("medal", "🥇"),
    ("crown", "👑"),
    ("gem", "💎"),
    ("diamond", "💎"),
    ("sparkles", "✨"),
    ("sparkle", "✨"),
    ("star", "⭐"),
    ("glowing star", "🌟"),
    ("rocket", "🚀"),
    ("lightning", "⚡"),
    ("lightning bolt", "⚡"),
    ("zap", "⚡"),
    ("high voltage", "⚡"),
    ("boom", "💥"),
    ("explosion", "💥"),
    ("collision", "💥"),
    ("zzz", "💤"),
    ("sweat drops", "💦"),
    ("check", "✅"),
    ("check mark", "✅"),
    ("checkmark", "✅"),
    ("green check", "✅"),
    ("tick", "✅"),
    ("cross mark", "❌"),
    ("red x", "❌"),
    ("x", "❌"),
    ("warning", "⚠️"),
    ("warning sign", "⚠️"),
    ("stop sign", "🛑"),
    ("no entry", "⛔"),
    ("red circle", "🔴"),
    ("green circle", "🟢"),
    ("yellow circle", "🟡"),
    ("target", "🎯"),
    ("bullseye", "🎯"),
    ("direct hit", "🎯"),
    ("speech bubble", "💬"),
    ("thought bubble", "💭"),
    ("light bulb", "💡"),
    ("lightbulb", "💡"),
    ("idea", "💡"),
    // Work and things
    ("chart", "📈"),
    ("chart up", "📈"),
    ("chart increasing", "📈"),
    ("stonks", "📈"),
    ("chart down", "📉"),
    ("chart decreasing", "📉"),
    ("calendar", "📅"),
    ("memo", "📝"),
    ("note", "📝"),
    ("pushpin", "📌"),
    ("pin", "📌"),
    ("paperclip", "📎"),
    ("link", "🔗"),
    ("lock", "🔒"),
    ("key", "🔑"),
    ("bell", "🔔"),
    ("megaphone", "📣"),
    ("loudspeaker", "📢"),
    ("magnifying glass", "🔍"),
    ("hourglass", "⏳"),
    ("alarm clock", "⏰"),
    ("clock", "🕐"),
    ("bug", "🐛"),
    ("hammer", "🔨"),
    ("wrench", "🔧"),
    ("hammer and wrench", "🛠️"),
    ("gear", "⚙️"),
    ("laptop", "💻"),
    ("computer", "💻"),
    ("phone", "📱"),
    ("mobile phone", "📱"),
    ("camera", "📷"),
    ("email", "📧"),
    ("inbox", "📥"),
    ("package", "📦"),
    ("money", "💰"),
    ("money bag", "💰"),
    ("dollar", "💵"),
    ("cash", "💵"),
    ("credit card", "💳"),
    ("music", "🎵"),
    ("musical note", "🎵"),
    ("headphones", "🎧"),
    ("microphone", "🎤"),
    ("airplane", "✈️"),
    ("plane", "✈️"),
    ("car", "🚗"),
    ("house", "🏠"),
    ("home", "🏠"),
    ("globe", "🌍"),
    ("earth", "🌍"),
    ("world", "🌍"),
    // Nature, food, animals
    ("sun", "☀️"),
    ("sunny", "☀️"),
    ("moon", "🌙"),
    ("rainbow", "🌈"),
    ("cloud", "☁️"),
    ("rain", "🌧️"),
    ("umbrella", "☂️"),
    ("snowflake", "❄️"),
    ("snowman", "⛄"),
    ("christmas tree", "🎄"),
    ("santa", "🎅"),
    ("flower", "🌸"),
    ("cherry blossom", "🌸"),
    ("rose", "🌹"),
    ("sunflower", "🌻"),
    ("seedling", "🌱"),
    ("plant", "🌱"),
    ("tree", "🌳"),
    ("four leaf clover", "🍀"),
    ("coffee", "☕"),
    ("tea", "🍵"),
    ("beer", "🍺"),
    ("beers", "🍻"),
    ("wine", "🍷"),
    ("pizza", "🍕"),
    ("taco", "🌮"),
    ("burger", "🍔"),
    ("popcorn", "🍿"),
    ("cookie", "🍪"),
    ("donut", "🍩"),
    ("apple", "🍎"),
    ("avocado", "🥑"),
    ("dog", "🐶"),
    ("puppy", "🐶"),
    ("cat", "🐱"),
    ("kitty", "🐱"),
    ("unicorn", "🦄"),
    ("goat", "🐐"),
    ("monkey", "🐒"),
    ("snake", "🐍"),
    ("turtle", "🐢"),
    ("snail", "🐌"),
    ("butterfly", "🦋"),
    ("bee", "🐝"),
    ("crab", "🦀"),
    ("penguin", "🐧"),
    ("owl", "🦉"),
];

static TABLE: LazyLock<HashMap<&'static str, &'static str>> =
    LazyLock::new(|| NAMES.iter().copied().collect());

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '\'' || c == '\u{2019}'
}

/// Spaces and hyphens join a name's words; anything else (a comma, a period) ends the name.
fn joins(gap: &str) -> bool {
    !gap.is_empty() && gap.chars().all(|c| c == ' ' || c == '\t' || c == '-')
}

/// The dictation with each spoken "<name> emoji" replaced by the emoji (see the module doc).
pub fn spoken_emoji(text: &str) -> String {
    // Fast path: almost no dictation says "emoji".
    if !text
        .as_bytes()
        .windows(TRIGGER.len())
        .any(|w| w.eq_ignore_ascii_case(TRIGGER.as_bytes()))
    {
        return text.to_owned();
    }
    // The words, as byte spans.
    let mut words: Vec<(usize, usize)> = Vec::new();
    let mut start: Option<usize> = None;
    for (i, c) in text.char_indices() {
        match (is_word_char(c), start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                words.push((s, i));
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        words.push((s, text.len()));
    }
    let mut out = String::with_capacity(text.len());
    let mut last = 0; // bytes of `text` already in `out`
    let mut first_free = 0; // the first word not yet used by a replacement
    let mut ended_on_emoji = false;
    for k in 0..words.len() {
        let (ts, te) = words[k];
        if !text[ts..te].eq_ignore_ascii_case(TRIGGER) || k == first_free {
            continue;
        }
        // The longest run of words right before "emoji", joined by spaces or hyphens, that is a known name.
        let mut lo = k;
        while lo > first_free && k - lo < MAX_NAME_WORDS && joins(&text[words[lo - 1].1..words[lo].0]) {
            lo -= 1;
        }
        let hit = (lo..k).find_map(|from| {
            let key = words[from..k]
                .iter()
                .map(|&(s, e)| text[s..e].to_lowercase())
                .collect::<Vec<_>>()
                .join(" ");
            TABLE.get(key.as_str()).map(|e| (from, *e))
        });
        if let Some((from, emoji)) = hit {
            out.push_str(&text[last..words[from].0]);
            out.push_str(emoji);
            last = te;
            first_free = k + 1;
            ended_on_emoji = text[te..].trim_end() == "." || text[te..].trim_end().is_empty();
        }
    }
    if ended_on_emoji && last > 0 {
        // Drop the period cleanup put after a final emoji (keep "!" and "?").
        out.push_str(text[last..].trim_end().trim_end_matches('.'));
        out.push_str(&text[last + text[last..].trim_end().len()..]);
        return out;
    }
    out.push_str(&text[last..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_then_emoji_becomes_the_emoji() {
        assert_eq!(spoken_emoji("Sounds good thumbs up emoji."), "Sounds good 👍");
        assert_eq!(spoken_emoji("Fire emoji."), "🔥");
        assert_eq!(spoken_emoji("fire emoji"), "🔥");
        assert_eq!(spoken_emoji("Love you red heart emoji!"), "Love you ❤️!");
        assert_eq!(
            spoken_emoji("That's so funny crying laughing emoji?"),
            "That's so funny 😂?"
        );
    }

    #[test]
    fn the_longest_known_name_wins() {
        assert_eq!(spoken_emoji("broken heart emoji"), "💔");
        assert_eq!(spoken_emoji("I miss you sparkling heart emoji"), "I miss you 💖");
        assert_eq!(spoken_emoji("Rolling on the floor laughing emoji"), "🤣");
        // Words before the name that aren't part of it stay.
        assert_eq!(spoken_emoji("send a heart emoji"), "send a ❤️");
        assert_eq!(spoken_emoji("my red heart emoji"), "my ❤️");
    }

    #[test]
    fn without_the_word_emoji_nothing_changes() {
        for t in [
            "I'm on fire today.",
            "Thumbs up from me.",
            "The rocket launched.",
            "",
            "emoji",
            "Emoji.",
            "A new emoji came out.",
            "What does the word emoji mean?",
            "emojis are fun",
        ] {
            assert_eq!(spoken_emoji(t), t, "{t:?}");
        }
    }

    #[test]
    fn punctuation_ends_a_name() {
        // "Great job." is a sentence; "job" can't start a name across the period.
        assert_eq!(spoken_emoji("Great job. Party emoji."), "Great job. 🎉");
        // A comma between the name and "emoji" isn't a spoken emoji.
        assert_eq!(spoken_emoji("Fire, emoji."), "Fire, emoji.");
    }

    #[test]
    fn hyphens_and_case_join_a_name() {
        assert_eq!(spoken_emoji("Thumbs-up emoji."), "👍");
        assert_eq!(spoken_emoji("THUMBS UP EMOJI"), "👍");
        assert_eq!(spoken_emoji("Nice 100 emoji."), "Nice 💯");
    }

    #[test]
    fn several_in_one_dictation_and_text_after_stays() {
        assert_eq!(
            spoken_emoji("Shipped it rocket emoji. Thanks everyone party popper emoji."),
            "Shipped it 🚀. Thanks everyone 🎉"
        );
        assert_eq!(spoken_emoji("Fire emoji fire emoji"), "🔥 🔥");
        assert_eq!(spoken_emoji("Coffee emoji at 10?"), "☕ at 10?");
        // Only a final period goes; one in the middle stays.
        assert_eq!(spoken_emoji("Done check emoji. Next one."), "Done ✅. Next one.");
    }

    #[test]
    fn trailing_whitespace_after_a_final_emoji_is_kept() {
        assert_eq!(spoken_emoji("ok fire emoji. "), "ok 🔥 ");
    }

    #[test]
    fn an_unknown_name_stays_as_words() {
        assert_eq!(spoken_emoji("Send me an emoji."), "Send me an emoji.");
        assert_eq!(spoken_emoji("the spaceship emoji"), "the spaceship emoji");
    }

    #[test]
    fn the_table_is_lowercase_single_spaced_and_unique() {
        let mut seen = std::collections::HashSet::new();
        for (name, emoji) in NAMES {
            assert!(seen.insert(*name), "duplicate name {name:?}");
            assert_eq!(*name, name.to_lowercase(), "{name:?}");
            assert_eq!(
                name.split(' ').count(),
                name.split_whitespace().count(),
                "{name:?}"
            );
            assert!(name.split(' ').count() <= MAX_NAME_WORDS, "{name:?}");
            assert!(name.split(' ').all(|w| w.chars().all(is_word_char)), "{name:?}");
            assert_ne!(*name, TRIGGER);
            assert!(
                !emoji.is_empty() && !emoji.chars().any(char::is_alphanumeric),
                "{name:?}"
            );
        }
    }

    #[test]
    fn a_long_dictation_with_no_emoji_is_returned_as_is_fast() {
        let t = "we should ship the release on friday and tell everyone ".repeat(200);
        let at = std::time::Instant::now();
        assert_eq!(spoken_emoji(&t), t);
        assert!(at.elapsed() < std::time::Duration::from_millis(50));
    }
}
