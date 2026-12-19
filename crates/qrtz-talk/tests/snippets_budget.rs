//! ADR 0262: the release-side chain is now cleanup *then* snippets (QRT-426), so the ADR 0182 budget has to cover both.
//! `cleanup_dictation` followed by `expand_snippets` with the most snippets the config allows ([`MAX_SNIPPETS`]), each
//! cue as long as allowed and built to match the dictation's words for as long as possible before it fails (the worst
//! case for the scan), must stay within the same 2 ms on a long dictation. A second run has cues that do fire all
//! through the text. Median of many runs; `--release` ceiling 2 ms, debug ceiling ×30 (as in cleanup_budget.rs).
//! QRT-449: the chain is cleanup, spoken emoji, then snippets; the dictation says a few emoji so that pass does work.
//! QRT-456: spoken lists run between cleanup and emoji; the dictation says "first" and "bullet" so that pass looks.
//! QRT-458: spoken punctuation runs between cleanup and lists.
use qrtz_talk::cleanup::cleanup_dictation;
use qrtz_talk::emoji::spoken_emoji;
use qrtz_talk::lists::spoken_lists;
use qrtz_talk::punctuation::spoken_punctuation;
use qrtz_talk::snippets::{expand_snippets, Snippet, MAX_SAY_CHARS, MAX_SNIPPETS, MAX_TEXT_CHARS};
use qrtz_talk::DictionaryEntry;
use std::time::Instant;

const BUDGET_MS: f64 = 2.0;
const DEBUG_FACTOR: f64 = 30.0;

/// The same long dictation as cleanup_budget.rs (about 400 words, every rule exercised).
fn long_dictation() -> String {
    let parts = [
        "Um, so I I think we should, uh, ship cue arts echo on Friday.",
        "The the build is green. and the docs are almost done",
        "I spent the night in the ER, so the review moved, um, to Monday.",
        "Use a 35 mm lens new line bring the charger new paragraph",
        "We launched our new line in May, and the numbers look good, hmm, better than last year.",
        "Email jlgrimes@users.noreply.github.com or go to https://qrtz.ai/docs for details. i.e. the setup guide",
        "Mr. and Mrs. Smith will join at 3 p.m. today with the team, etc. and post gres is migrated.",
        "Book the room for Monday. Scratch that, book it for Tuesday. My back itches. Scratch that itch.",
        "The demo is, um, basically done and, uh, we think the, um, docs are ready. If we can, um, we ship.",
        "It costs twenty five dollars, up fifteen percent, at three thirty p.m. Between ten and twenty dollars.",
        "Thanks for the update. Is the demo still on question mark",
        "Shipped it rocket emoji thanks everyone party popper emoji. Love the thumbs-up emoji idea.",
        "First we tried the old bullet point, then the second try worked, and at first it was slow.",
    ];
    let mut s = String::new();
    while s.split_whitespace().count() < 400 {
        for p in parts {
            s.push_str(p);
            s.push(' ');
        }
    }
    s
}

fn dictionary() -> Vec<DictionaryEntry> {
    let mut d = vec![
        DictionaryEntry {
            term: "qrtz".into(),
            aliases: vec!["cue arts".into(), "quartz".into()],
        },
        DictionaryEntry {
            term: "Postgres".into(),
            aliases: vec!["post gres".into()],
        },
    ];
    for i in 0..18 {
        d.push(DictionaryEntry {
            term: format!("Term{i}"),
            aliases: vec![format!("term number {i}")],
        });
    }
    d
}

/// Cues that follow common runs of the cleaned dictation word for word and fail only on their last word, padded to
/// [`MAX_SAY_CHARS`]: every word start that begins one of these runs walks the whole cue before giving up.
fn near_miss_snippets() -> Vec<Snippet> {
    let heads = [
        "the build is green and the docs",
        "the demo is basically done and we",
        "the numbers look good better than",
        "the room for Monday book it for",
        "the night in the ER so the review",
        "we think the docs are ready if we",
        "the update is the demo still on",
        "the team etc and Postgres is",
        "the setup guide Mr and Mrs Smith",
        "the charger new paragraph we",
    ];
    let saved = "x".repeat(MAX_TEXT_CHARS);
    (0..MAX_SNIPPETS)
        .map(|i| {
            let mut say = format!("{} zq{i}", heads[i % heads.len()]);
            while say.chars().count() + 3 <= MAX_SAY_CHARS {
                say.push_str(" zz");
            }
            assert!(say.chars().count() <= MAX_SAY_CHARS);
            Snippet {
                say,
                text: saved.clone(),
            }
        })
        .collect()
}

