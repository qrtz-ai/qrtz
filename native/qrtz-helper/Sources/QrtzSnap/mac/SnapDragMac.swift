#if os(macOS)
// qrtz snap's drag to snap on macOS (QRT-381): Windows 11's Snap with the mouse. A global NSEvent monitor sees the left
// button go down, drag and come up anywhere (mouse events need no Input Monitoring; Rectangle and Magnet watch drags
// the same way), and Accessibility, qrtz's one grant (ADR 0154), finds the window under the press, reads whether it
// moves with the pointer and snaps it. SnapDragTracker decides everything; this file only feeds it and carries out
// its effects: the preview, the restore on drag out, and the snap through SnapEngine's mover chain (so the undo
// shortcut takes a dropped window back). The monitor only listens: it never drops or changes an event.
// Everything here runs on the main thread.
import AppKit
import ApplicationServices
import Foundation
import QuartzCore

public final class MacSnapDrag {
    let system: AXSnapWindowSystem
    let engine: SnapEngine<AXSnapWindowSystem>
    let tracker = SnapDragTracker<AXUIElement>()
    let preview = SnapDragPreview()
    private var monitor: Any?
    /// The app of the window being dragged (for the preview's icon, disabled apps and undo history).
    private var app: NSRunningApplication?

    init(system: AXSnapWindowSystem, engine: SnapEngine<AXSnapWindowSystem>) {
        self.system = system
        self.engine = engine
    }

    deinit { stop() }

    public var active: Bool { monitor != nil && AXIsProcessTrusted() }

    public func set(_ on: Bool) {
        if on { start() } else { stop() }
    }

    /// macOS's own edge tiling takes the zones it handles; snap keeps the rest.
    public func apply(_ tiling: SnapMacTiling) {
        tracker.settings.sides = !tiling.edges
        tracker.settings.top = !tiling.top
    }

    private func start() {
        guard monitor == nil else { return }
        monitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp]) { [weak self] e in
            self?.handle(e)
        }
    }

    private func stop() {
        if let m = monitor { NSEvent.removeMonitor(m) }
        monitor = nil
        run(tracker.cancel())
        tracker.forgetAll()
    }

    private var pointer: SnapPoint {
        let p = NSEvent.mouseLocation
        return SnapPoint(x: Double(p.x), y: Double(p.y))
    }

    func handle(_ e: NSEvent) {
        switch e.type {
        case .leftMouseDown:
            app = nil
            run(tracker.mouseDown(at: pointer))
        case .leftMouseDragged:
            if let press = tracker.pressPoint {
                let hit = AXIsProcessTrusted() ? window(at: press) : nil
                app = hit?.app
                tracker.found(hit?.window, frame: hit.flatMap { system.rect(of: $0.window) })
            }
            let frame = tracker.watched.flatMap { system.rect(of: $0) }
            run(tracker.dragged(to: pointer, frame: frame, screens: system.screens))
        case .leftMouseUp:
            let w = tracker.isMoving ? tracker.watchedOrMoving : nil
            run(tracker.mouseUp(at: pointer, screens: system.screens, primaryHeight: system.primaryHeight), window: w)
        default:
            break
        }
    }

    private func run(_ effects: [SnapDragEffect], window w: AXUIElement? = nil) {
        for effect in effects {
            switch effect {
            case .preview(_, let frame):
                preview.show(frame, icon: app?.icon)
            case .hidePreview:
                preview.hide()
            case .restore(let frame):
                if let w = tracker.watchedOrMoving { system.setRect(frame, of: w) }
            case .snap(_, let frame, let visible, let from):
                guard let w, let app = self.app else { continue }
                let bundleId = app.bundleIdentifier ?? app.executableURL?.path ?? ""
                // After the app's own drag has ended: the window server finishes the move on button up.
                DispatchQueue.main.async { [weak self] in
                    guard let self else { return }
                    if case .moved = self.engine.place(w, bundleId: bundleId, from: from, to: frame, visible: visible),
                       let now = self.system.rect(of: w) {
                        self.tracker.settled(w, frame: now)
                    }
                }
            }
        }
    }

    /// The standard, resizable window under `p` (Cocoa) and its app, or nil: the desktop, the menu bar, the Dock,
    /// a sheet, a panel, a window that can't be resized, qrtz itself, an app snap leaves alone.
    func window(at p: SnapPoint) -> (window: AXUIElement, app: NSRunningApplication)? {
        let wide = AXUIElementCreateSystemWide()
        var hit: AXUIElement?
        let x = Float(p.x), y = Float(system.primaryHeight - p.y)
        guard AXUIElementCopyElementAtPosition(wide, x, y, &hit) == .success, let hit else { return nil }
        guard let w = Self.window(of: hit) else { return nil }
        var pid: pid_t = 0
        guard AXUIElementGetPid(w, &pid) == .success, pid != getpid(),
              let app = NSRunningApplication(processIdentifier: pid) else { return nil }
        let bundleId = app.bundleIdentifier ?? app.executableURL?.path ?? ""
        if engine.isDisabled(bundleId) { return nil }
        guard Self.string(w, kAXSubroleAttribute) == kAXStandardWindowSubrole, !system.isSheetOrDialog(w) else { return nil }
        var settable: DarwinBoolean = false
        guard AXUIElementIsAttributeSettable(w, kAXSizeAttribute as CFString, &settable) == .success, settable.boolValue
        else { return nil }
        if Self.bool(w, "AXFullScreen") == true { return nil }
        return (w, app)
    }

    /// The window an element belongs to: itself, its AXWindow, or the nearest window up its parents.
    static func window(of e: AXUIElement) -> AXUIElement? {
        if string(e, kAXRoleAttribute) == kAXWindowRole { return e }
        if let w = element(e, kAXWindowAttribute) { return w }
        var cur = e
        for _ in 0..<32 {
            guard let parent = element(cur, kAXParentAttribute) else { return nil }
            if string(parent, kAXRoleAttribute) == kAXWindowRole { return parent }
            cur = parent
        }
        return nil
    }

    static func value(_ e: AXUIElement, _ attr: String) -> CFTypeRef? {
        var v: CFTypeRef?
        guard AXUIElementCopyAttributeValue(e, attr as CFString, &v) == .success else { return nil }
        return v
    }

    static func string(_ e: AXUIElement, _ attr: String) -> String? { value(e, attr) as? String }
    static func bool(_ e: AXUIElement, _ attr: String) -> Bool? { value(e, attr) as? Bool }

    static func element(_ e: AXUIElement, _ attr: String) -> AXUIElement? {
        guard let v = value(e, attr), CFGetTypeID(v) == AXUIElementGetTypeID() else { return nil }
        return (v as! AXUIElement)
    }

    /// macOS 15+'s tiling switches (com.apple.WindowManager; a missing key means on, Apple's default). Read fresh.
    public static func macTiling() -> SnapMacTiling {
        guard #available(macOS 15, *) else { return SnapMacTiling() }
        let domain = "com.apple.WindowManager" as CFString
        CFPreferencesAppSynchronize(domain)
        func on(_ key: String) -> Bool {
            guard let v = CFPreferencesCopyAppValue(key as CFString, domain) else { return true }
            if let b = v as? Bool { return b }
            if let n = v as? NSNumber { return n.boolValue }
            return true
        }
        // "Drag windows to menu bar to fill screen" arrived in 15.1.
        let top: Bool
        if #available(macOS 15.1, *) { top = on("EnableTopTilingByEdgeDrag") } else { top = false }
        return SnapMacTiling(edges: on("EnableTilingByEdgeDrag"), top: top)
    }
}

