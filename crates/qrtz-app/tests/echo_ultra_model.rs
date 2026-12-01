//! QRT-388: Flow's opt-in Parakeet Ultra (`talk:ultra-model`, `talk:ultra-model-set`). Nothing is fetched until the
//! user picks it; the download goes through the package manager (size + sha256 into the store), shows progress,
//! links the helper's marked view `<models>/parakeet-ultra/`, runs the install hook (Flow re-sends
//! `dictation.configure`) once; a damaged file fails with `checksum` and links nothing; delete removes the view,
//! prunes the package, and unlinks Ultra's `store/.tmp/<sha>.part` and `.done`. GC never removes Ultra, and deleting
//! Ultra leaves the default sets alone. Served by the qrtz-speech test kit on loopback, with a small manifest of the real shape.
use qrtz_app::echo_ultra_model::{UltraModelSlot, DIR, PACKAGE};
use qrtz_app::local_models::{LocalModels, Manifest, MARKER};
use qrtz_speech::testkit::{sha, Server};
use serde_json::json;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

fn bytes(n: usize, seed: u8) -> Vec<u8> {
    (0..n).map(|i| ((i % 251) as u8) ^ seed).collect()
}

/// Ultra's shape: an encoder bundle and the vocabulary, under `parakeet-ultra` as `model.parakeet-ultra-en`.
/// `damage`: the server answers a different body for the encoder than the manifest pins.
fn serve(srv: &Server, damage: bool) -> Manifest {
    let rev = "e".repeat(40);
    let enc = bytes(600_000, 3);
    let vocab = br#"{"0":"a"}"#.to_vec();
    let served = if damage { bytes(enc.len(), 9) } else { enc.clone() };
    srv.put(
        &format!("org/ultra/resolve/{rev}/Encoder.mlmodelc/weights/weight.bin"),
        served,
    );
    srv.put(
        &format!("org/ultra/resolve/{rev}/parakeet_vocab.json"),
        vocab.clone(),
    );
    serde_json::from_value(json!({
        "version": "1.0.0", "base": "https://huggingface.co",
        "sets": [{"id": "echo-asr-ultra", "package": PACKAGE, "task": "asr", "dir": DIR, "repo": "org/ultra",
                  "revision": rev, "files": [
            {"remote": "Encoder.mlmodelc/weights/weight.bin", "path": "Encoder.mlmodelc/weights/weight.bin",
             "size": enc.len(), "sha256": sha(&enc)},
            {"remote": "parakeet_vocab.json", "path": "parakeet_vocab.json", "size": vocab.len(), "sha256": sha(&vocab)}]}]
    }))
    .unwrap()
}

