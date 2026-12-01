import Foundation
import QrtzShared

/// QRT-388: the speech model the host last asked for (`dictation.configure{asrModel}`), shared between echo's
/// controller (which writes it) and its recogniser (which reads it at each `prepare` and swaps the resident model
/// when it changed). `generation` moves on every change, so a recogniser can tell "the user asked again" apart from
/// "the same pick" (an Ultra load that failed is retried only after a new pick).
public final class EchoAsrChoice: @unchecked Sendable {
    private let lock = NSLock()
    private var value: DictationAsrModel
    private var gen = 0
    public init(_ initial: DictationAsrModel = .standard) { value = initial }

    public var wanted: DictationAsrModel { lock.withLock { value } }
    public var generation: Int { lock.withLock { gen } }

    /// Records the pick; true when it changed.
    @discardableResult
    public func set(_ m: DictationAsrModel) -> Bool {
        lock.withLock {
            guard m != value else { return false }
            value = m
            gen += 1
            return true
        }
    }
}
