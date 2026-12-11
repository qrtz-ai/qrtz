import { useState } from 'react';
import { toggleKeyLabel } from '@qrtz/core';
import { IconButton, Input, Stack, Text } from '@qrtz/ui';
import { acceleratorFromKey } from './format';

/**
 * QRT-393: flow's toggle shortcut as a recorder. Click it and press the keys (shown as symbols); esc cancels and ⌫
 * clears it (no toggle shortcut). A press that can't be a shortcut says why and keeps listening. The value is the
 * accelerator string the host registers, so the stored setting is unchanged.
 */
export function ShortcutRecorder({
  value,
  fallback,
  onChange,
  'data-testid': testId,
}: {
  value: string | undefined;
  fallback: string;
  onChange: (accelerator: string) => void;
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
    <Stack gap={1}>
      <Stack dir="row" gap={1} align="center">
        {current !== fallback ? (
          <IconButton
            icon="undo"
            label="restore the default toggle shortcut"
            onClick={() => onChange(fallback)}
            data-testid={testId ? `${testId}-default` : undefined}
          />
        ) : null}
        <Input
          aria-label="toggle shortcut"
          readOnly
          value={
            recording
              ? 'press keys, ⌫ clears'
              : (toggleKeyLabel(current) ?? 'none')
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
            const p = acceleratorFromKey(e);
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
