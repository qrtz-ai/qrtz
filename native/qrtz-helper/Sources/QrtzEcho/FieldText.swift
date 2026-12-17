import Foundation

/// How echo may treat a focused field's AXValue before inserting into it (QRT-356, QRT-455).
///
/// Web editors draw an empty box's hint as real content, so browsers and Electron apps expose it in AXValue:
/// - Slate (Devin in Safari) marks an empty line with U+FEFF and draws the hint as a non-editable span:
///   "\u{FEFF}\n<hint>", AXPlaceholderValue blank. A doc with an empty first line reads "\u{FEFF}\n<real text>".
/// - TipTap/ProseMirror with the placeholder extension (Orca's prompt box, Electron) draws the hint with
///   p.is-editor-empty::before, which Chromium puts in AXValue: "<hint>\n", caret {0,0}, AXPlaceholderValue
///   missing, AXTitle = AXDescription = the hint (its aria-label), first child's DOM classes is-empty is-editor-empty.
///   Echo's AXValue insert at the caret then wrote "<words><hint>" and the hint became real text.
/// - Any contenteditable whose CSS ::before shows the hint reads the same way: AXValue = the hint.
///
/// So the read value can't be trusted as the field's text when any of these shows: zero-width markers, a value that
/// is just one of the field's own hints (AXPlaceholderValue, AXTitle, AXDescription), or placeholder markup in its
/// DOM classes. Then the value is never rewritten wholesale: insertion goes through the caret (paste), and the editor
/// drops its own hint. That never deletes text: at worst real text that happens to equal a hint gets the words at the
/// caret, exactly as typing would.
public struct FieldText: Equatable, Sendable {
    /// True when the whole-value AXValue write is safe (the read value is the field's real text).
    public var canOverwriteValue: Bool
    /// True only when the field is known to hold no user text (for context, never for writing).
    public var isEmpty: Bool
    public init(canOverwriteValue: Bool, isEmpty: Bool) {
        self.canOverwriteValue = canOverwriteValue; self.isEmpty = isEmpty
    }

    /// Characters editors put in an empty line so it has height or a caret (Slate U+FEFF, others U+200B..U+2060).
    static let markers: Set<Unicode.Scalar> = ["\u{FEFF}", "\u{200B}", "\u{200C}", "\u{200D}", "\u{2060}"]

    /// - value: the field's AXValue.
    /// - placeholder: AXPlaceholderValue (nil or blank when the app sets none).
    /// - hints: other strings the app names the box with: AXTitle, AXDescription (web apps often set aria-label to the hint).
    /// - placeholderMarkup: the field or a shallow child carries placeholder DOM classes (see looksLikePlaceholder).
    public static func classify(value: String, placeholder: String?, hints: [String] = [], placeholderMarkup: Bool = false) -> FieldText {
        let hasMarker = value.unicodeScalars.contains { markers.contains($0) }
        let text = squash(String(String.UnicodeScalarView(value.unicodeScalars.filter { !markers.contains($0) })))
        let known = ([placeholder ?? ""] + hints).map(squash).filter { !$0.isEmpty }
        let showsHint = !text.isEmpty && known.contains(text)
        return FieldText(canOverwriteValue: !hasMarker && !showsHint && !placeholderMarkup,
                         isEmpty: text.isEmpty || showsHint)
    }

    /// DOM classes (AXDOMClassList of the field and its first few descendants) that web editors put on an empty box
    /// while they draw its hint: TipTap/ProseMirror is-empty / is-editor-empty, Quill ql-blank, and anything naming a
    /// placeholder (CodeMirror cm-placeholder, Draft.js public-DraftEditorPlaceholder-*, Lexical *placeholder*).
    public static func looksLikePlaceholder(classes: [String]) -> Bool {
        classes.contains { c in
            let l = c.lowercased()
            return l == "is-empty" || l == "is-editor-empty" || l == "ql-blank" || l.contains("placeholder")
        }
    }

    /// Whitespace runs as one space, trimmed (a hint read back as "<hint>\n" still matches "<hint>").
    private static func squash(_ s: String) -> String {
        s.split(whereSeparator: { $0.isWhitespace || $0.isNewline }).joined(separator: " ")
    }
}
