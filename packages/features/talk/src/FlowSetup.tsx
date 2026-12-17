import { useEffect, useRef, useState } from 'react';
import { Button, Keys, SetupMoment, TextArea } from '@qrtz/ui';
import {
  flowStep,
  heardSince,
  pushKeyLabel,
  setupModel,
  setupModelProgress,
  toggleKeyLabel,
  type FlowStep,
  type LivePermission,
} from '@qrtz/core';
import { useQrtz, useSpeechSetup } from '@qrtz/core/react';

/** The consent the "set up flow" press gives (the same words as flow's page). */
export const FLOW_SETUP_NOTE =
  'the speech model downloads once from hugging face, is checked against the fingerprint built into qrtz, and stays on this mac.';

/**
 * QRT-384/385: flow's step in the first-run setup. The shell mounts it with flow's own client (`talk`, as flow's
 * page runs), so the speech model download and the dictation it watches go through flow's capabilities; the macOS
 * permissions stay with the shell, which passes their live state in and asks for them (`onAsk`). QRT-385 is visual
 * only: one large icon, a short label, one button; the consent and "why" sit on the info mark.
 */
export function FlowSetup({
  n: _n,
  on,
  pushKey,
  toggleHotkey,
  mic,
  ax,
  waitingFor,
  onAsk,
  onStep,
}: {
  n: number;
  on: boolean;
  pushKey?: string;
  toggleHotkey?: string;
  mic: LivePermission;
  ax: LivePermission;
  /** The permission the shell asked for and is watching (System Settings may be in front). */
  waitingFor: 'microphone' | 'accessibility' | null;
  onAsk: (p: 'microphone' | 'accessibility') => void;
  onStep?: (s: FlowStep) => void;
}) {
  const qrtz = useQrtz();
  const { speech } = useSpeechSetup({ extensions: ['echo'] });
  const model = setupModel(speech);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // flow heard the user: a finished dictation after this step showed up.
  const since = useRef(Date.now());
  const [heard, setHeard] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const [typed, setTyped] = useState('');
  useEffect(
    () =>
      qrtz.on('talk:state', (v) => {
        setLive(v.phase === 'listening' ? `${v.text} ${v.partial}`.trim() : '');
        if (heardSince(v.last, since.current)) setHeard(v.last!.text);
      }),
    [qrtz],
  );

  const step = flowStep({ on, model, mic, ax, started, heard: heard != null });
  useEffect(() => onStep?.(step), [step, onStep]);
  if (step === 'off') return null;

  const download = () =>
    qrtz.invoke('speech:download', { extensions: ['echo'] }).then(
      () => setError(null),
      (e: Error) => setError(e.message),
    );
  const start = () => {
    setStarted(true);
    if (model === 'missing' || model === 'error') void download();
    onAsk('microphone');
  };

  const hold = pushKeyLabel(pushKey);
  const toggle = toggleKeyLabel(toggleHotkey);
  const ring =
    model === 'downloading' ? (setupModelProgress(speech) ?? true) : null;

  if (step === 'start')
    return (
      <SetupMoment
        icon="mic"
        label="flow"
        info={FLOW_SETUP_NOTE}
        showInfo
        action={
          <Button
            variant="primary"
            onClick={start}
            data-testid="setup-flow-start"
          >
            set up flow
          </Button>
        }
        data-testid="setup-flow"
      />
    );

  if (step === 'microphone')
    return (
      <SetupMoment
        icon="mic"
        label="microphone"
        progress={ring}
        info={
          mic === 'denied'
            ? 'the microphone is off for qrtz: switch it on in system settings.'
            : 'flow listens only while you hold the key.'
        }
        waiting={
          waitingFor === 'microphone' && mic !== 'denied' ? 'waiting…' : null
        }
        action={
          <Button
            variant="primary"
            icon={mic === 'denied' ? 'open' : 'mic'}
            onClick={() => onAsk('microphone')}
            data-testid="setup-flow-mic-allow"
          >
            {mic === 'denied' ? 'open settings' : 'allow'}
          </Button>
        }
        data-testid="setup-flow"
        askId="setup-flow-mic"
      />
    );

  if (step === 'accessibility')
    return (
      <SetupMoment
        icon="accessibility"
        label="accessibility"
        progress={ring}
        info="flow types where your cursor is; snap uses the same switch."
        waiting={waitingFor === 'accessibility' ? 'waiting…' : null}
        action={
          <Button
            variant="primary"
            icon="open"
            onClick={() => onAsk('accessibility')}
            data-testid="setup-flow-ax-allow"
          >
            open settings
          </Button>
        }
        data-testid="setup-flow"
        askId="setup-flow-ax"
      />
    );

  if (step === 'model')
    return (
      <SetupMoment
        icon="download"
        label="downloading"
        state="active"
        progress={ring}
        info={error ?? speech?.download.error ?? FLOW_SETUP_NOTE}
        showInfo={!!(error ?? speech?.download.error)}
        action={
          model === 'error' ? (
            <Button
              variant="primary"
              onClick={() => void download()}
              data-testid="setup-flow-model-retry"
            >
              retry
            </Button>
          ) : undefined
        }
        data-testid="setup-flow-model"
        labelTestId="setup-flow-model-wait"
      />
    );

  if (step === 'try')
    return (
      <SetupMoment
        icon={<Keys size="lg">{hold ?? toggle ?? 'fn'}</Keys>}
        label={hold ? `hold ${hold}` : toggle ? `press ${toggle}` : 'try it'}
        info="say something, then let go. it works in any app the same way."
        data-testid="setup-flow"
        labelTestId="setup-flow-try"
      >
        <TextArea
          aria-label="try flow here"
          placeholder={live || 'say something'}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoFocus
          rows={2}
          resizable={false}
          data-testid="setup-flow-try-box"
        />
      </SetupMoment>
    );

  return (
    <SetupMoment
      icon="check"
      label="flow"
      state="done"
      info={heard ? `flow heard you: “${heard}”.` : undefined}
      data-testid="setup-flow"
      labelTestId="setup-flow-done"
    />
  );
}
