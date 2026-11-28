import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Keys,
  ModelRequirement,
  SetupAsk,
  SetupStep,
  Text,
  TextArea,
  type ModelRequirementState,
} from '@qrtz/ui';
import {
  flowStep,
  heardSince,
  pushKeyLabel,
  setupModel,
  toggleKeyLabel,
  type FlowStep,
  type LivePermission,
  type SetupModel,
} from '@qrtz/core';
import { useQrtz, useSpeechSetup } from '@qrtz/core/react';

/** The consent the "set up flow" press gives (the same words as flow's page). */
export const FLOW_SETUP_NOTE =
  'the speech model downloads once from hugging face, is checked against the fingerprint built into qrtz, and stays on this mac.';

const REQUIREMENT: Record<SetupModel, ModelRequirementState | null> = {
  checking: null,
  missing: 'missing',
  downloading: 'downloading',
  ready: 'ready',
  error: 'error',
  unavailable: 'unavailable',
};

/**
 * QRT-384: flow's step in the first-run setup. The shell mounts it with flow's own client (`talk`, as flow's page
 * runs), so the speech model download and the dictation it watches go through flow's capabilities; the macOS
 * permissions stay with the shell, which passes their live state in and asks for them (`onAsk`).
 */
export function FlowSetup({
  n,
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
  const req = REQUIREMENT[model];
  // The model's line shows from the first press on (and whenever it's busy or failed), under the step's ask.
  const modelLine =
    req && step !== 'start' && step !== 'done' && model !== 'ready' ? (
      <ModelRequirement
        layout="row"
        name="speech model"
        purpose="turns what you say into text, on this mac"
        state={req}
        sizeBytes={speech?.latestBytes ?? (speech?.download.total || null)}
        {...(model === 'downloading' && speech
          ? {
              progress: {
                done: speech.download.done,
                total: speech.download.total,
                phase:
                  speech.download.state === 'idle' ||
                  speech.download.state === 'error'
                    ? ('downloading' as const)
                    : (speech.download.state as
                        | 'downloading'
                        | 'paused'
                        | 'checking'
                        | 'installing'),
              },
            }
          : {})}
        error={error ?? speech?.download.error ?? null}
        onDownload={() => void download()}
        onRetry={() => void download()}
        data-testid="setup-flow-model"
      />
    ) : null;

  return (
    <SetupStep
      n={n}
      title="flow"
      summary="talk instead of typing, in any app"
      state={step === 'done' ? 'done' : 'active'}
      data-testid="setup-flow"
    >
      {step === 'start' ? (
        <>
          <SetupAsk
            text="flow needs its speech model and your microphone to hear you."
            action={
              <Button
                variant="primary"
                onClick={start}
                data-testid="setup-flow-start"
              >
                set up flow
              </Button>
            }
          />
          <Text variant="caption" muted data-testid="setup-flow-note">
            {FLOW_SETUP_NOTE}
          </Text>
        </>
      ) : null}
      {step === 'microphone' ? (
        <SetupAsk
          data-testid="setup-flow-mic"
          text={
            mic === 'denied'
              ? 'the microphone is off for qrtz: switch it on in system settings, and flow can hear you.'
              : 'flow listens only while you hold the key: allow the microphone.'
          }
          waiting={
            waitingFor === 'microphone' && mic !== 'denied'
              ? 'waiting for macos…'
              : null
          }
          action={
            <Button
              variant="primary"
              icon={mic === 'denied' ? 'open' : 'mic'}
              onClick={() => onAsk('microphone')}
              data-testid="setup-flow-mic-allow"
            >
              {mic === 'denied'
                ? 'open microphone settings'
                : 'allow microphone'}
            </Button>
          }
        />
      ) : null}
      {step === 'accessibility' ? (
        <SetupAsk
          data-testid="setup-flow-ax"
          text="flow types what you say where your cursor is: switch qrtz on under accessibility (snap uses the same switch)."
          waiting={
            waitingFor === 'accessibility'
              ? 'switch qrtz on in system settings; this moves on by itself'
              : null
          }
          action={
            <Button
              variant="primary"
              icon="open"
              onClick={() => onAsk('accessibility')}
              data-testid="setup-flow-ax-allow"
            >
              open accessibility settings
            </Button>
          }
        />
      ) : null}
      {step === 'model' ? (
        <Text muted data-testid="setup-flow-model-wait">
          all set on your side. flow can listen as soon as its speech model is
          here; you can go on to snap meanwhile.
        </Text>
      ) : null}
      {modelLine}
      {step === 'try' ? (
        <>
          <Text data-testid="setup-flow-try">
            {hold ? (
              <>
                try it: hold <Keys>{hold}</Keys>, say something, and let go.
              </>
            ) : toggle ? (
              <>
                try it: press <Keys>{toggle}</Keys>, say something, and press it
                again.
              </>
            ) : (
              'try it: set a talk key in flow’s settings, then say something.'
            )}
          </Text>
          <TextArea
            aria-label="try flow here"
            placeholder={live || 'your words land here'}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoFocus
            rows={2}
            data-testid="setup-flow-try-box"
          />
        </>
      ) : null}
      {step === 'done' ? (
        <Text muted data-testid="setup-flow-done">
          flow heard you: “{heard}”. it works in any app the same way.
        </Text>
      ) : null}
    </SetupStep>
  );
}
