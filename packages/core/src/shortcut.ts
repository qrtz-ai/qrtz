/**
 * QRT-393 / QRT-440: turning a key press into the accelerator string the host registers as a global shortcut
 * (Tauri's format, "Control+Alt+Space"). Shared by flow's toggle shortcut and nano's pause shortcut.
 */

/** What a shortcut recorder makes of one key press (QRT-393; flow's toggle shortcut, nano's pause shortcut). */
export type ShortcutPress = { accelerator: string } | { reason: string } | null;

const ACCEL_KEYS: Record<string, string> = {
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Enter: 'Return',
  ' ': 'Space',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

/** Shortcuts macOS (or every app) already owns: a global shortcut on them would fight the system. */
const RESERVED: Record<string, string> = {
  'Command+Space': 'Spotlight already uses ⌘ space',
  'Command+Tab': '⌘ tab switches apps',
  'Command+Q': '⌘ Q quits apps',
  'Command+W': '⌘ W closes windows',
  'Command+H': '⌘ H hides apps',
  'Command+M': '⌘ M minimizes windows',
  'Command+C': '⌘ C copies in every app',
  'Command+V': '⌘ V pastes in every app',
  'Command+X': '⌘ X cuts in every app',
  'Command+Z': '⌘ Z undoes in every app',
  'Command+A': '⌘ A selects all in every app',
  'Control+Command+Space': 'the emoji picker already uses ⌃⌘ space',
  'Command+Alt+Escape': '⌥⌘ esc is Force Quit',
};

/**
 * A key press in a shortcut recorder as an accelerator the host registers ("Control+Alt+Space"), a reason it
 * can't be the shortcut, or null while only modifiers are down (keep listening). Letters use `code` so ⌥ (which changes
 * `key` on a Mac) still records the letter itself. A shortcut needs ⌃, ⌥ or ⌘ (shift alone types text), except the
 * function keys, which stand alone.
 */
export function acceleratorFromKey(
  e: {
    key: string;
    code: string;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    metaKey: boolean;
  },
  /** Who can't use an unknown key, in the refusal ("flow can't use that key"). */
  app = 'flow',
): ShortcutPress {
  if (['Control', 'Alt', 'Shift', 'Meta', 'CapsLock', 'Fn'].includes(e.key))
    return null;
  let key: string | undefined = ACCEL_KEYS[e.key];
  if (!key && /^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  if (!key && /^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  const fn = /^F([1-9]|1[0-9]|20)$/.test(e.key);
  if (!key && fn) key = e.key;
  if (!key)
    return { reason: `${app} can't use that key; try a letter or space` };
  if (!fn && !e.ctrlKey && !e.altKey && !e.metaKey)
    return { reason: 'hold ⌃, ⌥ or ⌘ with it so typing never triggers it' };
  const accelerator = [
    e.ctrlKey && 'Control',
    e.altKey && 'Alt',
    e.shiftKey && 'Shift',
    e.metaKey && 'Command',
    key,
  ]
    .filter(Boolean)
    .join('+');
  const reserved = RESERVED[accelerator];
  if (reserved) return { reason: `${reserved}; pick another` };
  return { accelerator };
}
