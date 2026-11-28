import XCTest
@testable import QrtzSnap

/// QRT-381: drag to snap's zones (Windows 11's halves, quarters and maximize) and its state machine, all in Cocoa
/// space for points and zones and AX space for window frames.
final class SnapDragZoneTests: XCTestCase {
    func r(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> SnapRect { SnapRect(x: x, y: y, width: w, height: h) }
    func p(_ x: Double, _ y: Double) -> SnapPoint { SnapPoint(x: x, y: y) }

    /// A 1440×900 MacBook: 25pt menu bar on top, a 70pt Dock at the bottom.
    lazy var laptop = SnapScreen(frame: r(0, 0, 1440, 900), visibleFrame: r(0, 70, 1440, 805))
    /// An external 1920×1080 to the right, its top aligned, no menu bar of its own and its Dock on the left.
    lazy var external = SnapScreen(frame: r(1440, -180, 1920, 1080), visibleFrame: r(1500, -180, 1860, 1080))

    func zone(_ pt: SnapPoint, _ screens: [SnapScreen]? = nil, _ s: SnapDragSettings = SnapDragSettings()) -> SnapDragZone? {
        SnapDragZones.zone(at: pt, screens: screens ?? [laptop], settings: s)?.zone
    }

    func testTheSidesHalfSnapOnlyAtTheVeryEdge() {
        XCTAssertEqual(zone(p(0, 450)), .left)
        XCTAssertEqual(zone(p(4, 450)), .left)
        XCTAssertNil(zone(p(5, 450)), "a few points in is still just a move, like Windows")
        XCTAssertNil(zone(p(720, 450)))
        XCTAssertEqual(zone(p(1439, 450)), .right, "the last column the pointer reaches")
        XCTAssertEqual(zone(p(1435, 450)), .right)
        XCTAssertNil(zone(p(1434, 450)))
    }

    func testTheTopEdgeMaximizes() {
        XCTAssertEqual(zone(p(720, 900)), .top, "on the menu bar, the very top row")
        XCTAssertEqual(zone(p(720, 896)), .top)
        XCTAssertNil(zone(p(720, 895)))
    }

    func testTheBottomEdgeAloneDoesNothing() {
        XCTAssertNil(zone(p(720, 1)))
        XCTAssertNil(zone(p(720, 3)))
    }

    func testCornersTakeOverAlongBothEdges() {
        // Down the side, within 48pt of a corner.
        XCTAssertEqual(zone(p(0, 899)), .upperLeft)
        XCTAssertEqual(zone(p(0, 852)), .upperLeft)
        XCTAssertEqual(zone(p(0, 851)), .left)
        XCTAssertEqual(zone(p(0, 48)), .lowerLeft)
        XCTAssertEqual(zone(p(0, 49)), .left)
        XCTAssertEqual(zone(p(1439, 880)), .upperRight)
        XCTAssertEqual(zone(p(1439, 10)), .lowerRight)
        // Along the top and bottom, within 48pt of a side.
        XCTAssertEqual(zone(p(30, 900)), .upperLeft)
        XCTAssertEqual(zone(p(48, 900)), .upperLeft)
        XCTAssertEqual(zone(p(49, 900)), .top)
        XCTAssertEqual(zone(p(1400, 900)), .upperRight)
        XCTAssertEqual(zone(p(20, 2)), .lowerLeft)
        XCTAssertEqual(zone(p(1420, 1)), .lowerRight)
    }

    func testZoneFramesFillTheVisibleFrameBetweenMenuBarAndDock() {
        let v = laptop.visibleFrame
        XCTAssertEqual(SnapDragZones.frame(.left, visible: v), r(0, 70, 720, 805))
        XCTAssertEqual(SnapDragZones.frame(.right, visible: v), r(720, 70, 720, 805))
        XCTAssertEqual(SnapDragZones.frame(.top, visible: v), v)
        // 805 is odd: the upper quarters take the extra point, so the four tile the visible frame exactly.
        XCTAssertEqual(SnapDragZones.frame(.lowerLeft, visible: v), r(0, 70, 720, 402))
        XCTAssertEqual(SnapDragZones.frame(.upperLeft, visible: v), r(0, 472, 720, 403))
        XCTAssertEqual(SnapDragZones.frame(.upperRight, visible: v), r(720, 472, 720, 403))
        XCTAssertEqual(SnapDragZones.frame(.lowerRight, visible: v), r(720, 70, 720, 402))
    }

    func testOddWidthsTileWithoutAGap() {
        let v = r(1500, -180, 1861, 1080)
        let l = SnapDragZones.frame(.left, visible: v), rt = SnapDragZones.frame(.right, visible: v)
        XCTAssertEqual(l.maxX, rt.minX)
        XCTAssertEqual(rt.maxX, v.maxX)
        XCTAssertEqual(l.width, 930)
        XCTAssertEqual(rt.width, 931)
    }

    func testASharedEdgeSnapsOnTheDisplayThePointerIsOn() {
        let both = [laptop, external]
        let left = SnapDragZones.zone(at: p(1438, 400), screens: both)
        XCTAssertEqual(left?.zone, .right)
        XCTAssertEqual(left?.screen, laptop)
        let right = SnapDragZones.zone(at: p(1440, 400), screens: both)
        XCTAssertEqual(right?.zone, .left)
        XCTAssertEqual(right?.screen, external)
        // The external's own Dock is on its left: the half starts after it.
        XCTAssertEqual(SnapDragZones.frame(.left, visible: right!.screen.visibleFrame), r(1500, -180, 930, 1080))
    }

    func testTheExternalDisplaysEdgesAndCornersWork() {
        let both = [laptop, external]
        XCTAssertEqual(zone(p(3359, 300), both), .right)
        XCTAssertEqual(zone(p(2400, 900), both), .top, "its top is at the laptop's top")
        XCTAssertEqual(zone(p(3359, -170), both), .lowerRight)
        XCTAssertEqual(zone(p(1440, 880), both), .upperLeft)
    }

    func testAPointOnNoDisplayHasNoZone() {
        // (1000, -100) is below the laptop (it ends at y 0) and left of the external: nothing.
        XCTAssertNil(SnapDragZones.zone(at: p(1000, -100), screens: [laptop, external]))
        XCTAssertEqual(SnapDragZones.screen(at: p(2000, -100), screens: [laptop, external]), external)
    }

    func testMacOSsOwnTilingTakesItsZones() {
        var s = SnapDragSettings()
        s.sides = false
        XCTAssertNil(zone(p(0, 450), nil, s))
        XCTAssertNil(zone(p(0, 860), nil, s), "the upper left corner down the side")
        XCTAssertEqual(zone(p(720, 900), nil, s), .top)
        XCTAssertEqual(zone(p(20, 900), nil, s), .top, "a top corner falls back to maximize")
        s.sides = true
        s.top = false
        XCTAssertNil(zone(p(720, 900), nil, s))
        XCTAssertEqual(zone(p(20, 900), nil, s), .upperLeft)
        XCTAssertEqual(zone(p(0, 450), nil, s), .left)
    }

    func testZonesMapToTheKeyboardActions() {
        XCTAssertEqual(SnapDragZone.left.action, .leftHalf)
        XCTAssertEqual(SnapDragZone.top.action, .fullscreen)
        XCTAssertEqual(SnapDragZone.lowerRight.action, .lowerRight)
    }
}

final class SnapDragTrackerTests: XCTestCase {
    func r(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> SnapRect { SnapRect(x: x, y: y, width: w, height: h) }
    func p(_ x: Double, _ y: Double) -> SnapPoint { SnapPoint(x: x, y: y) }
    let screens = [SnapScreen(frame: SnapRect(x: 0, y: 0, width: 1440, height: 900),
                              visibleFrame: SnapRect(x: 0, y: 0, width: 1440, height: 875))]
    let ph = 900.0

    /// A 600×400 window at AX (100, 125); its title bar is at Cocoa y ≈ 765.
    func pressed(_ t: SnapDragTracker<Int>, window: Int? = 1, frame: SnapRect? = SnapRect(x: 100, y: 125, width: 600, height: 400)) {
        XCTAssertEqual(t.mouseDown(at: p(300, 765)), [])
        XCTAssertEqual(t.pressPoint, p(300, 765))
        t.found(window, frame: frame)
    }

    func testDraggingToTheLeftEdgePreviewsThenSnapsOnRelease() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        XCTAssertEqual(t.watched, 1)
        XCTAssertEqual(t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens), [])
        XCTAssertTrue(t.isMoving)
        XCTAssertNil(t.watched, "a moving window's frame isn't read again")
        XCTAssertEqual(t.watchedOrMoving, 1)
        XCTAssertEqual(t.dragged(to: p(0, 600), frame: nil, screens: screens),
                       [.preview(.left, frame: r(0, 0, 720, 875))])
        XCTAssertEqual(t.dragged(to: p(0, 590), frame: nil, screens: screens), [], "same zone: no new preview")
        XCTAssertEqual(t.mouseUp(at: p(0, 590), screens: screens, primaryHeight: ph),
                       [.hidePreview, .snap(.left, frame: r(0, 25, 720, 875), visible: r(0, 0, 1440, 875),
                                            from: r(100, 125, 600, 400))])
        XCTAssertNil(t.pressPoint)
        XCTAssertFalse(t.isMoving)
        XCTAssertNil(t.watchedOrMoving)
    }

