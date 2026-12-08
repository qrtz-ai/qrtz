//! QRT-388: Flow's opt-in recogniser, Parakeet Ultra. Flow dictates with Parakeet TDT v2 (`local_models.json`
//! `echo-asr`); Ultra is a second, optional model the user picks in Flow's settings ("speech model"). It is its own
//! pinned manifest (`echo_ultra_model.json`: `model.parakeet-ultra-en`, FluidInference/parakeet-ultra-coreml at a
//! fixed commit, every file's size and sha256), so it is never part of Flow's own download or onboarding; it is
//! fetched only after the user picks it, through the same package-manager path as the other speech models (ADR 0079:
//! resumable, each file checked by size and sha256 into the store, then linked read-only into the helper's view
//! `<data>/models/parakeet-ultra/` and marked). The helper loads it only from that marked view (FluidAudio 0.17.7
//! `AsrModels.loadLocal(version: .ultra)`) when `dictation.configure{asrModel}` says `ultra`, and stays on v2 when it
//! isn't there. Deleting it removes the view, drops the request and prunes what nothing else needs; Flow goes back
//! to v2 (`talk.speechModel = standard`).
use crate::local_models::{DownloadControl, LocalModels, Manifest, Progress};
use qrtz_speech::SpeechError;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

pub const MANIFEST: &str = include_str!("echo_ultra_model.json");
/// The `model.*` package Ultra is (no module's qrtz.json lists it, so it is never cleaned up as orphaned).
pub const PACKAGE: &str = "model.parakeet-ultra-en";
/// The helper's view dir under `<data>/models` (mac `LocalModels.echoAsrUltra`).
pub const DIR: &str = "parakeet-ultra";

pub fn manifest() -> Manifest {
    serde_json::from_str(MANIFEST).expect("echo_ultra_model.json")
}

/// What Flow's settings show about Ultra (`talk:ultra-model`). Codes, never content.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UltraModelState {
    /// `not_installed`, `downloading`, `installed`, `failed` (the last download failed; `error` says why).
    pub state: &'static str,
    /// The download's size (every pinned file).
    pub size_bytes: u64,
    /// The download in flight: bytes done of `total` (both 0 when none is).
    pub done: u64,
    pub total: u64,
    pub error: Option<String>,
}

fn code(e: &SpeechError) -> String {
    match e {
        SpeechError::Checksum(_) => "checksum",
        SpeechError::Network(_) => "network",
        SpeechError::InstallBusy => "busy",
        SpeechError::Paused => "paused",
        _ => "download.failed",
    }
    .to_owned()
}

type Hook = Arc<dyn Fn() + Send + Sync>;

/// The `talk:ultra-model` / `talk:ultra-model-set` channels: Ultra on disk plus the one download in flight.
pub struct UltraModelSlot {
    models: Arc<LocalModels>,
    busy: Arc<Mutex<Option<DownloadControl>>>,
    progress: Arc<Mutex<Progress>>,
    error: Arc<Mutex<Option<String>>>,
    /// Runs after a download completes (Flow re-sends `dictation.configure`, so a chosen Ultra loads now).
    on_installed: Arc<Mutex<Option<Hook>>>,
}

impl UltraModelSlot {
    /// `models_root` is `<data>/models` (the packages live in its parent); `base` replaces the Hugging Face host
    /// (tests serve the files from loopback).
    pub fn new(models_root: impl Into<PathBuf>, base: Option<String>) -> Self {
        Self::with_models(LocalModels::with_manifest(models_root, manifest(), base))
    }

    pub fn with_models(models: LocalModels) -> Self {
        UltraModelSlot {
            models: Arc::new(models),
            busy: Arc::default(),
            progress: Arc::new(Mutex::new(Progress { done: 0, total: 0 })),
            error: Arc::default(),
            on_installed: Arc::default(),
        }
    }

    pub fn on_installed(&self, f: Hook) {
        *self.on_installed.lock().unwrap_or_else(crate::poison::recover) = Some(f);
    }

    /// Downloaded, verified and marked (marker + sizes).
    pub fn installed(&self) -> bool {
        self.models.installed()
    }

    fn downloading(&self) -> bool {
        self.busy.lock().unwrap_or_else(crate::poison::recover).is_some()
    }

    pub fn state(&self) -> UltraModelState {
        let installed = self.installed();
        let downloading = self.downloading();
        let error = self.error.lock().unwrap_or_else(crate::poison::recover).clone();
        let p = *self.progress.lock().unwrap_or_else(crate::poison::recover);
        let state = match (installed, downloading, error.is_some()) {
            (true, _, _) => "installed",
            (false, true, _) => "downloading",
            (false, false, true) => "failed",
            (false, false, false) => "not_installed",
        };
        let (done, total) = if state == "downloading" {
            (p.done, p.total)
        } else {
            (0, 0)
        };
        UltraModelState {
            state,
            size_bytes: self.models.total_size(),
            done,
            total,
            error: if state == "failed" { error } else { None },
        }
    }

