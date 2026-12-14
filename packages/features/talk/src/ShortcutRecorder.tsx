import { toggleKeyLabel } from '@qrtz/core';
import { ShortcutRecorder as Recorder } from '@qrtz/ui';
import { acceleratorFromKey } from './format';

/**
 * QRT-393: flow's toggle shortcut as a recorder (the shared @qrtz/ui recorder, QRT-440). The value is the
 * accelerator string the host registers, so the stored setting is unchanged.
 */
export function ShortcutRecorder({
  value,
  fallback,
  onChange,
  label = 'toggle shortcut',
  'data-testid': testId,
}: {
  value: string | undefined;
  fallback: string;
  onChange: (accelerator: string) => void;
  /** Accessible name; QRT-439 reuses the recorder for the paste last dictation shortcut. */
  label?: string;
  'data-testid'?: string;
}) {
  return (
    <Recorder
      label={label}
      value={value}
      fallback={fallback}
      onChange={onChange}
      format={toggleKeyLabel}
      parse={(e) => acceleratorFromKey(e)}
      data-testid={testId}
    />
  );
}