async fn until(what: &str, f: impl Fn() -> bool) {
    for _ in 0..1200 {
        if f() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("timed out waiting for {what}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn ultra_downloads_only_when_picked_then_deletes() {
    let tmp = tempfile::tempdir().unwrap();
    let srv = Server::start().await;
    let m = serve(&srv, false);
    let total = m.total_size();
    let shas = file_shas(&m);
    let root = tmp.path().join("models");
    let slot = UltraModelSlot::with_models(LocalModels::with_manifest(&root, m, Some(srv.base.clone())));

    let st = slot.state();
    assert_eq!(st.state, "not_installed");
    assert_eq!(st.size_bytes, total);
    assert!(
        srv.faults.lock().unwrap().hits.is_empty(),
        "nothing fetched before the user picks Ultra"
    );

    let hooked = Arc::new(AtomicUsize::new(0));
    let h = hooked.clone();
    slot.on_installed(Arc::new(move || {
        h.fetch_add(1, Ordering::SeqCst);
    }));
    let st = slot.download().await;
    assert!(matches!(st.state, "downloading" | "installed"), "{st:?}");
    until("installed", || slot.state().state == "installed").await;
    until("the install hook", || hooked.load(Ordering::SeqCst) == 1).await;
    // A second pick does nothing more.
    assert_eq!(slot.download().await.state, "installed");
    assert_eq!(hooked.load(Ordering::SeqCst), 1);

    // The helper's view: marked, with the files linked in.
    let view = root.join(DIR);
    assert_eq!(std::fs::read_to_string(view.join(MARKER)).unwrap(), "1.0.0");
    assert_eq!(
        std::fs::read(view.join("parakeet_vocab.json")).unwrap(),
        br#"{"0":"a"}"#
    );
    let data = tmp.path();
    let lock = std::fs::read_to_string(data.join("qrtz.lock")).unwrap();
    assert!(lock.contains(&format!("\"{PACKAGE}@1.0.0\"")), "{lock}");

    let st = slot.delete().await.unwrap();
    assert_eq!(st.state, "not_installed");
    assert!(!view.exists(), "the view goes");
    assert!(
        !data.join("packages").join(PACKAGE).exists(),
        "pruned: nothing else needs it"
    );
    assert_no_ultra_tmp(data, &shas);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_damaged_ultra_file_fails_and_links_nothing() {
    let tmp = tempfile::tempdir().unwrap();
    let srv = Server::start().await;
    let m = serve(&srv, true);
    let root = tmp.path().join("models");
    let slot = UltraModelSlot::with_models(LocalModels::with_manifest(&root, m, Some(srv.base.clone())));
    let hooked = Arc::new(AtomicUsize::new(0));
    let h = hooked.clone();
    slot.on_installed(Arc::new(move || {
        h.fetch_add(1, Ordering::SeqCst);
    }));
    slot.download().await;
    until("failed", || slot.state().state == "failed").await;
    let st = slot.state();
    assert_eq!(st.error.as_deref(), Some("checksum"), "{st:?}");
    assert!(
        !root.join(DIR).join(MARKER).exists(),
        "no marker: the helper never loads it"
    );
    assert_eq!(hooked.load(Ordering::SeqCst), 0);
    // Delete clears the failure.
    assert_eq!(slot.delete().await.unwrap().state, "not_installed");
}

fn file_shas(m: &Manifest) -> Vec<String> {
    m.sets
        .iter()
        .flat_map(|s| s.files.iter().map(|f| f.sha256.clone()))
        .collect()
}

fn assert_no_ultra_tmp(data: &Path, shas: &[String]) {
    let tmp = data.join("store/.tmp");
    for sha in shas {
        assert!(!tmp.join(format!("{sha}.part")).exists(), "leftover {sha}.part");
        assert!(!tmp.join(format!("{sha}.done")).exists(), "leftover {sha}.done");
    }
}

/// A larger encoder so a throttled download can be cancelled while a `.part` is still on disk.
fn serve_slow(srv: &Server) -> Manifest {
    let rev = "e".repeat(40);
    let enc: Vec<u8> = (0..3_000_000usize).map(|i| ((i % 251) as u8) ^ 3).collect();
    let path = format!("org/ultra/resolve/{rev}/Encoder.mlmodelc/weights/weight.bin");
    srv.put(&path, enc.clone());
    srv.faults
        .lock()
        .unwrap()
        .throttle
        .insert(path, Duration::from_millis(40));
    let vocab = br#"{"0":"a"}"#.to_vec();
    srv.put(
        &format!("org/ultra/resolve/{rev}/parakeet_vocab.json"),
        vocab.clone(),
    );
    serde_json::from_value(json!({
        "version": "1.0.0", "base": "https://huggingface.co",
        "sets": [{"id": "echo-asr-ultra", "package": PACKAGE, "task": "asr", "dir": DIR, "repo": "org/ultra",
                  "revision": rev, "files": [
            {"remote": "Encoder.mlmodelc/weights/weight.bin", "path": "Encoder.mlmodelc/weights/weight.bin",
             "size": enc.len(), "sha256": sha(&enc)},
            {"remote": "parakeet_vocab.json", "path": "parakeet_vocab.json",
             "size": vocab.len(), "sha256": sha(&vocab)}]}]
    }))
    .unwrap()
}

/// Cancelling (delete) an in-flight Ultra download must unlink `store/.tmp/<sha>.part` and `.done`.
/// `tmp_keep_fn` lists Ultra's shas, so prune alone would leave up to ~600 MB.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cancelled_ultra_download_unlinks_its_tmp_parts() {
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path();
    let srv = Server::start().await;
    let m = serve_slow(&srv);
    let shas = file_shas(&m);
    let slot = UltraModelSlot::with_models(LocalModels::with_manifest(
        data.join("models"),
        m,
        Some(srv.base.clone()),
    ));
    slot.download().await;
    until("downloading", || slot.state().state == "downloading").await;
    let tmpd = data.join("store/.tmp");
    until("a resume leftover in store/.tmp", || {
        shas.iter().any(|sha| tmpd.join(format!("{sha}.part")).is_file())
    })
    .await;
    assert_eq!(slot.state().state, "downloading");
    let st = slot.delete().await.unwrap();
    assert_eq!(st.state, "not_installed", "{st:?}");
    assert_no_ultra_tmp(data, &shas);
    assert!(!data.join("models").join(DIR).exists());
}