    func testMovingBetweenZonesMovesThePreviewAndLeavingHidesIt() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        XCTAssertEqual(t.dragged(to: p(0, 500), frame: nil, screens: screens), [.preview(.left, frame: r(0, 0, 720, 875))])
        XCTAssertEqual(t.dragged(to: p(0, 890), frame: nil, screens: screens),
                       [.preview(.upperLeft, frame: r(0, 437, 720, 438))])
        XCTAssertEqual(t.dragged(to: p(700, 900), frame: nil, screens: screens), [.preview(.top, frame: r(0, 0, 1440, 875))])
        XCTAssertEqual(t.dragged(to: p(700, 500), frame: nil, screens: screens), [.hidePreview])
        XCTAssertEqual(t.mouseUp(at: p(700, 500), screens: screens, primaryHeight: ph), [], "let go outside a zone: just a move")
    }

    func testReleasingInAZoneTheLastDragEventMissedStillSnaps() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        let up = t.mouseUp(at: p(1439, 5), screens: screens, primaryHeight: ph)
        XCTAssertEqual(up.last, .snap(.lowerRight, frame: r(720, 463, 720, 437),
                                      visible: r(0, 0, 1440, 875), from: r(100, 125, 600, 400)))
    }

    func testLeavingTheZoneBeforeReleasingHidesThePreviewAndDoesNotSnap() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.dragged(to: p(0, 500), frame: nil, screens: screens)
        XCTAssertEqual(t.mouseUp(at: p(200, 500), screens: screens, primaryHeight: ph), [.hidePreview])
    }

    func testAResizeIsNotADrag() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        XCTAssertEqual(t.dragged(to: p(0, 600), frame: r(0, 125, 700, 400), screens: screens), [])
        XCTAssertFalse(t.isMoving)
        XCTAssertEqual(t.dragged(to: p(0, 600), frame: nil, screens: screens), [])
        XCTAssertEqual(t.mouseUp(at: p(0, 600), screens: screens, primaryHeight: ph), [])
    }

    func testNoWindowUnderThePressIsIgnored() {
        let t = SnapDragTracker<Int>()
        pressed(t, window: nil, frame: nil)
        XCTAssertNil(t.watched)
        XCTAssertEqual(t.dragged(to: p(0, 600), frame: nil, screens: screens), [])
        XCTAssertEqual(t.mouseUp(at: p(0, 600), screens: screens, primaryHeight: ph), [])
    }

    func testATextSelectionStopsBeingWatchedAfterAFewPoints() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        let still = r(100, 125, 600, 400)
        XCTAssertEqual(t.dragged(to: p(305, 765), frame: still, screens: screens), [])
        XCTAssertEqual(t.watched, 1, "still might be a slow title bar drag")
        XCTAssertEqual(t.dragged(to: p(320, 765), frame: still, screens: screens), [])
        XCTAssertNil(t.watched, "12pt of travel and the window never moved: not a window drag")
        XCTAssertEqual(t.dragged(to: p(0, 765), frame: r(0, 125, 600, 400), screens: screens), [])
        XCTAssertFalse(t.isMoving)
    }

    func testDraggingASnappedWindowAwayRestoresItsSizeUnderThePointer() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph)
        // Now at AX (0, 25, 720, 875). Grab its title bar half way along and pull it away.
        XCTAssertEqual(t.mouseDown(at: p(360, 870)), [])
        t.found(1, frame: r(0, 25, 720, 875))
        let fx = t.dragged(to: p(400, 820), frame: r(40, 75, 720, 875), screens: screens)
        // The pointer stays half way along the restored 600pt title bar; the top stays where it is.
        XCTAssertEqual(fx, [.restore(r(100, 75, 600, 400))])
        // Dropped somewhere else: it's an ordinary window again, so a later drag doesn't restore.
        XCTAssertEqual(t.mouseUp(at: p(400, 600), screens: screens, primaryHeight: ph), [])
        _ = t.mouseDown(at: p(400, 820))
        t.found(1, frame: r(100, 75, 600, 400))
        XCTAssertEqual(t.dragged(to: p(410, 820), frame: r(110, 75, 600, 400), screens: screens), [])
    }

    func testRestoredThenSnappedAgainRemembersTheOriginalSize() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph)
        _ = t.mouseDown(at: p(360, 870))
        t.found(1, frame: r(0, 25, 720, 875))
        _ = t.dragged(to: p(400, 820), frame: r(40, 75, 720, 875), screens: screens)
        // Straight across to the right half: the size to give back is still 600×400; undo goes to the left half.
        let up = t.mouseUp(at: p(1439, 500), screens: screens, primaryHeight: ph)
        XCTAssertEqual(up.last, .snap(.right, frame: r(720, 25, 720, 875), visible: r(0, 0, 1440, 875),
                                      from: r(0, 25, 720, 875)))
        _ = t.mouseDown(at: p(1000, 870))
        t.found(1, frame: r(720, 25, 720, 875))
        XCTAssertEqual(t.dragged(to: p(990, 860), frame: r(710, 35, 720, 875), screens: screens),
                       [.restore(r((990 - 600 * (280.0 / 720.0)).rounded(), 35, 600, 400))])
    }

    func testAWindowResizedAfterItSnappedIsNotRestored() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph)
        _ = t.mouseDown(at: p(300, 870))
        t.found(1, frame: r(0, 25, 650, 875))
        XCTAssertEqual(t.dragged(to: p(320, 860), frame: r(20, 35, 650, 875), screens: screens), [])
        XCTAssertTrue(t.isMoving)
    }

    func testAnAppThatKeptItsOwnSizeIsComparedWithWhereItSettled() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph)
        t.settled(1, frame: r(0, 25, 800, 875)) // a minimum width of 800
        _ = t.mouseDown(at: p(400, 870))
        t.found(1, frame: r(0, 25, 800, 875))
        XCTAssertEqual(t.dragged(to: p(420, 860), frame: r(20, 35, 800, 875), screens: screens).first,
                       .restore(r(120, 35, 600, 400)))
    }

    func testOtherWindowsAreNotRestored() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph)
        _ = t.mouseDown(at: p(360, 870))
        t.found(2, frame: r(0, 25, 720, 875))
        XCTAssertEqual(t.dragged(to: p(400, 820), frame: r(40, 75, 720, 875), screens: screens), [])
    }

    func testOnlyTheLastSixtyFourSnappedWindowsAreRemembered() {
        let t = SnapDragTracker<Int>()
        for w in 0..<70 {
            pressed(t, window: w)
            _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
            _ = t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph)
        }
        XCTAssertEqual(t.rememberedCount, 64)
        t.forgetAll()
        XCTAssertEqual(t.rememberedCount, 0)
    }

    func testCancelHidesAPreviewInFlight() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.dragged(to: p(0, 500), frame: nil, screens: screens)
        XCTAssertEqual(t.cancel(), [.hidePreview])
        XCTAssertEqual(t.cancel(), [])
        XCTAssertEqual(t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph), [])
    }

    func testAPressWhileAPreviewShowsHidesIt() {
        let t = SnapDragTracker<Int>()
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        _ = t.dragged(to: p(0, 500), frame: nil, screens: screens)
        XCTAssertEqual(t.mouseDown(at: p(5, 5)), [.hidePreview], "a lost button up never leaves the preview behind")
    }

    func testMacOSTilingSettingsApplyMidDrag() {
        let t = SnapDragTracker<Int>()
        t.settings.sides = false
        pressed(t)
        _ = t.dragged(to: p(250, 765), frame: r(50, 125, 600, 400), screens: screens)
        XCTAssertEqual(t.dragged(to: p(0, 500), frame: nil, screens: screens), [])
        XCTAssertEqual(t.mouseUp(at: p(0, 500), screens: screens, primaryHeight: ph), [])
    }
}

