// qrtz snap's drag to snap (QRT-381): Windows 11's Snap with the mouse. Drag a window by its title bar until the
// pointer hits the left or right edge of a display and it fills that half; into a corner and it fills that quarter;
// to the top edge and it fills the display (Windows' maximize). While the pointer is in a zone a translucent preview
// shows where the window will go; letting go snaps it, leaving the zone first does nothing. Dragging a window snap put
// somewhere gives it back the size it had before (Windows' restore on drag out), with the pointer at the same place
// along its title bar.
//
// Foundation-only, so the zones and the whole state machine are unit tested on Linux; the macOS side
// (mac/SnapDragMac.swift) feeds it pointer positions and window frames and carries out its effects. Points and zone
// frames are in Cocoa space (bottom-left origin, like NSEvent.mouseLocation and NSScreen); window frames read from
// and written to Accessibility are in AX space (top-left), as everywhere else in snap.
import Foundation

public struct SnapPoint: Equatable, Sendable, CustomStringConvertible {
    public var x: Double, y: Double
    public init(x: Double, y: Double) { self.x = x; self.y = y }
    public var description: String { "(\(x), \(y))" }
}

/// Where a dragged window can land, Windows' seven: two halves, four quarters and the whole display.
public enum SnapDragZone: String, CaseIterable, Sendable {
    case left, right, top, upperLeft, upperRight, lowerLeft, lowerRight

    /// The keyboard action that puts a window in the same place (its label is what snap reports).
    public var action: SnapAction {
        switch self {
        case .left: return .leftHalf
        case .right: return .rightHalf
        case .top: return .fullscreen
        case .upperLeft: return .upperLeft
        case .upperRight: return .upperRight
        case .lowerLeft: return .lowerLeft
        case .lowerRight: return .lowerRight
        }
    }
}

/// How close the pointer has to come, and which zones are live.
public struct SnapDragSettings: Equatable, Sendable {
    /// Points from a display's edge that count as touching it. Windows wants the pointer at the very edge; a few
    /// points of slack let it work on an edge shared with another display too (Windows 10 and later snap there).
    public var edge: Double = 4
    /// How far along an edge from a corner the corner's quarter takes over from the half (or from maximize at the top).
    public var corner: Double = 48
    /// The left and right halves and the four corners. Off while macOS's own "drag windows to screen edges to tile"
    /// is on, so the two never fight over one drop.
    public var sides = true
    /// The top edge (maximize). Off while macOS's own "drag windows to the menu bar to fill screen" is on.
    public var top = true
    /// Pointer travel (points) after which a press that hasn't moved its window is not a window drag (selecting
    /// text, dragging a file): snap stops reading the window's frame for the rest of that press.
    public var giveUp: Double = 12
    public init() {}
}

public enum SnapDragZones {
    /// The display under the pointer. Cocoa pointer positions run x in [minX, maxX) and y in (minY, maxY], so on a
    /// shared edge the point belongs to exactly one display; anything outside every display (a gap) is the nearest
    /// one it touches, else nil.
    public static func screen(at p: SnapPoint, screens: [SnapScreen]) -> SnapScreen? {
        if let s = screens.first(where: { p.x >= $0.frame.minX && p.x < $0.frame.maxX && p.y > $0.frame.minY && p.y <= $0.frame.maxY }) {
            return s
        }
        return screens.first(where: { p.x >= $0.frame.minX && p.x <= $0.frame.maxX && p.y >= $0.frame.minY && p.y <= $0.frame.maxY })
    }

    /// The zone the pointer is in, with its display, or nil. Edges are the display's full frame (the pointer can sit
    /// on the menu bar or the Dock, as on Windows' taskbar); the window lands in the visible frame.
    public static func zone(at p: SnapPoint, screens: [SnapScreen], settings s: SnapDragSettings = SnapDragSettings()) -> (zone: SnapDragZone, screen: SnapScreen)? {
        guard let d = screen(at: p, screens: screens) else { return nil }
        let f = d.frame
        // The last column a pointer can reach is maxX - 1; the bottom row is minY + 1 (see screen(at:)).
        let atLeft = p.x <= f.minX + s.edge
        let atRight = p.x >= f.maxX - 1 - s.edge
        let atTop = p.y >= f.maxY - s.edge
        let atBottom = p.y <= f.minY + 1 + s.edge
        let nearTop = p.y >= f.maxY - s.corner
        let nearBottom = p.y <= f.minY + s.corner
        let nearLeft = p.x <= f.minX + s.corner
        let nearRight = p.x >= f.maxX - s.corner
        if s.sides {
            if atLeft || atRight {
                if nearTop { return (atLeft ? .upperLeft : .upperRight, d) }
                if nearBottom { return (atLeft ? .lowerLeft : .lowerRight, d) }
                return (atLeft ? .left : .right, d)
            }
            if atTop, nearLeft || nearRight { return (nearLeft ? .upperLeft : .upperRight, d) }
            if atBottom, nearLeft || nearRight { return (nearLeft ? .lowerLeft : .lowerRight, d) }
        }
        if s.top, atTop { return (.top, d) }
        return nil
    }

