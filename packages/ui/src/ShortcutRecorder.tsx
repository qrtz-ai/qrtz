import { useState, type KeyboardEvent } from 'react';
import { Input } from './Input';
import { IconButton, Stack } from './Layout';
import { Text } from './Text';

/** What a recorder makes of one key press: the accelerator to save, why it can't be one, or null (keep listening). */
export type RecordedPress = { accelerator: string } | { reason: string } | null;

/**
 * QRT-393 / QRT-440: a global shortcut as a recorder. Click it and press the keys (shown as symbols); esc cancels
 * and ⌫ clears it (no shortcut). A press that can't be a shortcut says why and keeps listening. The value is the
 * accelerator string the host registers, so stored settings don't change shape. It fills its settings row's
 * control column, like the selects around it.
 */
export function ShortcutRecorder({
  value,
  fallback,
  onChange,
  label,
  format,
  parse,
  'data-testid': testId,
}: {
  value: string | undefined;
  fallback: string;
  onChange: (accelerator: string) => void;
  /** Accessible name ("toggle shortcut"); the restore button says "restore the default <label>". */
  label: string;
  /** Accelerator to symbols ("⇧⌘ space"), or null for none. */
  format: (accelerator: string) => string | null;
  parse: (e: KeyboardEvent<HTMLInputElement>) => RecordedPress;
  'data-testid'?: string;
}) {
  const [recording, setRecording] = useState(false);
  const [note, setNote] = useState('');
  const current = value ?? fallback;
  const stop = () => {
    setRecording(false);
    setNote('');
  };
  return (
    <Stack gap={1} grow>
      <Stack dir="row" gap={1} align="center">
        {current !== fallback ? (
          <IconButton
            icon="undo"
            label={`restore the default ${label}`}
            onClick={() => onChange(fallback)}
            data-testid={testId ? `${testId}-default` : undefined}
          />
        ) : null}
        <Input
          aria-label={label}
          readOnly
          value={
            recording ? 'press keys, ⌫ clears' : (format(current) ?? 'none')
          }
          onFocus={() => setRecording(true)}
          onBlur={stop}
          onKeyDown={(e) => {
            if (!recording) return;
            e.preventDefault();
            if (e.key === 'Escape') {
              e.currentTarget.blur();
              return;
            }
            const bare = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
            if (bare && (e.key === 'Backspace' || e.key === 'Delete')) {
              onChange('');
              e.currentTarget.blur();
              return;
            }
            const p = parse(e);
            if (!p) return;
            if ('reason' in p) return setNote(p.reason);
            onChange(p.accelerator);
            e.currentTarget.blur();
          }}
          data-testid={testId}
        />
      </Stack>
      {note ? (
        <Text variant="caption" tone="danger" data-testid={`${testId}-note`}>
          {note}
        </Text>
      ) : null}
    </Stack>
  );
}