/// Mostly near misses, plus cues that fire on every repeat of the dictation.
fn firing_snippets() -> Vec<Snippet> {
    let mut s = near_miss_snippets();
    s.truncate(MAX_SNIPPETS - 3);
    for (say, text) in [
        ("ship qrtz echo", "SHIP-IT"),
        ("the setup guide", "https://qrtz.ai/docs/setup"),
        ("book it", "BOOKED"),
    ] {
        s.push(Snippet {
            say: say.into(),
            text: text.into(),
        });
    }
    s
}

fn assert_fits_budget(text: &str, snippets: &[Snippet], what: &str) {
    let dict = dictionary();
    let run = || {
        expand_snippets(
            &spoken_emoji(&spoken_lists(&spoken_punctuation(
                &cleanup_dictation(text, &dict, true).text,
            ))),
            snippets,
        )
    };
    for _ in 0..5 {
        run();
    }
    let mut ms: Vec<f64> = (0..41)
        .map(|_| {
            let t = Instant::now();
            std::hint::black_box(expand_snippets(
                &spoken_emoji(&spoken_lists(&spoken_punctuation(
                    &cleanup_dictation(std::hint::black_box(text), &dict, true).text,
                ))),
                std::hint::black_box(snippets),
            ));
            t.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    ms.sort_by(f64::total_cmp);
    let median = ms[ms.len() / 2];
    let ceiling = if cfg!(debug_assertions) {
        BUDGET_MS * DEBUG_FACTOR
    } else {
        BUDGET_MS
    };
    println!(
        "cleanup + punctuation + lists + emoji + {} snippets on {} words{what}: median {median:.3} ms, max {:.3} ms (ceiling {ceiling} ms)",
        snippets.len(),
        text.split_whitespace().count(),
        ms[ms.len() - 1]
    );
    assert!(
        median <= ceiling,
        "cleanup + snippets took {median:.3} ms (median) on a long dictation{what}; budget {ceiling} ms"
    );
}

/// One test, so the timed runs never share the CPU with each other.
#[test]
fn cleanup_then_snippets_fits_the_budget_on_a_long_dictation() {
    let text = long_dictation();
    let dict = dictionary();
    let cleaned = spoken_emoji(&spoken_lists(&spoken_punctuation(
        &cleanup_dictation(&text, &dict, true).text,
    )));
    assert!(
        cleaned.contains('🚀') && cleaned.contains('🎉') && cleaned.contains('👍'),
        "{cleaned}"
    );

    // Near misses never fire: the text is exactly the cleaned text.
    let near = near_miss_snippets();
    assert_eq!(near.len(), MAX_SNIPPETS);
    assert_eq!(expand_snippets(&cleaned, &near), cleaned);
    assert_fits_budget(&text, &near, " (near-miss cues)");

    // Firing cues do fire on every repeat.
    let firing = firing_snippets();
    let out = expand_snippets(&cleaned, &firing);
    assert!(out.matches("SHIP-IT").count() >= 2, "{out}");
    assert!(out.matches("https://qrtz.ai/docs/setup").count() >= 2, "{out}");
    assert_fits_budget(&text, &firing, " (firing cues)");

    repeated_caps_on_with_no_caps_off_fits_the_budget();
}

/// ADR 0264: "caps on" with no "caps off" used to rescan the rest of the text for every "caps on" (quadratic,
/// ~43 ms on 20k chars of "caps on "). The "caps off" positions are now found once, so spoken punctuation stays
/// linear and within the 2 ms budget on that input. Only spoken punctuation is timed: cleanup alone already takes
/// ~4 ms on 20k chars, which is far longer than any dictation.
fn repeated_caps_on_with_no_caps_off_fits_the_budget() {
    let ceiling = if cfg!(debug_assertions) {
        BUDGET_MS * DEBUG_FACTOR
    } else {
        BUDGET_MS
    };
    for unit in ["caps on ", "caps on hello ", "Caps on, "] {
        let text = unit.repeat(20_000 / unit.len());
        for _ in 0..5 {
            std::hint::black_box(spoken_punctuation(std::hint::black_box(&text)));
        }
        let mut ms: Vec<f64> = (0..41)
            .map(|_| {
                let t = Instant::now();
                std::hint::black_box(spoken_punctuation(std::hint::black_box(&text)));
                t.elapsed().as_secs_f64() * 1000.0
            })
            .collect();
        ms.sort_by(f64::total_cmp);
        let median = ms[ms.len() / 2];
        println!(
            "spoken punctuation on {} chars of {unit:?}: median {median:.3} ms, max {:.3} ms (ceiling {ceiling} ms)",
            text.len(),
            ms[ms.len() - 1]
        );
        assert!(
            median <= ceiling,
            "repeated {unit:?} took {median:.3} ms (median); budget {ceiling} ms"
        );
    }
}