/// QRT-381: drag to snap through the engine: the same mover chain as a shortcut, and undo takes it back.
final class SnapDragEngineTests: XCTestCase {
    func r(_ x: Double, _ y: Double, _ w: Double, _ h: Double) -> SnapRect { SnapRect(x: x, y: y, width: w, height: h) }

    func testPlaceMovesAndUndoGoesBackToWhereTheDragStarted() {
        let f = FakeWindows(), e = SnapEngine(system: f)
        let from = f.rects[1]!
        XCTAssertEqual(e.place(1, bundleId: f.app, from: from, to: r(0, 25, 720, 875), visible: r(0, 0, 1440, 875)),
                       .moved(r(0, 25, 720, 875)))
        XCTAssertEqual(f.rects[1], r(0, 25, 720, 875))
        XCTAssertEqual(e.perform(.undo), .moved(from))
        XCTAssertEqual(e.perform(.redo), .moved(r(0, 25, 720, 875)))
    }

    func testPlaceLeavesDisabledAppsAndSheetsAlone() {
        let f = FakeWindows(), e = SnapEngine(system: f)
        e.disabledApps = [f.app]
        XCTAssertEqual(e.place(1, bundleId: f.app, from: f.rects[1]!, to: r(0, 25, 720, 875), visible: r(0, 0, 1440, 875)),
                       .failed("snap is off for com.example.editor"))
        e.disabledApps = []
        f.sheet = true
        XCTAssertEqual(e.place(1, bundleId: f.app, from: f.rects[1]!, to: r(0, 25, 720, 875), visible: r(0, 0, 1440, 875)),
                       .failed("sheets and dialogs don't move"))
        XCTAssertTrue(f.sets.isEmpty)
    }

