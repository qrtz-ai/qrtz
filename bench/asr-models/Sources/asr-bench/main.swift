// asr-bench --engine fluid|whisperkit --dir <model dir> [--version v2|v3|ultra|bark3] [--units default|ane|gpu|cpu]
//           --clips clips.json --out result.json [--passes N]
// clips.json: [{"id","set","path","ref"}]. Every clip is decoded whole (Flow's release decode of a short dictation;
// FluidAudio windows longer audio itself). Pass 1 gives the hypotheses; passes 2..N only add latency samples.
import AVFoundation
import CoreML
import FluidAudio
import Foundation
import WhisperKit

struct Clip: Codable { let id: String; let set: String; let path: String; let ref: String }
struct Row: Codable { let id: String; let set: String; let ref: String; let hyp: String; let audioSec: Double; let decodeMs: [Double] }
struct Out: Codable {
    let engine: String; let version: String; let units: String; let dir: String
    let coldLoadMs: Double; let warmLoadMs: Double?; let warmupMs: Double
    let footprintAfterLoadMB: Double; let footprintPeakMB: Double
    let os: String; let machine: String; let rows: [Row]; let errors: [String]
}

func arg(_ f: String) -> String? {
    let a = CommandLine.arguments
    guard let i = a.firstIndex(of: f), i + 1 < a.count else { return nil }
    return a[i + 1]
}
func now() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1e6 }
func footprint() -> (cur: Double, peak: Double) {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    guard kr == KERN_SUCCESS else { return (-1, -1) }
    return (Double(info.phys_footprint) / 1e6, Double(info.ledger_phys_footprint_peak) / 1e6)
}
func sysctl(_ n: String) -> String {
    var s = 0; guard sysctlbyname(n, nil, &s, nil, 0) == 0 else { return "?" }
    var b = [CChar](repeating: 0, count: s); sysctlbyname(n, &b, &s, nil, 0); return String(cString: b)
}

protocol Engine { func decode(_ s: [Float]) async throws -> String }

final class Fluid: Engine {
    let m: AsrManager
    init(_ m: AsrManager) { self.m = m }
    static func load(dir: URL, version: AsrModelVersion, units: MLComputeUnits?) async throws -> Fluid {
        let models = try AsrModels.loadLocal(from: dir, version: version, encoderComputeUnits: units)
        return Fluid(AsrManager(config: .default, models: models))
    }
    func decode(_ s: [Float]) async throws -> String {
        let minimum = ASRConstants.minimumRequiredSamples(forSampleRate: 16_000)
        let a = s.count >= minimum ? s : s + [Float](repeating: 0, count: minimum - s.count)
        var st = TdtDecoderState.make(decoderLayers: await m.decoderLayerCount)
        return try await m.transcribe(a, decoderState: &st).text
    }
}

final class WK: Engine {
    let p: WhisperKit
    init(_ p: WhisperKit) { self.p = p }
    static func load(dir: URL) async throws -> WK {
        let cfg = WhisperKitConfig(modelFolder: dir.path, tokenizerFolder: dir, verbose: false, logLevel: .error,
                                   prewarm: false, load: true, download: false)
        return WK(try await WhisperKit(cfg))
    }
    func decode(_ s: [Float]) async throws -> String {
        let o = DecodingOptions(task: .transcribe, language: "en", temperature: 0, usePrefillPrompt: true,
                                skipSpecialTokens: true, withoutTimestamps: true)
        let r = try await p.transcribe(audioArray: s, decodeOptions: o)
        return r.map(\.text).joined(separator: " ").trimmingCharacters(in: .whitespaces)
    }
}

let engineName = arg("--engine") ?? "fluid"
let dir = URL(fileURLWithPath: arg("--dir")!, isDirectory: true)
let versionName = arg("--version") ?? "v3"
let unitsName = arg("--units") ?? "default"
let passes = Int(arg("--passes") ?? "1") ?? 1
let clips = try JSONDecoder().decode([Clip].self, from: Data(contentsOf: URL(fileURLWithPath: arg("--clips")!)))
let outURL = URL(fileURLWithPath: arg("--out")!)

let units: MLComputeUnits? = ["ane": .cpuAndNeuralEngine, "gpu": .cpuAndGPU, "cpu": .cpuOnly, "all": .all][unitsName]
let versions: [String: AsrModelVersion] = ["v2": .v2, "v3": .v3, "ultra": .ultra, "bark3": .bark3, "phonon25": .phonon25]

func load() async throws -> Engine {
    if engineName == "whisperkit" { return try await WK.load(dir: dir) }
    guard let v = versions[versionName] else { throw NSError(domain: "bench", code: 1, userInfo: [NSLocalizedDescriptionKey: "version \(versionName)"]) }
    return try await Fluid.load(dir: dir, version: v, units: units)
}

var errors: [String] = []
let conv = AudioConverter()
let t0 = now()
var engine = try await load()
let cold = now() - t0
let tw = now()
_ = try? await engine.decode([Float](repeating: 0, count: 16_000))
let warmup = now() - tw
let fpLoad = footprint().cur
FileHandle.standardError.write("loaded in \(Int(cold)) ms, warm-up \(Int(warmup)) ms, footprint \(Int(fpLoad)) MB\n".data(using: .utf8)!)

var rows: [Row] = []
for (i, c) in clips.enumerated() {
    do {
        let s = try conv.resampleAudioFile(URL(fileURLWithPath: c.path))
        var hyp = ""; var ms: [Double] = []
        for p in 0..<(c.set.hasPrefix("flow") ? passes : 1) {
            let a = now(); let h = try await engine.decode(s); ms.append(now() - a)
            if p == 0 { hyp = h }
        }
        rows.append(Row(id: c.id, set: c.set, ref: c.ref, hyp: hyp, audioSec: Double(s.count) / 16_000, decodeMs: ms))
    } catch { errors.append("\(c.id): \(error)") }
    if i % 50 == 0 { FileHandle.standardError.write("\(i)/\(clips.count)\n".data(using: .utf8)!) }
}
let fpPeak = footprint().peak
// A second load in the same process: the compiled/specialized model is cached now (the app's later launches).
var warmLoad: Double? = nil
do { let a = now(); engine = try await load(); warmLoad = now() - a } catch { errors.append("reload: \(error)") }

var os = utsname(); uname(&os)
let out = Out(engine: engineName, version: versionName, units: unitsName, dir: dir.lastPathComponent, coldLoadMs: cold,
              warmLoadMs: warmLoad, warmupMs: warmup, footprintAfterLoadMB: fpLoad, footprintPeakMB: fpPeak,
              os: ProcessInfo.processInfo.operatingSystemVersionString,
              machine: sysctl("machdep.cpu.brand_string") + " / " + sysctl("hw.model"), rows: rows, errors: errors)
let enc = JSONEncoder(); enc.outputFormatting = [.prettyPrinted, .sortedKeys]
try enc.encode(out).write(to: outURL)
print(outURL.path)
