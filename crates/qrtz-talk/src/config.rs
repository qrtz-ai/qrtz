//! The `talk` part of the app config (zod defaults in packages/core/src/config.ts),
//! read from the full config JSON on every use, like `deps.config()` in TS.
use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct TalkConfig {
    pub enabled: bool,
    pub push_key: String,
    /// `talk.blockGlobeKey`: with `fn` as the push key, the helper swallows the Fn/globe events (`consumeFn`).
    pub block_globe_key: bool,
    pub warm_mic: bool,
    pub pre_roll_ms: i64,
    /// `talk.autoCleanup`: the on-device rules. There is no LLM cleanup (ADR 0071); an old config's `aiCleanup`,
    /// `cleanupModel` and `cleanupTimeoutMs` are ignored here (qrtz-app's loader drops them).
    pub auto_cleanup: bool,
    /// `talk.sayPunctuation` (QRT-458): spoken "comma", "period", "open quote" and the rest become marks. On by
    /// default. Only applies when [`Self::auto_cleanup`] is on; off leaves those words as words.
    pub say_punctuation: bool,
    pub auto_insert: bool,
    pub restore_clipboard: bool,
    pub save_history: bool,
    /// `talk.showPill`: the helper's native pill (ADR 0092, `dictation.configure{pill}`).
    pub show_pill: bool,
    /// `talk.echoGate` (ADR 0097, N153): while dictating with the speakers playing, gate the mic against the
    /// system audio (a short-lived system tap under the screen & system audio grant). `dictation.configure{echoGate}`.
    pub echo_gate: bool,
    /// `talk.pillMotion` (ADR 0221, temporary for tuning): the pill's springs, fades and corners from echo's dev
    /// opts, forwarded as is in `dictation.configure{pillMotion}` (the helper clamps each value). None: not an
    /// object, so not sent, and the helper uses its snappy defaults.
    pub pill_motion: Option<Value>,
    /// `talk.speechModel` (QRT-388): `standard` (the default) or `ultra` (the opt-in
    /// Ultra, once downloaded). `dictation.configure{asrModel}`; anything else is `standard`.
    pub speech_model: &'static str,
    /// `talk.snippets` (QRT-426): cues the user says and the saved text flow types in their place, read leniently
    /// ([`crate::snippets::from_config`]). Expanded after cleanup, so the saved text goes in exactly as written.
    pub snippets: Vec<crate::snippets::Snippet>,
}

impl TalkConfig {
    pub fn from_app_config(cfg: &Value) -> Self {
        let t = &cfg["talk"];
        let b = |k: &str, d: bool| t[k].as_bool().unwrap_or(d);
        // ADR 0146: the global module switches control echo too (`modules.enabled`, `modules.echo.enabled`).
        let m = &cfg["modules"];
        let module_on =
            m["enabled"].as_bool().unwrap_or(true) && m["echo"]["enabled"].as_bool().unwrap_or(true);
        Self {
            enabled: module_on && b("enabled", true),
            push_key: t["pushKey"].as_str().unwrap_or("fn").to_owned(),
            block_globe_key: b("blockGlobeKey", true),
            warm_mic: b("warmMic", false),
            pre_roll_ms: t["preRollMs"].as_i64().unwrap_or(300).clamp(0, 2000),
            auto_cleanup: b("autoCleanup", true),
            say_punctuation: b("sayPunctuation", true),
            auto_insert: b("autoInsert", true),
            restore_clipboard: b("restoreClipboard", true),
            save_history: b("saveHistory", true),
            show_pill: b("showPill", true),
            echo_gate: b("echoGate", true),
            pill_motion: t["pillMotion"].is_object().then(|| t["pillMotion"].clone()),
            speech_model: match t["speechModel"].as_str() {
                Some("ultra") => "ultra",
                _ => "standard",
            },
            snippets: crate::snippets::from_config(&t["snippets"]),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_global_module_switches_turn_echo_off() {
        assert!(TalkConfig::from_app_config(&json!({})).enabled);
        assert!(!TalkConfig::from_app_config(&json!({"modules": {"echo": {"enabled": false}}})).enabled);
        assert!(!TalkConfig::from_app_config(&json!({"modules": {"enabled": false}})).enabled);
        assert!(!TalkConfig::from_app_config(&json!({"talk": {"enabled": false}})).enabled);
        assert!(TalkConfig::from_app_config(&json!({"modules": {"nano": {"enabled": false}}})).enabled);
    }

    /// QRT-388: Flow stays on the standard model unless the user picked ultra; an unknown value is the default.
    #[test]
    fn the_speech_model_is_standard_unless_ultra_was_picked() {
        let m = |v: serde_json::Value| {
            TalkConfig::from_app_config(&json!({"talk": {"speechModel": v}})).speech_model
        };
        assert_eq!(TalkConfig::from_app_config(&json!({})).speech_model, "standard");
        assert_eq!(m(json!("ultra")), "ultra");
        assert_eq!(m(json!("standard")), "standard");
        assert_eq!(m(json!("bogus")), "standard");
        assert_eq!(m(json!(true)), "standard");
    }

    /// QRT-458: say punctuation is on unless the config turns it off. Missing means on.
    #[test]
    fn say_punctuation_defaults_on_and_can_be_turned_off() {
        assert!(TalkConfig::from_app_config(&json!({})).say_punctuation);
        assert!(TalkConfig::from_app_config(&json!({"talk": {"sayPunctuation": true}})).say_punctuation);
        assert!(!TalkConfig::from_app_config(&json!({"talk": {"sayPunctuation": false}})).say_punctuation);
    }

    /// QRT-426: snippets come from `talk.snippets`; none by default.
    #[test]
    fn snippets_are_read_from_the_config() {
        assert!(TalkConfig::from_app_config(&json!({})).snippets.is_empty());
        let c = TalkConfig::from_app_config(
            &json!({"talk": {"snippets": [{"say": "my link", "text": "https://x.y"}]}}),
        );
        assert_eq!(c.snippets.len(), 1);
        assert_eq!(c.snippets[0].text, "https://x.y");
    }

    #[test]
    fn pill_motion_is_forwarded_only_when_an_object() {
        assert_eq!(TalkConfig::from_app_config(&json!({})).pill_motion, None);
        assert_eq!(
            TalkConfig::from_app_config(&json!({"talk": {"pillMotion": 3}})).pill_motion,
            None
        );
        let m = json!({"expandBounce": 0.2});
        assert_eq!(
            TalkConfig::from_app_config(&json!({"talk": {"pillMotion": m}})).pill_motion,
            Some(m)
        );
    }
}
