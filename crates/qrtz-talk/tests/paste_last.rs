//! QRT-439: the paste-last-dictation shortcut puts the last dictation back into the focused field.
mod common;
use common::*;
use qrtz_talk::service::with_trailing_space;
use qrtz_talk::*;
use serde_json::json;

fn flashes(r: &Rig) -> Vec<String> {
    r.helper
        .sent_of("pill.flash")
        .iter()
        .map(|m| m["message"].as_str().unwrap_or_default().to_owned())
        .collect()
}

#[tokio::test(start_paused = true)]
async fn pastes_the_last_dictation_again_without_touching_history() {
    let r = rig(RigOpts::default());
    let v = r.dictate(300).await;
    let text = v.last.expect("an entry").text;
    assert_eq!(r.helper.sent_of("insert.text").len(), 1);
    assert!(r.svc.paste_last().await);
    let inserts = r.helper.sent_of("insert.text");
    assert_eq!(inserts.len(), 2);
    let again = &inserts[1];
    assert_eq!(again["text"], with_trailing_space(&text));
    assert_eq!(again["restoreClipboard"], true);
    // Its own id space: never a dictation's id.
    assert!(again["id"].as_str().unwrap().starts_with("paste-"));
    assert_ne!(again["id"], inserts[0]["id"]);
    assert_eq!(r.svc.history().len(), 1, "no new history entry");
    assert!(
        r.clip.0.lock().unwrap().is_empty(),
        "nothing left on the clipboard"
    );
    assert!(flashes(&r).is_empty());
}

#[tokio::test(start_paused = true)]
async fn uses_the_fixed_text_and_respects_a_cleared_history() {
    let r = rig(RigOpts::default());
    r.dictate(300).await;
    r.svc.clear_history();
    assert_eq!(r.svc.last_dictation_text(), None);
    assert!(!r.svc.paste_last().await);
    assert_eq!(r.helper.sent_of("insert.text").len(), 1, "nothing typed");
    assert_eq!(flashes(&r), [MSG_NOTHING_TO_PASTE]);
}

#[tokio::test(start_paused = true)]
async fn with_history_off_it_still_pastes_this_runs_last_dictation() {
    let r = rig(RigOpts {
        config: json!({"talk": {"saveHistory": false}}),
        ..Default::default()
    });
    let v = r.dictate(300).await;
    assert!(r.svc.history().is_empty());
    let text = v.last.expect("kept in view").text;
    assert_eq!(r.svc.last_dictation_text(), Some(text));
    assert!(r.svc.paste_last().await);
}

#[tokio::test(start_paused = true)]
async fn nothing_to_paste_before_the_first_dictation() {
    let r = rig(RigOpts::default());
    assert!(!r.svc.paste_last().await);
    assert!(r.helper.sent_of("insert.text").is_empty());
    assert_eq!(flashes(&r), [MSG_NOTHING_TO_PASTE]);
}

#[tokio::test(start_paused = true)]
async fn waits_while_a_dictation_is_running() {
    let r = rig(RigOpts::default());
    r.dictate(300).await;
    let me = r.svc.clone();
    tokio::spawn(async move { me.start().await });
    until(|| r.view().phase == TalkPhase::Listening, 1000).await;
    assert!(!r.svc.paste_last().await);
    assert_eq!(r.helper.sent_of("insert.text").len(), 1, "the paste waits");
    assert_eq!(flashes(&r), [MSG_PASTE_BUSY]);
    r.svc.stop().await;
    until(|| !r.view().active(), 10_000).await;
}

#[tokio::test(start_paused = true)]
async fn a_paste_that_misses_leaves_the_words_on_the_clipboard() {
    let r = rig(RigOpts::default());
    let text = r.dictate(300).await.last.unwrap().text;
    r.helper.set_opts(|o| o.insert_fails = true);
    assert!(!r.svc.paste_last().await);
    assert_eq!(
        r.clip.0.lock().unwrap().last().cloned(),
        Some(with_trailing_space(&text))
    );
    assert_eq!(flashes(&r), [MSG_PASTE_COPIED]);
}

#[tokio::test(start_paused = true)]
async fn a_password_field_refuses_and_nothing_goes_on_the_clipboard() {
    let r = rig(RigOpts::default());
    r.dictate(300).await;
    let clip_before = r.clip.0.lock().unwrap().len();
    r.helper.set_opts(|o| o.insert_secure = true);
    assert!(!r.svc.paste_last().await);
    assert_eq!(r.clip.0.lock().unwrap().len(), clip_before);
    assert_eq!(flashes(&r), [MSG_SECURE_FIELD]);
    assert_eq!(r.svc.history().len(), 1, "the dictation itself stays in history");
}

#[tokio::test(start_paused = true)]
async fn no_helper_means_the_clipboard() {
    let r = rig(RigOpts::default());
    let text = r.dictate(300).await.last.unwrap().text;
    r.helper.die();
    sleep(20).await;
    assert!(!r.svc.paste_last().await);
    assert_eq!(
        r.clip.0.lock().unwrap().last().cloned(),
        Some(with_trailing_space(&text))
    );
}
