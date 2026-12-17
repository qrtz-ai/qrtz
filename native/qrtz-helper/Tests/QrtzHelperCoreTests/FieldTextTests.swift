import XCTest
@testable import QrtzEcho

final class FieldTextTests: XCTestCase {
    func testSlateEmptyFirstLineWithRealTextIsNotEmptyAndNotOverwritten() {
        let r = FieldText.classify(value: "\u{FEFF}\nreal text", placeholder: "")
        XCTAssertFalse(r.isEmpty)
        XCTAssertFalse(r.canOverwriteValue)
    }
    func testEmptySlateWithHintUsesNonOverwritePath() {
        let v = "\u{FEFF}\nGuide Devin while it works, or press  to queue"
        XCTAssertEqual((v as NSString).length, 48)
        let r = FieldText.classify(value: v, placeholder: "")
        XCTAssertFalse(r.canOverwriteValue)
    }
    func testBareBOMIsEmpty() {
        XCTAssertEqual(FieldText.classify(value: "\u{FEFF}", placeholder: nil), FieldText(canOverwriteValue: false, isEmpty: true))
    }
    func testNormalTextUnchanged() {
        XCTAssertEqual(FieldText.classify(value: "hello world", placeholder: nil), FieldText(canOverwriteValue: true, isEmpty: false))
        XCTAssertEqual(FieldText.classify(value: "", placeholder: nil), FieldText(canOverwriteValue: true, isEmpty: true))
    }
    func testPlaceholderMatchIsEmpty() {
        XCTAssertEqual(FieldText.classify(value: "\u{FEFF}\nAsk anything", placeholder: "Ask anything"),
                       FieldText(canOverwriteValue: false, isEmpty: true))
        // QRT-455: a value that is just the hint is the hint, not text: insert at the caret, never rewrite it.
        XCTAssertEqual(FieldText.classify(value: "Ask anything", placeholder: "Ask anything"),
                       FieldText(canOverwriteValue: false, isEmpty: true))
    }
    // QRT-455: Orca's prompt box (TipTap 3 + placeholder extension, Electron), as read live from Chromium on macOS:
    // AXValue "<hint>\n", no AXPlaceholderValue, AXTitle = AXDescription = the hint (aria-label), caret {0,0},
    // first child's classes is-empty is-editor-empty.
    func testOrcaTipTapEmptyBoxIsEmptyAndNotOverwritten() {
        let hint = "Ask Claude to do anything"
        XCTAssertEqual(FieldText.classify(value: hint + "\n", placeholder: nil, hints: [hint, hint],
                                          placeholderMarkup: FieldText.looksLikePlaceholder(classes: ["tiptap", "ProseMirror", "ProseMirror-focused", "is-empty", "is-editor-empty"])),
                       FieldText(canOverwriteValue: false, isEmpty: true))
        // The hint alone (no markup read, e.g. classes unavailable) is enough.
        XCTAssertEqual(FieldText.classify(value: hint + "\n", placeholder: nil, hints: [hint]),
                       FieldText(canOverwriteValue: false, isEmpty: true))
    }
    func testTipTapHintThatDiffersFromItsLabelIsCaughtByMarkup() {
        let r = FieldText.classify(value: "Ask anything\n", placeholder: nil, hints: ["Message composer"],
                                   placeholderMarkup: FieldText.looksLikePlaceholder(classes: ["is-empty", "is-editor-empty"]))
        XCTAssertFalse(r.canOverwriteValue)
        XCTAssertFalse(r.isEmpty)  // can't tell it from text, so not called empty; the caret path keeps it safe
    }
    func testOrcaWithRealTextIsOverwritable() {
        let hint = "Ask Claude to do anything"
        XCTAssertEqual(FieldText.classify(value: "fix the login bug\n", placeholder: nil, hints: [hint, hint],
                                          placeholderMarkup: FieldText.looksLikePlaceholder(classes: ["tiptap", "ProseMirror", "ProseMirror-focused"])),
                       FieldText(canOverwriteValue: true, isEmpty: false))
        XCTAssertEqual(FieldText.classify(value: hint + " about the login bug", placeholder: nil, hints: [hint]),
                       FieldText(canOverwriteValue: true, isEmpty: false))
    }
    // A plain contenteditable whose CSS ::before shows the hint, with aria-label = hint (Chromium: AXValue = hint).
    func testCSSBeforeHintIsEmpty() {
        XCTAssertEqual(FieldText.classify(value: "Ask the agent", placeholder: nil, hints: ["Ask the agent", "Ask the agent"]),
                       FieldText(canOverwriteValue: false, isEmpty: true))
    }
    // Hints compare with whitespace runs squashed and zero-width markers dropped.
    func testHintMatchIgnoresWhitespaceAndMarkers() {
        XCTAssertEqual(FieldText.classify(value: "\u{200B}Ask  the\nagent \n", placeholder: "Ask the agent"),
                       FieldText(canOverwriteValue: false, isEmpty: true))
    }
    func testZeroWidthSpaceOnlyIsEmptyAndNotOverwritten() {
        XCTAssertEqual(FieldText.classify(value: "\u{200B}", placeholder: nil), FieldText(canOverwriteValue: false, isEmpty: true))
        XCTAssertEqual(FieldText.classify(value: "\u{2060}\n", placeholder: nil), FieldText(canOverwriteValue: false, isEmpty: true))
    }
    // Fields whose hint stays out of AXValue keep the value path: a textarea, aria-placeholder, CodeMirror 6.
    func testHintOutsideTheValueKeepsTheValuePath() {
        XCTAssertEqual(FieldText.classify(value: "", placeholder: "Type a message"), FieldText(canOverwriteValue: true, isEmpty: true))
        XCTAssertEqual(FieldText.classify(value: "\n", placeholder: "Write a commit message",
                                          placeholderMarkup: FieldText.looksLikePlaceholder(classes: ["cm-content", "cm-line"])),
                       FieldText(canOverwriteValue: true, isEmpty: true))
        XCTAssertEqual(FieldText.classify(value: "hello", placeholder: "Type a message", hints: ["Message"]),
                       FieldText(canOverwriteValue: true, isEmpty: false))
    }
    func testPlaceholderClasses() {
        XCTAssertTrue(FieldText.looksLikePlaceholder(classes: ["is-empty", "is-editor-empty"]))  // TipTap / ProseMirror
        XCTAssertTrue(FieldText.looksLikePlaceholder(classes: ["ql-editor", "ql-blank"]))        // Quill
        XCTAssertTrue(FieldText.looksLikePlaceholder(classes: ["cm-placeholder"]))               // CodeMirror 6
        XCTAssertTrue(FieldText.looksLikePlaceholder(classes: ["public-DraftEditorPlaceholder-inner"]))
        XCTAssertTrue(FieldText.looksLikePlaceholder(classes: ["editor-Placeholder"]))
        XCTAssertFalse(FieldText.looksLikePlaceholder(classes: ["tiptap", "ProseMirror", "ProseMirror-focused"]))
        XCTAssertFalse(FieldText.looksLikePlaceholder(classes: ["cm-content", "cm-line", "ce"]))
        XCTAssertFalse(FieldText.looksLikePlaceholder(classes: []))
    }
}