    /// The frame (Cocoa) a zone fills in a display's visible frame: halves and quarters split on whole points, the
    /// right and upper parts taking the odd point so the pieces tile the visible frame exactly.
    public static func frame(_ zone: SnapDragZone, visible v: SnapRect) -> SnapRect {
        let leftW = (v.width / 2).rounded(.down), lowerH = (v.height / 2).rounded(.down)
        let left = SnapRect(x: v.x, y: v.y, width: leftW, height: v.height)
        let right = SnapRect(x: v.x + leftW, y: v.y, width: v.width - leftW, height: v.height)
        func lower(_ r: SnapRect) -> SnapRect { SnapRect(x: r.x, y: v.y, width: r.width, height: lowerH) }
        func upper(_ r: SnapRect) -> SnapRect { SnapRect(x: r.x, y: v.y + lowerH, width: r.width, height: v.height - lowerH) }
        switch zone {
        case .left: return left
        case .right: return right
        case .top: return v
        case .upperLeft: return upper(left)
        case .upperRight: return upper(right)
        case .lowerLeft: return lower(left)
        case .lowerRight: return lower(right)
        }
    }
}

/// What the macOS side does for the tracker.
public enum SnapDragEffect: Equatable {
    /// Show the preview over `frame` (Cocoa), or move it there.
    case preview(SnapDragZone, frame: SnapRect)
    case hidePreview
    /// The window just started moving and snap had put it where it was: give it this frame (AX), its old size
    /// under the pointer.
    case restore(SnapRect)
    /// The button went up in a zone: put the window at `frame` (AX) on the display whose visible frame (Cocoa) is
    /// `visible`. `from` (AX) is where it was before this drag, for undo.
    case snap(SnapDragZone, frame: SnapRect, visible: SnapRect, from: SnapRect)
}

/// One drag at a time, from the button going down to it coming up. `Window` is the AX element on a Mac and a plain
/// value in tests.
public final class SnapDragTracker<Window: Hashable> {
    enum Phase {
        case idle
        /// The button is down; nothing is known about what's under it yet.
        case pressed(at: SnapPoint)
        /// A window was under the press: watch whether it moves with the pointer.
        case watching(Window, start: SnapRect, press: SnapPoint)
        /// It moves: a window drag. `start` is its frame before the drag (for undo), `size` the size to give back
        /// when it's dragged out of a zone later, `zone` the one the preview shows.
        case moving(Window, start: SnapRect, size: Size, zone: SnapDragZone?, visible: SnapRect?)
        /// Not a window drag (no window, a resize, a text selection): nothing until the button comes up.
        case ignoring
    }

    struct Size: Equatable {
        var width: Double, height: Double
    }

    struct Snapped {
        var frame: SnapRect
        var size: Size
    }

    public var settings = SnapDragSettings()
    private(set) var phase: Phase = .idle
    /// Windows snap put somewhere by dragging, with the size each had before: dragging one away restores it.
    private var snapped: [Window: Snapped] = [:]
    private var snappedOrder: [Window] = []
    public static var remembered: Int { 64 }

    public init() {}

    /// The press point while the tracker waits for the window under it (the first drag event looks it up once).
    public var pressPoint: SnapPoint? {
        if case .pressed(let p) = phase { return p }
        return nil
    }

    /// The window whose frame the next drag event should carry (nil: don't read any).
    public var watched: Window? {
        if case .watching(let w, _, _) = phase { return w }
        return nil
    }

    /// The window of the drag in flight, watched or moving.
    public var watchedOrMoving: Window? {
        switch phase {
        case .watching(let w, _, _), .moving(let w, _, _, _, _): return w
        default: return nil
        }
    }

    public var isMoving: Bool {
        if case .moving = phase { return true }
        return false
    }

    public func mouseDown(at p: SnapPoint) -> [SnapDragEffect] {
        let hide = previewShown
        phase = .pressed(at: p)
        return hide ? [.hidePreview] : []
    }

    /// The window under the press point, and its frame (AX); nil for none (the desktop, a menu, a sheet, a window
    /// that can't be resized, an app snap leaves alone).
    public func found(_ w: Window?, frame: SnapRect?) {
        guard case .pressed(let p) = phase else { return }
        if let w, let frame { phase = .watching(w, start: frame, press: p) } else { phase = .ignoring }
    }