    func testPlaceUsesTheMoverChainForAMinimumWidth() {
        let f = FakeWindows(), e = SnapEngine(system: f)
        f.minWidth = 800
        _ = e.place(1, bundleId: f.app, from: f.rects[1]!, to: r(720, 25, 720, 875), visible: r(0, 0, 1440, 875))
        // Best effort pushes the 800pt window back inside the visible frame.
        XCTAssertEqual(f.rects[1]?.maxX, 1440)
    }
}

/// QRT-381: the wire: `dragSnap` in snap.configure (on unless false), and drag to snap's state in snap.status.
final class SnapDragProtocolTests: XCTestCase {
    final class DragBackend: SnapBackend {
        var axTrusted = true
        var dragOn: Bool?
        var drag = SnapDragStatus()
        func register(_ s: [SnapAction: SnapShortcut]) -> [SnapAction: String] { [:] }
        func perform(_ a: SnapAction) -> SnapOutcome { .failed("no") }
        func setDisabledApps(_ apps: Set<String>) {}
        func setStatusItem(_ shown: Bool) {}
        func setDragSnap(_ on: Bool) { dragOn = on; drag.active = on }
        var dragStatus: SnapDragStatus { drag }
    }

    func obj(_ s: String) -> [String: Any] {
        (try! JSONSerialization.jsonObject(with: Data(s.utf8))) as! [String: Any]
    }

