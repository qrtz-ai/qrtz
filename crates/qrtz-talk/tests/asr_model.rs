//! QRT-388: Flow's speech model rides on `dictation.configure{asrModel}`: `standard` (the default model) unless the user
//! opted into the larger `ultra` model (`talk.speechModel = ultra`), re-sent on every config change.
mod common;
use common::*;
use serde_json::json;

#[tokio::test(start_paused = true)]
async fn configure_names_the_speech_model() {
    let r = rig(RigOpts::default());
    r.svc.configure();
    let conf = r.helper.sent_of("dictation.configure");
    assert_eq!(conf.last().unwrap()["asrModel"], "standard", "v2 by default");

    r.set_config(json!({"talk": {"speechModel": "ultra"}}));
    r.svc.configure();
    let conf = r.helper.sent_of("dictation.configure");
    assert_eq!(conf.last().unwrap()["asrModel"], "ultra");

    r.set_config(json!({"talk": {"speechModel": "standard"}}));
    r.svc.configure();
    let conf = r.helper.sent_of("dictation.configure");
    assert_eq!(
        conf.last().unwrap()["asrModel"],
        "standard",
        "switching back works"
    );
}