    /// A drag event: the pointer is at `p` (Cocoa); `frame` is the watched window's frame now (AX), if one is watched.
    public func dragged(to p: SnapPoint, frame: SnapRect?, screens: [SnapScreen]) -> [SnapDragEffect] {
        switch phase {
        case .idle, .ignoring, .pressed:
            return []
        case .watching(let w, let start, let press):
            guard let now = frame else { phase = .ignoring; return [] }
            let resized = abs(now.width - start.width) > 1 || abs(now.height - start.height) > 1
            if resized { phase = .ignoring; return [] }
            let moved = abs(now.x - start.x) >= 1 || abs(now.y - start.y) >= 1
            guard moved else {
                if hypot(p.x - press.x, p.y - press.y) > settings.giveUp { phase = .ignoring }
                return []
            }
            var effects: [SnapDragEffect] = []
            var size = Size(width: start.width, height: start.height)
            if let s = snapped[w] {
                forget(w)
                if Self.close(s.frame, start) {
                    // Windows keeps the pointer at the same fraction of the title bar and the top where it is.
                    let ax = p.x
                    let fraction = now.width > 0 ? min(max((ax - now.x) / now.width, 0), 1) : 0.5
                    let restored = SnapRect(x: (ax - fraction * s.size.width).rounded(), y: now.y,
                                            width: s.size.width, height: s.size.height)
                    effects.append(.restore(restored))
                    size = s.size
                }
            }
            phase = .moving(w, start: start, size: size, zone: nil, visible: nil)
            return effects + track(p, screens: screens)
        case .moving:
            return track(p, screens: screens)
        }
    }

    /// The button came up at `p`. A window drag that ends in a zone snaps.
    public func mouseUp(at p: SnapPoint, screens: [SnapScreen], primaryHeight: Double) -> [SnapDragEffect] {
        defer { phase = .idle }
        guard case .moving(let w, let start, let size, _, _) = phase else { return [] }
        // The zone where the button went up, not the last one shown (a fast flick can skip the last drag event).
        let last = track(p, screens: screens)
        guard case .moving(_, _, _, let zone?, let visible?) = phase else { return last }
        let target = SnapDragZones.frame(zone, visible: visible).flipped(primaryHeight: primaryHeight)
        remember(w, Snapped(frame: target, size: size))
        return [.hidePreview, .snap(zone, frame: target, visible: visible, from: start)]
    }

    /// The window ended up at `frame` (AX) after a snap (an app with a minimum size or a grid may not take the exact
    /// frame): that's the frame a later drag out compares against.
    public func settled(_ w: Window, frame: SnapRect) {
        guard var s = snapped[w] else { return }
        s.frame = frame
        snapped[w] = s
    }

    /// Drag to snap went off, or the helper is stopping: drop the drag in flight (and its preview).
    public func cancel() -> [SnapDragEffect] {
        let hide = previewShown
        phase = .idle
        return hide ? [.hidePreview] : []
    }

    public func forgetAll() {
        snapped.removeAll()
        snappedOrder.removeAll()
    }

    var rememberedCount: Int { snapped.count }

    private var previewShown: Bool {
        if case .moving(_, _, _, .some, _) = phase { return true }
        return false
    }

    private func track(_ p: SnapPoint, screens: [SnapScreen]) -> [SnapDragEffect] {
        guard case .moving(let w, let start, let size, let shown, let shownVisible) = phase else { return [] }
        let hit = SnapDragZones.zone(at: p, screens: screens, settings: settings)
        let visible = hit?.screen.visibleFrame
        phase = .moving(w, start: start, size: size, zone: hit?.zone, visible: visible)
        if hit?.zone == shown && visible == shownVisible { return [] }
        guard let hit, let visible else { return [.hidePreview] }
        return [.preview(hit.zone, frame: SnapDragZones.frame(hit.zone, visible: visible))]
    }

    private func remember(_ w: Window, _ s: Snapped) {
        forget(w)
        snapped[w] = s
        snappedOrder.append(w)
        if snappedOrder.count > Self.remembered {
            snapped[snappedOrder.removeFirst()] = nil
        }
    }

    private func forget(_ w: Window) {
        guard snapped.removeValue(forKey: w) != nil else { return }
        snappedOrder.removeAll { $0 == w }
    }

    /// Frames read back from AX can be a point off (rounding, a grid).
    static func close(_ a: SnapRect, _ b: SnapRect) -> Bool {
        abs(a.x - b.x) <= 2 && abs(a.y - b.y) <= 2 && abs(a.width - b.width) <= 2 && abs(a.height - b.height) <= 2
    }
}
