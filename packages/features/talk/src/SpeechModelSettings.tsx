import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Callout,
  Progress,
  Select,
  SettingRow,
  SettingsSection,
  formatBytes,
} from '@qrtz/ui';
import type { SpeechModelChoice, UltraModelState } from '@qrtz/core';
import { useQrtz } from '@qrtz/core/react';

/** How often the row re-reads Ultra's state while its download runs. */
const POLL_MS = 1000;

/** What the row says under the picker (lowercase, brand rule). */
export function speechModelNote(
  choice: SpeechModelChoice,
  m: UltraModelState | null,
): string {
  const size = formatBytes(m?.sizeBytes ?? 0);
  if (choice === 'standard')
    return m?.state === 'installed'
      ? 'flow uses parakeet v2. parakeet ultra is downloaded, so switching back is instant.'
      : `flow uses parakeet v2, which made the fewest mistakes in our tests. parakeet ultra downloads (${size}) only if you pick it.`;
  if (!m) return '';
  switch (m.state) {
    case 'installed':
      return 'flow uses parakeet ultra. it was faster in our tests but made a few more mistakes than parakeet v2.';
    case 'downloading':
      return `downloading parakeet ultra: ${formatBytes(m.done)} of ${formatBytes(m.total || m.sizeBytes)}. flow keeps using parakeet v2 until it's done.`;
    case 'failed':
      return '';
    default:
      return `parakeet ultra isn't downloaded yet (${size}). flow keeps using parakeet v2.`;
  }
}

/** QRT-399: why an Ultra download failed, in words (the host sends a code: `talk:ultra-model` `error`). */
export function ultraFailureReason(code: string | null | undefined): string {
  switch (code) {
    case 'network':
      return "couldn't reach the download server. check your connection";
    case 'checksum':
      return "a downloaded file didn't match what we expected, so it wasn't used";
    case 'busy':
      return 'another model download was still running';
    case 'paused':
      return 'the download was stopped before it finished';
    default:
      return 'something went wrong';
  }
}

/**
 * QRT-388: flow's speech model. Parakeet v2 is the default; Parakeet Ultra is opt-in. Picking it starts its verified
 * download (size and progress here) and flow switches once it is on disk; picking v2 switches back at once and keeps
 * the download; delete frees the space. The pick is written by the host (`talk:ultra-model-use`), not by
 * `module:set-settings`, so the download and the setting can't disagree.
 */
export function SpeechModelSettings({
  value,
}: {
  /** `talk.speechModel` as the settings page read it. */
  value: SpeechModelChoice | undefined;
}) {
  const qrtz = useQrtz();
  const [choice, setChoice] = useState<SpeechModelChoice>(value ?? 'standard');
  const [model, setModel] = useState<UltraModelState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setChoice(value ?? 'standard'), [value]);

  const refresh = useCallback(
    () =>
      qrtz.invoke('talk:ultra-model').then(
        (m) => setModel(m),
        (e: Error) => setError(e.message),
      ),
    [qrtz],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (model?.state !== 'downloading') return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [model?.state, refresh]);

  const pick = (next: SpeechModelChoice) => {
    setChoice(next);
    setError(null);
    return qrtz
      .invoke('talk:ultra-model-use', { ultra: next === 'ultra' })
      .then(
        (m) => setModel(m),
        (e: Error) => {
          setError(e.message);
          setChoice(choice);
        },
      );
  };
  const remove = () => {
    setBusy(true);
    setError(null);
    return qrtz
      .invoke('talk:ultra-model-delete')
      .then(
        (m) => {
          setModel(m);
          setChoice('standard');
        },
        (e: Error) => setError(e.message),
      )
      .finally(() => setBusy(false));
  };

  const size = formatBytes(model?.sizeBytes ?? 0);
  const downloading = model?.state === 'downloading';
  const failed = choice === 'ultra' && model?.state === 'failed';
  // QRT-391: ultra is picked but not on disk (e.g. qrtz quit mid-download). Re-picking the same option fires no
  // change, so the row offers the download itself.
  const missing = choice === 'ultra' && model?.state === 'not_installed';
  return (
    <SettingsSection title="speech model" data-testid="talk-settings-model">
      <SettingRow
        label="transcribe with"
        description={speechModelNote(choice, model)}
        descriptionTestId="talk-speech-model-note"
        descriptionRole="status"
      >
        <Select
          value={choice}
          onChange={(e) => void pick(e.target.value as SpeechModelChoice)}
          data-testid="talk-speech-model"
        >
          <option value="standard">parakeet v2</option>
          <option value="ultra">parakeet ultra · {size}</option>
        </Select>
      </SettingRow>
      {downloading ? (
        <Progress
          value={model.total > 0 ? model.done / model.total : 0}
          label="parakeet ultra download"
          data-testid="talk-ultra-progress"
        />
      ) : null}
      {failed ? (
        <Callout
          tone="danger"
          title={`parakeet ultra didn't download: ${ultraFailureReason(model.error)}. flow keeps using parakeet v2.`}
          data-testid="talk-ultra-failed"
          action={
            <Button
              size="sm"
              onClick={() => void pick('ultra')}
              data-testid="talk-ultra-retry"
            >
              try again
            </Button>
          }
        />
      ) : null}
      {missing ? (
        <SettingRow
          as="div"
          description={`download parakeet ultra (${size}) to switch flow to it.`}
        >
          <Button
            size="sm"
            onClick={() => void pick('ultra')}
            data-testid="talk-ultra-download"
          >
            download parakeet ultra
          </Button>
        </SettingRow>
      ) : null}
      {error ? (
        <Callout tone="danger" title={error} data-testid="talk-ultra-error" />
      ) : null}
      {model && (model.state === 'installed' || downloading) ? (
        <SettingRow
          as="div"
          description={
            downloading
              ? 'stop the download and remove what came so far.'
              : `parakeet ultra takes ${size} on this mac.`
          }
        >
          <Button
            size="sm"
            loading={busy}
            onClick={() => void remove()}
            data-testid="talk-ultra-delete"
          >
            {downloading ? 'cancel download' : 'delete parakeet ultra'}
          </Button>
        </SettingRow>
      ) : null}
    </SettingsSection>
  );
}
