#if os(macOS)
import AVFoundation
import FluidAudio
import Foundation
import QrtzEcho
import QrtzMacShared
import QrtzShared

// ADR 0146 M2.5: split out of qrtz-helper/mac/Transcribers.swift (owner: echo: the dictation recogniser).

/// Echo's recogniser (Jared, 2026-10-18): Parakeet TDT v2 English (FluidAudio `AsrManager`, Core ML on the Neural
/// Engine), a batch decoder driven in segments by `SegmentedTranscriber` (pauses / 15 s cap; no partials). Loads only
/// from the verified local set (`LocalModels.echoAsr`), never downloads; resident for the helper's life (ADR 0087).
/// Decodes are serialised by the segmenter (one at a time), and the decoder state is fresh per segment.
///
/// QRT-388: Flow's opt-in Parakeet Ultra. When the host's pick (`choice`, from `dictation.configure{asrModel}`) is
/// `ultra` and its verified set (`LocalModels.echoAsrUltra`) is on disk, `prepare` swaps the resident model for Ultra
/// (FluidAudio 0.17.7 `AsrModels.loadLocal(version: .ultra)`: v3's contract, one encoder build, macOS 14+); picked
/// back to `standard`, or Ultra deleted, it swaps back to v2. An Ultra that is missing or fails to load leaves v2 in
/// place (logged), and a failed Ultra is tried again only after a new pick.
public final class ParakeetBatch: BatchRecognizer, @unchecked Sendable {
    /// The `asr=` id: the model resident (or loading) now.
    public var name: String { Self.name(lock.withLock { loadingFor }) }
    static func name(_ m: DictationAsrModel) -> String { m == .ultra ? "parakeet-ultra" : "parakeet-tdt-v2" }
    private let choice: EchoAsrChoice?
    public init(choice: EchoAsrChoice? = nil) { self.choice = choice }
    private let load = SharedLoad<AsrManager>()
    private let lock = NSLock()
    /// Which model `load` holds or is loading.
    private var loadingFor: DictationAsrModel = .standard
    /// The pick generation whose Ultra failed to load (not tried again until the pick changes).
    private var ultraFailedAt: Int?
    public private(set) var lastLoad: (ms: Int, expectCached: Bool, why: String)?

    /// The model to run now: Ultra only when picked, its marked set is there, and it hasn't failed for this pick.
    func target() -> DictationAsrModel {
        guard let c = choice, c.wanted == .ultra else { return .standard }
        if lock.withLock({ ultraFailedAt == c.generation }) { return .standard }
        guard (try? LocalModels.dir(LocalModels.echoAsrUltra)) != nil else {
            logErr("parakeet: ultra picked but not downloaded; staying on v2")
            return .standard
        }
        return .ultra
    }

    public func prepare() async throws {
        let want = target()
        // A different model is resident (or loading): drop it, then load the one wanted. A decode in flight keeps
        // the manager it holds; the engine never prepares while its own dictation decodes.
        let stale: AsrManager?? = lock.withLock {
            guard loadingFor != want else { return nil }
            loadingFor = want
            return .some(load.clear())
        }
        if case .some(let old) = stale {
            logErr("parakeet: switching to \(Self.name(want))")
            await old?.cleanup()
        }
        let gen = choice?.generation
        do {
            _ = try await load.get { [weak self] in try await Self.make(want, self) }
        } catch where want == .ultra {
            // Ultra on disk but not loadable: stay on v2 for this pick.
            logErr("parakeet: ultra failed to load (\(error)); staying on v2")
            lock.withLock {
                ultraFailedAt = gen
                if loadingFor == .ultra { loadingFor = .standard; load.clear() }
            }
            _ = try await load.get { [weak self] in try await Self.make(.standard, self) }
        }
    }

    private static func make(_ model: DictationAsrModel, _ owner: ParakeetBatch?) async throws -> AsrManager {
        let set = model == .ultra ? LocalModels.echoAsrUltra : LocalModels.echoAsr
        let dir = try LocalModels.dir(set)
        let stamp = CompiledModelStamp(set: set, dir: dir)
        let expect = stamp.expectCached()
        let t0 = Date()
        let models = try AsrModels.loadLocal(from: dir, version: model == .ultra ? .ultra : .v2)
        let m = AsrManager(config: .default, models: models)
        let ms = Int(Date().timeIntervalSince(t0) * 1000)
        stamp.record(loadMs: ms)
        owner?.lastLoad = (ms, expect.cached, expect.why)
        logErr("parakeet: \(name(model)) loaded in \(ms) ms (\(expect.cached ? "specialization cached" : "specializing: " + expect.why))")
        // QRT-270: one decode of silence before `prepare` returns (so before echo reports ready): Core ML's first
        // predict on the Neural Engine is slow, and it was landing on the user's first dictation. A failure here
        // is only logged; the model is loaded and a real decode still works.
        let tw = Date()
        var warm = TdtDecoderState.make(decoderLayers: await m.decoderLayerCount)
        do {
            _ = try await m.transcribe([Float](repeating: 0, count: ASRConstants.minimumRequiredSamples(forSampleRate: 16_000)),
                                       decoderState: &warm)
            logErr("parakeet: warm-up decode \(Int(Date().timeIntervalSince(tw) * 1000)) ms")
        } catch {
            logErr("parakeet: warm-up decode failed: \(error)")
        }
        return m
    }

    public func decode(_ samples: [Float]) async throws -> BatchResult {
        guard let m = load.loaded else { throw LocalModels.Missing(set: LocalModels.echoAsr) }
        // The model needs 0.3 s at least: a shorter stretch gets silence after it (end context anyway).
        let minimum = ASRConstants.minimumRequiredSamples(forSampleRate: 16_000)
        let audio = samples.count >= minimum ? samples : samples + [Float](repeating: 0, count: minimum - samples.count)
        var state = TdtDecoderState.make(decoderLayers: await m.decoderLayerCount)
        let r = try await m.transcribe(audio, decoderState: &state)
        // Word starts from the token timings (for the stitch). The words themselves are the final text's when they
        // line up one to one (its spacing and punctuation as the manager formatted it), else the tokens' own.
        let timed = buildWordTimings(from: r.tokenTimings ?? [])
        // ADR 0131: the mean TDT token confidence, for the release tail's floor (tail_conf= on the timing line).
        // ADR 0132 (N170): nil for FluidAudio's placeholders (blank text: 0.1; no token timings: 0.5).
        let conf = BatchResult.reportedConfidence(Float(r.confidence), text: r.text, timedTokens: r.tokenTimings?.count ?? 0)
        guard !timed.isEmpty else { return BatchResult(text: r.text, confidence: conf) }
        let textWords = r.text.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        let words = textWords.count == timed.count
            ? zip(textWords, timed).map { BatchResult.Word($0.0, start: $0.1.startTime) }
            : timed.map { BatchResult.Word($0.word, start: $0.startTime) }
        return BatchResult(text: r.text, words: words, confidence: conf)
    }

    public func unload() async {
        let m = lock.withLock { load.clear() }
        await m?.cleanup()
    }
}
#endif
