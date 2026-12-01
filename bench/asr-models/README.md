# Flow speech model bake-off (dev only)

Not part of qrtz: nothing here is built into the app or the helper, and the helper's FluidAudio pin
(`native/qrtz-helper/Package.swift`) is separate. It compares local speech models for Flow's recogniser on a macOS
GitHub runner (`.github/workflows/asr-bench.yml`, one job per model).

- Models: `models.json` (Hugging Face repo, pinned revision, files). `fetch.py` downloads one and records sha256s.
- Clips: Flow's dictation prompts (`native/qrtz-helper/scripts/echo-clips.tsv`, spoken with `say`; `flow` = the
  echo-bench voices, `flow-x` = the same prompts in other installed English voices) and the linux-crosscheck
  LibriSpeech set (150 test-clean + 150 test-other, seed 7).
- `asr-bench` decodes every clip whole (FluidAudio for the Parakeet family, WhisperKit for Whisper), 4 passes on the
  Flow clips for latency, and writes hypotheses, decode times, load times and the process footprint.
- `score.py <dir of result JSONs>`: WER (Whisper English normalizer, jiwer), paired bootstrap vs Parakeet v2,
  latency p50/p90, RTF, load and memory. `--diffs` lists the Flow clips whose text differs from the base.

Caveats: runners are virtual Macs with no Neural Engine, so Core ML runs these on CPU/GPU; latency is a ranking, not
the time on a real Mac. `say` voices are synthetic speech.
