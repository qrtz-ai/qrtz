import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Keys, SetupMoment } from '@qrtz/ui';
import {
  SNAP_LABELS,
  snapStep,
  snapTryShortcut,
  windowSnapped,
  type LivePermission,
  type SnapStatus,
  type SnapStep,
} from '@qrtz/core';
import { useQrtz } from '@qrtz/core/react';

const size = () => ({ w: window.innerWidth, h: window.innerHeight });

/**
 * QRT-384/385: snap's step in the first-run setup. The shell mounts it with snap's own client (it reads
 * `snap:status`, as snap's page does) and passes the shared accessibility grant in; the try-it ticks itself off
 * when snap resizes this very window. QRT-385 is visual only: one large icon, a short label, one button.
 */
export function SnapSetup({
  n: _n,
  on,
  ax,
  waiting,
  later,
  onNow,
  onAskAccessibility,
  onStep,
}: {
  n: number;
  on: boolean;
  ax: LivePermission;
  /** The shell asked for accessibility and is watching for the grant. */
  waiting: boolean;
  /** flow's step is still asking for its permissions: snap waits its turn (folded), unless the user starts it now. */
  later?: boolean;
  onNow?: () => void;
  onAskAccessibility: () => void;
  onStep?: (s: SnapStep) => void;
}) {
  const qrtz = useQrtz();
  const [status, setStatus] = useState<SnapStatus | null>(null);
  const read = useCallback(() => {
    if (on)
      void qrtz.invoke('snap:status').then(setStatus, () => setStatus(null));
  }, [qrtz, on]);
  useEffect(() => {
    read();
    return qrtz.on('snap:changed', read);
  }, [qrtz, read]);
  // The grant just flipped: snap's helper picks it up live; read again so its shortcuts show.
  useEffect(read, [read, ax]);

  const [snapped, setSnapped] = useState(false);
  const step = snapStep({
    on,
    ax,
    running: status ? status.running : null,
    snapped,
  });
  useEffect(() => onStep?.(step), [step, onStep]);

  // The try-it: this window's size when it showed, then any real resize (snap moved it) ticks it off.
  const from = useRef<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (step !== 'try') return;
    from.current = size();
    const check = () => {
      if (windowSnapped(from.current, size())) setSnapped(true);
    };
    window.addEventListener('resize', check);
    const id = setInterval(check, 500);
    return () => {
      window.removeEventListener('resize', check);
      clearInterval(id);
    };
  }, [step]);
  // While snap's helper is starting, look again every second.
  useEffect(() => {
    if (step !== 'starting') return;
    const id = setInterval(read, 1000);
    return () => clearInterval(id);
  }, [step, read]);

  if (step === 'off') return null;
  if (later && step !== 'done')
    return (
      <SetupMoment
        icon="layout"
        label="snap"
        state="todo"
        action={
          onNow ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={onNow}
              data-testid="setup-snap-now"
            >
              set up snap
            </Button>
          ) : undefined
        }
        data-testid="setup-snap"
        labelTestId="setup-snap-later"
      />
    );

  const tryKey = snapTryShortcut(status?.registered);
  if (step === 'accessibility')
    return (
      <SetupMoment
        icon="accessibility"
        label="accessibility"
        info="snap moves your windows: switch qrtz on under accessibility."
        waiting={waiting ? 'waiting…' : null}
        action={
          <Button
            variant="primary"
            icon="open"
            onClick={onAskAccessibility}
            data-testid="setup-snap-ax-allow"
          >
            open settings
          </Button>
        }
        data-testid="setup-snap"
        askId="setup-snap-ax"
      />
    );
  if (step === 'starting')
    return (
      <SetupMoment
        icon="layout"
        label="starting"
        waiting="a moment"
        data-testid="setup-snap"
        labelTestId="setup-snap-starting"
      />
    );
  if (step === 'try')
    return (
      <SetupMoment
        icon={<Keys size="lg">{tryKey.keys}</Keys>}
        label="try it"
        info={
          tryKey.action === 'fullscreen'
            ? 'press the keys to fill the screen. every shortcut is on snap’s page.'
            : `press the keys to snap this window to the ${SNAP_LABELS[tryKey.action]}. every shortcut is on snap’s page.`
        }
        data-testid="setup-snap"
        glyphTestId="setup-snap-try"
      />
    );
  return (
    <SetupMoment
      icon="check"
      label="snap"
      state="done"
      data-testid="setup-snap"
    />
  );
}