    func testDragSnapIsOnByDefaultAndCanBeSwitchedOff() {
        XCTAssertTrue(SnapConfig().dragSnap)
        XCTAssertTrue(SnapConfig(json: [:]).dragSnap)
        XCTAssertFalse(SnapConfig(json: ["dragSnap": false]).dragSnap)
        let b = DragBackend()
        var lines: [String] = []
        let s = SnapServer(backend: b, write: { lines.append($0) })
        s.handle(#"{"type":"snap.configure","shortcuts":{}}"#)
        XCTAssertEqual(b.dragOn, true)
        XCTAssertEqual(obj(lines.last!)["dragSnap"] as? Bool, true)
        s.handle(#"{"type":"snap.configure","shortcuts":{},"dragSnap":false}"#)
        XCTAssertEqual(b.dragOn, false)
        XCTAssertEqual(obj(lines.last!)["dragSnap"] as? Bool, false)
    }

    func testMacOSTilingSwitchedOffIsReportedWithoutARestart() {
        let b = DragBackend()
        b.drag.macTiling = SnapMacTiling(edges: true, top: true)
        var lines: [String] = []
        let s = SnapServer(backend: b, write: { lines.append($0) })
        s.configure(SnapConfig())
        XCTAssertEqual(obj(lines.last!)["macTiling"] as? [String: Bool], ["edges": true, "top": true])
        XCTAssertFalse(s.refreshTrust())
        b.drag.macTiling.edges = false
        XCTAssertTrue(s.refreshTrust())
        XCTAssertEqual(obj(lines.last!)["macTiling"] as? [String: Bool], ["edges": false, "top": true])
    }

    func testOffMacDragSnapIsNeverActive() {
        var lines: [String] = []
        let s = SnapServer(backend: UnsupportedSnapBackend(), write: { lines.append($0) })
        s.configure(SnapConfig())
        let st = obj(lines.last!)
        XCTAssertEqual(st["dragSnap"] as? Bool, false)
        XCTAssertEqual(st["macTiling"] as? [String: Bool], ["edges": false, "top": false])
    }
}