    /// The user picked Ultra: start its download in the background on the current runtime (nothing to do when it
    /// is already installed or downloading). Answers the state right after.
    pub async fn download(&self) -> UltraModelState {
        if self.installed() {
            return self.state();
        }
        let Ok(rt) = tokio::runtime::Handle::try_current() else {
            return self.state();
        };
        let ctl = DownloadControl::default();
        // QRT-390: check and claim `busy` under one lock, so two picks at once start one download (a second one
        // would replace the first's control and leave it un-pausable).
        {
            let mut busy = self.busy.lock().unwrap_or_else(crate::poison::recover);
            if busy.is_some() {
                drop(busy);
                return self.state();
            }
            // QRT-403: a download that finished between the `installed()` check above and this claim already
            // ran the install hook; don't start a second (up-to-date) one that would run it again.
            if self.installed() {
                drop(busy);
                return self.state();
            }
            *busy = Some(ctl.clone());
        }
        *self.error.lock().unwrap_or_else(crate::poison::recover) = None;
        *self.progress.lock().unwrap_or_else(crate::poison::recover) = Progress {
            done: 0,
            total: self.models.total_size(),
        };
        let (models, busy, error, progress, hook) = (
            self.models.clone(),
            self.busy.clone(),
            self.error.clone(),
            self.progress.clone(),
            self.on_installed.clone(),
        );
        let t = rt.spawn(async move {
            let p = progress.clone();
            let r = models
                .download(false, &ctl, &move |x| {
                    *p.lock().unwrap_or_else(crate::poison::recover) = x;
                })
                .await;
            if !ctl.is_paused() {
                if let Err(e) = &r {
                    tracing::warn!(error = %e, "flow: parakeet ultra download failed");
                }
                *error.lock().unwrap_or_else(crate::poison::recover) = r.as_ref().err().map(code);
            }
            *busy.lock().unwrap_or_else(crate::poison::recover) = None;
            if r.is_ok() {
                tracing::info!("flow: parakeet ultra installed");
                let h = hook.lock().unwrap_or_else(crate::poison::recover).clone();
                if let Some(h) = h {
                    h();
                }
            }
        });
        // An immediate refusal is in the answer; a real download keeps going in the background.
        let _ = tokio::time::timeout(std::time::Duration::from_millis(200), t).await;
        self.state()
    }

    /// The user deleted Ultra (or picked standard and asked to free the space): stop a download in flight, then
    /// remove the view, drop the request and prune what nothing else needs. A dictation that already loaded Ultra
    /// keeps it until the helper reloads (the next `dictation.configure` says standard).
    pub async fn delete(&self) -> Result<UltraModelState, SpeechError> {
        let ctl = self.busy.lock().unwrap_or_else(crate::poison::recover).clone();
        if let Some(ctl) = ctl {
            ctl.pause();
            // The task ends at the next chunk and releases the install lock; wait for it (bounded).
            let end = std::time::Instant::now() + std::time::Duration::from_secs(10);
            while self.downloading() && std::time::Instant::now() < end {
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
        }
        let models = self.models.clone();
        tokio::task::spawn_blocking(move || {
            models.delete()?;
            // The pause keeps resume leftovers, and tmp_keep_fn lists Ultra's shas, so prune would leave them
            // (up to ~600 MB). Unlink only this manifest's <sha>.part and <sha>.done, by exact name.
            models.unlink_tmp_parts()
        })
        .await
        .map_err(|e| SpeechError::Invalid(e.to_string()))??;
        *self.error.lock().unwrap_or_else(crate::poison::recover) = None;
        Ok(self.state())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pinned_ultra_manifest_is_what_fluidaudio_loads() {
        let m = manifest();
        assert_eq!(m.sets.len(), 1);
        let s = &m.sets[0];
        assert_eq!(s.id, "echo-asr-ultra");
        assert_eq!(s.package, PACKAGE);
        assert_eq!(s.dir, DIR);
        assert_eq!(s.repo, "FluidInference/parakeet-ultra-coreml");
        assert_eq!(s.revision.len(), 40, "a pinned commit, not a branch");
        assert!(m.base.starts_with("https://"));
        // FluidAudio 0.17.7 `AsrModels.loadLocal(version: .ultra)`: v3's contract with one encoder build.
        let has = |p: &str| s.files.iter().any(|f| f.path == p);
        for model in ["Preprocessor", "Encoder", "Decoder", "JointDecisionv3"] {
            assert!(has(&format!("{model}.mlmodelc/coremldata.bin")), "{model}");
            assert!(has(&format!("{model}.mlmodelc/weights/weight.bin")), "{model}");
            assert!(has(&format!("{model}.mlmodelc/model.mil")), "{model}");
        }
        assert!(has("parakeet_vocab.json"));
        for f in &s.files {
            assert_eq!(f.sha256.len(), 64, "{}", f.path);
            assert!(f.sha256.bytes().all(|b| b.is_ascii_hexdigit()), "{}", f.path);
            assert_eq!(f.remote, f.path, "{}", f.path);
        }
        // About 632 MB: what the settings row says before the download.
        let total = m.total_size();
        assert!((600_000_000..660_000_000).contains(&total), "{total}");
    }

    /// Never part of Flow's own download, onboarding or `speech:*`: its own manifest, not a `local_models.json` set.
    #[test]
    fn ultra_is_not_one_of_the_default_sets() {
        let pinned = Manifest::pinned();
        assert!(pinned.sets.iter().all(|s| s.package != PACKAGE && s.dir != DIR));
        assert!(!crate::local_models::sets_needed_by("echo").contains(&DIR.to_owned()));
    }

    #[test]
    fn a_fresh_data_dir_has_nothing_installed() {
        let tmp = tempfile::tempdir().unwrap();
        let slot = UltraModelSlot::new(tmp.path().join("models"), None);
        let st = slot.state();
        assert_eq!(st.state, "not_installed");
        assert_eq!(st.size_bytes, manifest().total_size());
        assert_eq!((st.done, st.total), (0, 0));
        assert_eq!(st.error, None);
    }
}
