//! QRT-456: a spoken list is typed and kept as list lines, after cleanup and only with cleanup on; a snippet's saved
//! text is never touched. The rig's recogniser always says "I think ..."; a dictionary entry spells "I think" as the
//! spoken list, so the cleaned text carries the cues.
mod common;
use common::*;
use qrtz_talk::contract::CleanupMethod;
use serde_json::{json, Value};

fn store_spelling(term: &str) -> Vec<u8> {
    json!({"history": [], "dictionary": [{"term": term, "aliases": ["I think"]}]})
        .to_string()
        .into_bytes()
}

async fn dictate_with(config: Value, term: &str) -> (qrtz_talk::TalkEntry, Vec<Value>) {
    let r = rig(RigOpts {
        config,
        seed_store: Some(store_spelling(term)),
        ..Default::default()
    });
    let e = r.dictate(400).await.last.expect("an entry");
    let ins = r.helper.sent_of("insert.text");
    (e, ins)
}

#[tokio::test(start_paused = true)]
async fn a_spoken_bullet_list_is_typed_and_kept_as_list_lines() {
    let (e, ins) = dictate_with(
        json!({}),
        "bullet point milk bullet point eggs bullet point bread",
    )
    .await;
    assert_eq!(e.cleanup, CleanupMethod::Rules);
    // The rig's sentence is "So I think … we should ship", so the list sits between "So" and "we should ship".
    assert!(
        e.text.contains("So\n- Milk\n- Eggs\n- Bread we should ship"),
        "history: {:?}",
        e.text
    );
    assert_eq!(ins[0]["text"].as_str().unwrap(), format!("{} ", e.text));
}

#[tokio::test(start_paused = true)]
async fn a_numbered_list_needs_to_open_the_dictation_a_line_or_a_sentence() {
    // Mid-sentence after "So", "first … second … third …" stays words (a numbered list only opens a unit).
    let (e, _) = dictate_with(json!({}), "first buy milk second call mom third pay rent").await;
    assert!(
        e.text.contains("first buy milk second call mom third pay rent"),
        "history: {:?}",
        e.text
    );
    assert!(!e.text.contains("1. "), "history: {:?}", e.text);
    // After a sentence end it is a list.
    let (e, ins) = dictate_with(json!({}), "done. first buy milk second call mom third pay rent").await;
    assert!(
        e.text
            .contains("done.\n1. Buy milk\n2. Call mom\n3. Pay rent we should ship"),
        "history: {:?}",
        e.text
    );
    assert_eq!(ins[0]["text"].as_str().unwrap(), format!("{} ", e.text));
}

#[tokio::test(start_paused = true)]
async fn with_cleanup_off_the_words_stay() {
    let (e, _) = dictate_with(
        json!({"talk": {"autoCleanup": false}}),
        "bullet point milk bullet point eggs",
    )
    .await;
    assert_eq!(e.cleanup, CleanupMethod::Off);
    assert!(e.text.contains("bullet point milk"), "history: {:?}", e.text);
    assert!(!e.text.contains("- "), "history: {:?}", e.text);
}

#[tokio::test(start_paused = true)]
async fn a_snippets_saved_text_is_typed_as_written() {
    // The snippet's cue is the dictionary's spelling; its saved text says list cues and must stay words.
    let (e, _) = dictate_with(
        json!({"talk": {"snippets": [{"say": "launch word", "text": "bullet point milk bullet point eggs"}]}}),
        "launch word",
    )
    .await;
    assert!(
        e.text.contains("bullet point milk bullet point eggs"),
        "history: {:?}",
        e.text
    );
    assert!(!e.text.contains("- "), "history: {:?}", e.text);
}
