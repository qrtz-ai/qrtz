//! QRT-449: a spoken "<name> emoji" is typed as the emoji, after cleanup and only with cleanup on; a snippet's saved
//! text is never touched. The rig's recogniser always says "I think ..."; a dictionary entry spells "I think" as
//! "fire emoji", so the cleaned text carries a spoken emoji.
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
async fn a_spoken_emoji_is_typed_and_kept_as_the_emoji() {
    let (e, ins) = dictate_with(json!({}), "fire emoji").await;
    assert_eq!(e.cleanup, CleanupMethod::Rules);
    assert!(e.text.contains('🔥'), "history: {:?}", e.text);
    assert!(!e.text.to_lowercase().contains("emoji"), "history: {:?}", e.text);
    assert_eq!(ins[0]["text"].as_str().unwrap(), format!("{} ", e.text));
}

#[tokio::test(start_paused = true)]
async fn with_cleanup_off_the_words_stay() {
    let (e, _) = dictate_with(json!({"talk": {"autoCleanup": false}}), "fire emoji").await;
    assert_eq!(e.cleanup, CleanupMethod::Off);
    assert!(e.text.contains("fire emoji"), "history: {:?}", e.text);
    assert!(!e.text.contains('🔥'));
}

#[tokio::test(start_paused = true)]
async fn a_snippets_saved_text_is_typed_as_written() {
    // The snippet's cue is the dictionary's spelling; its saved text says "rocket emoji" and must stay words.
    let cfg = json!({"talk": {"snippets": [{"say": "launch word", "text": "rocket emoji"}]}});
    let (e, _) = dictate_with(cfg, "launch word").await;
    assert!(e.text.contains("rocket emoji"), "history: {:?}", e.text);
    assert!(!e.text.contains('🚀'));
}
