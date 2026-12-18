//! QRT-458: spoken punctuation is typed and kept, after cleanup and only with cleanup on and say punctuation
//! on. A snippet's saved text is never touched. The rig's recogniser always says "I think …"; a dictionary
//! entry spells "I think" as the spoken punctuation, so the cleaned text carries the words.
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
async fn spoken_punctuation_is_typed_and_kept() {
    let (e, ins) = dictate_with(json!({}), "hi Sarah comma can we meet tomorrow question mark").await;
    assert_eq!(e.cleanup, CleanupMethod::Rules);
    assert!(
        e.text.contains("Sarah, can we meet tomorrow?"),
        "history: {:?}",
        e.text
    );
    assert!(
        !e.text.to_lowercase().contains("comma") && !e.text.to_lowercase().contains("question mark"),
        "history: {:?}",
        e.text
    );
    assert_eq!(ins[0]["text"].as_str().unwrap(), format!("{} ", e.text));
}

#[tokio::test(start_paused = true)]
async fn say_punctuation_off_leaves_the_words() {
    let (e, _) = dictate_with(
        json!({"talk": {"sayPunctuation": false}}),
        "hi Sarah comma can we meet tomorrow question mark",
    )
    .await;
    assert_eq!(e.cleanup, CleanupMethod::Rules);
    assert!(e.text.contains("comma"), "history: {:?}", e.text);
    assert!(e.text.contains("question mark"), "history: {:?}", e.text);
}

#[tokio::test(start_paused = true)]
async fn with_cleanup_off_the_words_stay() {
    let (e, _) = dictate_with(
        json!({"talk": {"autoCleanup": false}}),
        "hi Sarah comma can we meet tomorrow question mark",
    )
    .await;
    assert_eq!(e.cleanup, CleanupMethod::Off);
    assert!(e.text.contains("comma"), "history: {:?}", e.text);
    assert!(e.text.contains("question mark"), "history: {:?}", e.text);
}

#[tokio::test(start_paused = true)]
async fn a_snippets_saved_text_is_typed_as_written() {
    let cfg = json!({"talk": {"snippets": [{"say": "launch word", "text": "hello comma there"}]}});
    let (e, _) = dictate_with(cfg, "launch word").await;
    assert!(e.text.contains("hello comma there"), "history: {:?}", e.text);
    assert!(!e.text.contains("hello,"), "history: {:?}", e.text);
}