/// Windows 11's snap preview: a translucent rounded panel over the zone, a little inside it, with the app's icon in
/// the middle. It never takes a click or focus and shows on every Space, full screen ones too.
final class SnapDragPreview {
    private var panel: NSPanel?
    private var iconView: NSImageView?
    private var shown = false
    static var inset: CGFloat { 6 }

    private func make() -> NSPanel {
        if let p = panel { return p }
        let p = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: true)
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = false
        p.ignoresMouseEvents = true
        p.isReleasedWhenClosed = false
        p.hidesOnDeactivate = false
        p.level = .floating
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient, .ignoresCycle]
        p.animationBehavior = .none
        let box = NSView()
        box.wantsLayer = true
        if let l = box.layer {
            l.cornerRadius = 10
            l.cornerCurve = .continuous
            l.backgroundColor = NSColor(white: 0.55, alpha: 0.28).cgColor
            l.borderColor = NSColor(white: 1, alpha: 0.6).cgColor
            l.borderWidth = 1
        }
        let icon = NSImageView()
        icon.imageScaling = .scaleProportionallyUpOrDown
        icon.alphaValue = 0.9
        icon.translatesAutoresizingMaskIntoConstraints = false
        box.addSubview(icon)
        NSLayoutConstraint.activate([
            icon.centerXAnchor.constraint(equalTo: box.centerXAnchor),
            icon.centerYAnchor.constraint(equalTo: box.centerYAnchor),
            icon.widthAnchor.constraint(equalToConstant: 72),
            icon.heightAnchor.constraint(equalToConstant: 72),
        ])
        p.contentView = box
        panel = p
        iconView = icon
        return p
    }

    func show(_ zone: SnapRect, icon: NSImage?) {
        let p = make()
        let r = NSRect(x: zone.x, y: zone.y, width: zone.width, height: zone.height).insetBy(dx: Self.inset, dy: Self.inset)
        iconView?.image = icon
        if shown {
            NSAnimationContext.runAnimationGroup { c in
                c.duration = 0.15
                c.timingFunction = CAMediaTimingFunction(name: .easeOut)
                p.animator().setFrame(r, display: true)
                p.animator().alphaValue = 1
            }
        } else {
            // Grows out of the middle of the zone, like Windows' preview.
            p.setFrame(r.insetBy(dx: r.width * 0.06, dy: r.height * 0.06), display: false)
            p.alphaValue = 0
            p.orderFrontRegardless()
            NSAnimationContext.runAnimationGroup { c in
                c.duration = 0.15
                c.timingFunction = CAMediaTimingFunction(name: .easeOut)
                p.animator().setFrame(r, display: true)
                p.animator().alphaValue = 1
            }
        }
        shown = true
    }

    func hide() {
        guard shown, let p = panel else { return }
        shown = false
        NSAnimationContext.runAnimationGroup({ c in
            c.duration = 0.12
            p.animator().alphaValue = 0
        }, completionHandler: { [weak self] in
            if self?.shown == false { p.orderOut(nil) }
        })
    }
}
#endif
