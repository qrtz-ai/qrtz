//! Pure shell policy, mirroring apps/desktop/src/main/index.ts so both shells behave the same.
use serde_json::Value;
use std::time::Duration;

pub const RECORD_TOGGLE_KEY: &str = "CommandOrControl+Shift+R";
/// QRT-439: flow's paste-last-dictation default (`talk.pasteLastHotkey` in packages/core/src/config.ts), the same
/// keys Wispr Flow uses for its paste last transcript.
pub const PASTE_LAST_KEY: &str = "Control+Command+V";

/// HUD is up while a session is live or finishing, if Settings → floating hud is on.
pub fn hud_wanted(config: &Value, session: &Value) -> bool {
    config["note"]["floatingHud"].as_bool().unwrap_or(true)
        && matches!(
            session["phase"].as_str().unwrap_or("idle"),
            "starting" | "recording" | "reconnecting" | "stopping" | "processing"
        )
}
/// Linger so "summarizing…" → done is visible, then close.
pub const HUD_LINGER: Duration = Duration::from_millis(1500);

// The talk pill's flash/notify rule is `qrtz_app::pill::pill_action` (shared with the E2E); the helper draws it.

/// Global shortcuts the config asks for: (accelerator, action). Empty strings mean unbound.
pub fn hotkeys(config: &Value) -> Vec<(String, &'static str)> {
    // ADR 0146: a module switched off in settings → modules unbinds its hotkeys (record / pause are nano's, the
    // talk toggle is echo's).
    let on = |m: &str| {
        config["modules"]["enabled"].as_bool().unwrap_or(true)
            && config["modules"][m]["enabled"].as_bool().unwrap_or(true)
    };
    let mut out = vec![];
    // QRT-375: nano's keys also need nano on by the host's rules (installed, not a hidden experiment).
    if on("nano") && qrtz_app::modules::is_on(config, "nano") {
        out.push((RECORD_TOGGLE_KEY.to_string(), "record"));
        let pause = config["privacy"]["pauseHotkey"].as_str().unwrap_or("");
        if !pause.is_empty() {
            out.push((pause.to_string(), "pause"));
        }
    }
    if on("echo") && config["talk"]["enabled"].as_bool().unwrap_or(false) {
        let talk = config["talk"]["toggleHotkey"].as_str().unwrap_or("");
        if !talk.is_empty() {
            out.push((talk.to_string(), "talk"));
        }
        // QRT-439: paste last dictation (⌃⌘V unless changed; '' turns it off).
        let paste = config["talk"]["pasteLastHotkey"]
            .as_str()
            .unwrap_or(PASTE_LAST_KEY);
        if !paste.is_empty() {
            out.push((paste.to_string(), "pasteLast"));
        }
    }
    out.dedup_by(|a, b| a.0.eq_ignore_ascii_case(&b.0));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hud_follows_phase_and_setting() {
        let on = json!({"note": {"floatingHud": true}});
        let off = json!({"note": {"floatingHud": false}});
        for p in ["starting", "recording", "reconnecting", "stopping", "processing"] {
            assert!(hud_wanted(&on, &json!({ "phase": p })), "{p}");
            assert!(!hud_wanted(&off, &json!({ "phase": p })), "{p}");
        }
        for p in ["idle", "detected", "done", "error"] {
            assert!(!hud_wanted(&on, &json!({ "phase": p })), "{p}");
        }
    }

    #[test]
    fn hotkeys_from_config() {
        let c = json!({"privacy": {"pauseHotkey": "Alt+P"}, "talk": {"enabled": true, "toggleHotkey": "Alt+Space"},
                       "app": {"experimentalApps": true}});
        assert_eq!(
            hotkeys(&c),
            vec![
                ("CommandOrControl+Shift+R".to_string(), "record"),
                ("Alt+P".to_string(), "pause"),
                ("Alt+Space".to_string(), "talk"),
                (PASTE_LAST_KEY.to_string(), "pasteLast")
            ]
        );
        let c = json!({"privacy": {"pauseHotkey": ""}, "talk": {"enabled": false, "toggleHotkey": "Alt+Space"},
                       "app": {"experimentalApps": true}});
        assert_eq!(hotkeys(&c).len(), 1);
    }

    #[test]
    fn hidden_nano_binds_no_keys() {
        // QRT-375: nano held off as an experiment (experimental apps off, or a packaged build) binds nothing.
        let c = json!({"privacy": {"pauseHotkey": "Alt+P"}, "talk": {"enabled": true, "toggleHotkey": "Alt+Space"}});
        assert_eq!(
            hotkeys(&c).iter().map(|h| h.1).collect::<Vec<_>>(),
            ["talk", "pasteLast"]
        );
    }

    /// QRT-439: paste last dictation is ⌃⌘V unless changed, '' turns it off, and it goes with flow.
    #[test]
    fn paste_last_dictation_follows_its_setting() {
        let keys = |c: Value| {
            hotkeys(&c)
                .into_iter()
                .filter(|h| h.1 == "pasteLast")
                .map(|h| h.0)
                .collect::<Vec<_>>()
        };
        assert_eq!(keys(json!({"talk": {"enabled": true}})), ["Control+Command+V"]);
        assert_eq!(
            keys(json!({"talk": {"enabled": true, "pasteLastHotkey": "Alt+Command+V"}})),
            ["Alt+Command+V"]
        );
        assert!(keys(json!({"talk": {"enabled": true, "pasteLastHotkey": ""}})).is_empty());
        assert!(keys(json!({"talk": {"enabled": false}})).is_empty());
        assert!(keys(json!({"talk": {"enabled": true}, "modules": {"echo": {"enabled": false}}})).is_empty());
    }

    #[test]
    fn a_switched_off_module_unbinds_its_hotkeys() {
        let c = json!({"privacy": {"pauseHotkey": "Alt+P"}, "talk": {"enabled": true, "toggleHotkey": "Alt+Space"},
                       "modules": {"echo": {"enabled": false}}, "app": {"experimentalApps": true}});
        assert_eq!(
            hotkeys(&c).iter().map(|h| h.1).collect::<Vec<_>>(),
            ["record", "pause"]
        );
        let c = json!({"privacy": {"pauseHotkey": "Alt+P"}, "talk": {"enabled": true, "toggleHotkey": "Alt+Space"},
                       "modules": {"nano": {"enabled": false}}});
        assert_eq!(
            hotkeys(&c).iter().map(|h| h.1).collect::<Vec<_>>(),
            ["talk", "pasteLast"]
        );
        let c =
            json!({"talk": {"enabled": true, "toggleHotkey": "Alt+Space"}, "modules": {"enabled": false}});
        assert!(hotkeys(&c).is_empty());
    }
}
