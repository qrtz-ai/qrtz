import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Keys, SetupAsk, SetupStep, Text } from '@qrtz/ui';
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
 * QRT-384: snap's step in the first-run setup. The shell mounts it with snap's own client (it reads `snap:status`,
 * as snap's page does) and passes the shared accessibility grant in; the try-it ticks itself off when snap resizes
 * this very window.
 */
export function SnapSetup({
  n,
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
      <SetupStep
        n={n}
        title="snap"
        summary="put windows in place from the keyboard"
        state="todo"
        data-testid="setup-snap"
      >
        <SetupAsk
          data-testid="setup-snap-later"
          text={<Text muted>next, once flow is set up.</Text>}
          action={
            onNow ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={onNow}
                data-testid="setup-snap-now"
              >
                set up snap now
              </Button>
            ) : null
          }
        />
      </SetupStep>
    );
  const tryKey = snapTryShortcut(status?.registered);
  return (
    <SetupStep
      n={n}
      title="snap"
      summary="put windows in place from the keyboard"
      state={step === 'done' ? 'done' : 'active'}
      data-testid="setup-snap"
    >
      {step === 'accessibility' ? (
        <SetupAsk
          data-testid="setup-snap-ax"
          text="snap moves your windows for you: switch qrtz on under accessibility."
          waiting={
            waiting
              ? 'switch qrtz on in system settings; this moves on by itself'
              : null
          }
          action={
            <Button
              variant="primary"
              icon="open"
              onClick={onAskAccessibility}
              data-testid="setup-snap-ax-allow"
            >
              open accessibility settings
            </Button>
          }
        />
      ) : null}
      {step === 'starting' ? (
        <SetupAsk
          data-testid="setup-snap-starting"
          text="snap is starting."
          waiting="a moment"
        />
      ) : null}
      {step === 'try' ? (
        <Text data-testid="setup-snap-try">
          try it: press <Keys>{tryKey.keys}</Keys> to{' '}
          {tryKey.action === 'fullscreen'
            ? 'make this window fill the screen'
            : `snap this window to the ${SNAP_LABELS[tryKey.action]}`}
          . every shortcut is on snap’s page.
        </Text>
      ) : null}
      {step === 'done' ? (
        <Text muted data-testid="setup-snap-done">
          snapped. the same keys work on any window.
        </Text>
      ) : null}
    </SetupStep>
  );
}
