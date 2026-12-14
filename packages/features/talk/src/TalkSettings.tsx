import { Callout, Select, SettingRow, SettingsSection, Switch } from '@qrtz/ui';
import { useModuleSettings } from '@qrtz/core/react';
import { ShortcutRecorder } from './ShortcutRecorder';
import { PillDevOpts } from './PillDevOpts';
import { SpeechModelSettings } from './SpeechModelSettings';

/** ADR 0146 M1.4: echo's own settings (the `talk` section, kept in echo's settings file), inside echo's view. */
export default function TalkSettings() {
  const { settings, patch, error } = useModuleSettings();
  const talk = (settings?.talk ?? {}) as {
    enabled?: boolean;
    pushKey?: string;
    blockGlobeKey?: boolean;
    toggleHotkey?: string;
    pasteLastHotkey?: string;
    warmMic?: boolean;
    autoCleanup?: boolean;
    autoInsert?: boolean;
    restoreClipboard?: boolean;
    showPill?: boolean;
    echoGate?: boolean;
    saveHistory?: boolean;
    pillMotion?: unknown;
    speechModel?: 'standard' | 'ultra';
  };
  const set = (p: Record<string, unknown>) => void patch('talk', p);
  const toggle = (
    label: string,
    testId: string,
    value: boolean | undefined,
    fallback: boolean,
    onChange: (v: boolean) => void,
  ) => (
    <SettingRow label={label}>
      <Switch
        label={label}
        checked={value ?? fallback}
        onChange={onChange}
        data-testid={testId}
      />
    </SettingRow>
  );
  if (!settings && !error) return null;
  return (
    <>
      {error ? (
        <Callout
          tone="danger"
          title={error}
          data-testid="talk-settings-error"
        />
      ) : null}
      <SettingsSection title="dictation" data-testid="talk-settings-dictation">
        {toggle('dictate in any app', 'talk-enabled', talk.enabled, true, (v) =>
          set({ enabled: v }),
        )}
        <SettingRow label="hold to dictate">
          <Select
            value={talk.pushKey ?? 'fn'}
            onChange={(e) => set({ pushKey: e.target.value })}
            data-testid="talk-push-key"
          >
            <option value="fn">fn</option>
            <option value="right-option">right ⌥</option>
            <option value="right-command">right ⌘</option>
            <option value="right-control">right ⌃</option>
            <option value="">off</option>
          </Select>
        </SettingRow>
        {(talk.pushKey ?? 'fn') === 'fn'
          ? toggle(
              'fn only for flow (no input switch or emoji)',
              'talk-block-globe',
              talk.blockGlobeKey,
              true,
              (v) => set({ blockGlobeKey: v }),
            )
          : null}
        <SettingRow label="toggle shortcut">
          <ShortcutRecorder
            value={talk.toggleHotkey}
            fallback="CommandOrControl+Shift+Space"
            onChange={(v) => set({ toggleHotkey: v })}
            data-testid="talk-toggle-hotkey"
          />
        </SettingRow>
        <SettingRow label="paste last dictation">
          <ShortcutRecorder
            label="paste last dictation"
            value={talk.pasteLastHotkey}
            fallback="Control+Command+V"
            onChange={(v) => set({ pasteLastHotkey: v })}
            data-testid="talk-paste-last-hotkey"
          />
        </SettingRow>
        {toggle('warm mic', 'talk-warm-mic', talk.warmMic, false, (v) =>
          set({ warmMic: v }),
        )}
        {toggle(
          'ignore the speakers',
          'talk-echo-gate',
          talk.echoGate,
          true,
          (v) => set({ echoGate: v }),
        )}
      </SettingsSection>
      <SpeechModelSettings value={talk.speechModel} />
      <SettingsSection title="text" data-testid="talk-settings-text">
        {toggle(
          'clean up text',
          'talk-auto-cleanup',
          talk.autoCleanup,
          true,
          (v) => set({ autoCleanup: v }),
        )}
        {toggle(
          'insert into app',
          'talk-auto-insert',
          talk.autoInsert,
          true,
          (v) => set({ autoInsert: v }),
        )}
        {toggle(
          'restore clipboard',
          'talk-restore-clipboard',
          talk.restoreClipboard,
          true,
          (v) => set({ restoreClipboard: v }),
        )}
        {toggle('floating pill', 'talk-show-pill', talk.showPill, true, (v) =>
          set({ showPill: v }),
        )}
        {toggle(
          'keep history',
          'talk-save-history',
          talk.saveHistory,
          true,
          (v) => set({ saveHistory: v }),
        )}
      </SettingsSection>
      {/* Dev builds only: a release `vite build` sets DEV false and drops the sliders. */}
      {import.meta.env.DEV ? (
        <PillDevOpts
          value={talk.pillMotion}
          onCommit={(m) => set({ pillMotion: m })}
        />
      ) : null}
    </>
  );
}
