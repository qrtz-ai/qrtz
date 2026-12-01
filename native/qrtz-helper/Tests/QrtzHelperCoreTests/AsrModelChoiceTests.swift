import Foundation
import XCTest
@testable import QrtzHelperCore

/// Counts every `prepare` (a swap re-prepares; joining a load in flight still counts here).
final class CountingASR: StreamingTranscriber, @unchecked Sendable {
    let name = "counting"
    let loadsInstantly = true
    let lock = NSLock()
    var prepares = 0
    func prepare() async throws { lock.withLock { prepares += 1 } }
    func append(_ s: [Float]) async {}
    func transcript() async -> String { "" }
    func finish() async -> String { "" }
    func reset() async {}
    func unload() async {}
}

/// QRT-388: Flow's speech model on the wire (`dictation.configure{asrModel}`) and in echo's controller.
final class AsrModelChoiceTests: XCTestCase {
    func testAsrModelOnTheWire() {
        let base = #"{"preRollMs":0,"pushKey":"fn","streamAudio":false,"type":"dictation.configure","warmMic":false"#
        guard case .success(.dictationConfigure(_, _, _, _, _, _, _, _, _, .some(.ultra))) = HostMessage.parse(line: base + #","asrModel":"ultra"}"#)
        else { return XCTFail("ultra parsed") }
        guard case .success(.dictationConfigure(_, _, _, _, _, _, _, _, _, .some(.standard))) = HostMessage.parse(line: base + #","asrModel":"standard"}"#)
        else { return XCTFail("standard parsed") }
        guard case .success(.dictationConfigure(_, _, _, _, _, _, _, _, _, nil)) = HostMessage.parse(line: base + "}")
        else { return XCTFail("an older host sends none") }
        for bad in [#""whisper""#, "1", "true"] {
            guard case .failure = HostMessage.parse(line: base + #","asrModel":"# + bad + "}") else { return XCTFail("refused: \(bad)") }
        }
        let m = HostMessage.dictationConfigure(warmMic: false, preRollMs: 0, streamAudio: false, pushKey: "fn", asrModel: .ultra)
        XCTAssertEqual(m.json.serialized(),
                       #"{"asrModel":"ultra","preRollMs":0,"pushKey":"fn","streamAudio":false,"type":"dictation.configure","warmMic":false}"#)
    }

    func testTheChoiceMovesOnlyOnAChange() {
        let c = EchoAsrChoice()
        XCTAssertEqual(c.wanted, .standard)
        XCTAssertTrue(c.set(.ultra))
        XCTAssertFalse(c.set(.ultra))
        XCTAssertEqual(c.generation, 1)
        XCTAssertTrue(c.set(.standard))
        XCTAssertEqual(c.generation, 2)
    }

    func testConfigureRecordsThePickAndReloadsBetweenDictations() async throws {
        let asr = CountingASR(), choice = EchoAsrChoice()
        let out = Box<[HelperMessage]>([])
        var deps = HelperDeps(permissions: FakePerms(), meetings: nil, audio: [], transcribers: [], helperVersion: "t", os: "linux",
                              features: [], dictationMic: FakeMic(), dictationTranscribers: [asr], insertion: FakeInsertion())
        deps.asrChoice = choice
        let c = HelperController(deps: deps, send: { m in out.mutate { $0.append(m) } }, now: { 0 })
        XCTAssertTrue(deps.echoDeps.asrChoice === choice, "the monolith hands the pick to echo")
        await c.start()
        await (await c.startupPreload)?.value
        let atStart = asr.lock.withLock { asr.prepares }
        let changed = { out.value.filter { $0 == .log(level: .info, msg: "echo asr: speech model changed; reloading") }.count }

        await c.handle(.dictationConfigure(warmMic: false, preRollMs: 0, streamAudio: false, pushKey: "fn", asrModel: .ultra))
        XCTAssertEqual(choice.wanted, .ultra)
        XCTAssertEqual(changed(), 1)
        for _ in 0..<100 where asr.lock.withLock({ asr.prepares }) == atStart { try await Task.sleep(nanoseconds: 10_000_000) }
        XCTAssertGreaterThan(asr.lock.withLock { asr.prepares }, atStart, "the swap starts now, not at the next press")

        // The same pick again (every config change re-sends configure) reloads nothing.
        await c.handle(.dictationConfigure(warmMic: false, preRollMs: 0, streamAudio: false, pushKey: "fn", asrModel: .ultra))
        XCTAssertEqual(changed(), 1)
        // An older host (no asrModel) means standard.
        await c.handle(.dictationConfigure(warmMic: false, preRollMs: 0, streamAudio: false, pushKey: "fn"))
        XCTAssertEqual(choice.wanted, .standard)
        XCTAssertEqual(changed(), 2)
    }
}
