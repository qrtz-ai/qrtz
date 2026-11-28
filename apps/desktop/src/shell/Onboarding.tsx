import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Callout,
  OnboardingFrame,
  PermissionSetupList,
  PermissionSetupRow,
  Stack,
  Text,
  type IconName,
  type PermissionSetupState,
} from '@qrtz/ui';
import {
  createClient,
  finishLabel,
  isHiddenExperiment,
  isModuleOn,
  loadConfig,
  type FlowStep,
  type SnapStep,
  type CalendarAccess,
  type ModuleId,
  type OsPermission,
  type PermissionsStatus,
  type SettingsPane,
} from '@qrtz/core';
import { QrtzClientProvider, useQrtz, useQrtzEvent } from '@qrtz/core/react';
import { FlowSetup } from '@qrtz/feature-talk/setup';
import { SnapSetup } from '@qrtz/feature-snap/setup';
import { noTransport, shellClient } from './shellClient';

/**
 * ADR 0184: the permissions qrtz can read and ask for up front, in the order the onboarding lists them. A row with
 * `only` is listed only while that app is installed (ADR 0184 amendment: system audio only with nano installed;
 * nano installed later asks for it the first time it records, or here when the onboarding is reopened).
 */
export const ONBOARDING_PERMISSIONS: readonly {
  id: OsPermission;
  pane: SettingsPane;
  icon: IconName;
  label: string;
  reason: string;
  only?: ModuleId;
}[] = [
  {
    id: 'microphone',
    pane: 'microphone',
    icon: 'mic',
    label: 'microphone',
    reason: 'flow hears you while you hold the key',
  },
  {
    id: 'screen-recording',
    pane: 'screen-recording',
    icon: 'screen-recording',
    label: 'system audio',
    reason: 'nano records the other side of a call',
    only: 'nano',
  },
  {
    id: 'accessibility',
    pane: 'accessibility',
    icon: 'accessibility',
    label: 'accessibility',
    reason: 'flow types where your cursor is; snap moves your windows',
  },
];

/** A grant a running qrtz only sees after a relaunch (macOS reads screen recording once per process). */
const RESTART_AFTER_GRANT: readonly OsPermission[] = ['screen-recording'];
/** How long qrtz keeps re-reading after an ask (then the window-focus re-read takes over). */
const WATCH_MS = 120_000;

/**
 * The rows to list for this config (the host's `modules.<id>.installed`, ADR 0169). Before config is read
 * (`null`), only the rows every install needs: a nano-only row never flashes in and out.
 */
export function onboardingPermissions(cfg: unknown) {
  const c = cfg == null ? null : loadConfig(cfg);
  // QRT-375: a hidden experimental app (nano) lists nothing.
  return ONBOARDING_PERMISSIONS.filter(
    (d) =>
      !d.only ||
      (!!c &&
        !isHiddenExperiment(c, d.only) &&
        (c.modules?.[d.only]?.installed ?? false)),
  );
}

/**
 * ADR 0217: nano's optional Apple Calendar row, listed only while nano is installed. It is not an OS permission
 * qrtz needs (nothing waits on it, so it never counts toward "open qrtz"), and its allow is nano's connect.
 */
export function showCalendarRow(cfg: unknown) {
  if (cfg == null) return false;
  const c = loadConfig(cfg);
  return (
    !isHiddenExperiment(c, 'nano') && (c.modules?.nano?.installed ?? false)
  );
}

/** The calendar row's state from the calendar access state (ADR 0217 H1: the shell sees nothing more). */
export function calendarSetupState(
  st: CalendarAccess | null,
): PermissionSetupState {
  if (!st) return 'checking';
  if (st.access === 'granted') return 'granted';
  if (st.access === 'unsupported') return 'not-needed';
  return 'not-granted';
}

/** One row's state from the live status and whether the user has asked for it yet. */
export function setupState(
  st: string | undefined,
  id: OsPermission,
  asked: boolean,
): PermissionSetupState {
  if (st === 'granted') return 'granted';
  if (st === 'unsupported') return 'not-needed';
  if (st === 'denied' || st === 'not-determined')
    return asked && RESTART_AFTER_GRANT.includes(id)
      ? 'needs-restart'
      : 'not-granted';
  return 'checking';
}

/** Which of flow's and snap's permissions the setup asks for itself (nano's rows stay in their own list). */
type SetupPermission = 'microphone' | 'accessibility';

/**
 * The first-run setup (ADR 0184, QRT-384; shell-owned, sub apps unmounted): one screen, two steps. flow: one press
 * downloads the speech model in the background and asks for the microphone, then accessibility, then "hold fn and
 * say something". snap: "press ⌥⌘ left to snap this window". Each permission is asked when its step needs it, with
 * one sentence on why; grants are read live (events, a 1 s re-read after an ask, window focus) and the step moves
 * on by itself. The steps run under flow's and snap's own clients, as their pages do; the permissions stay with the
 * shell. "finish later" / "open qrtz" finishes it (`onboarding:finish`); qrtz settings › permissions reopens it.
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const client = useMemo(shellClient, []);
  return (
    <QrtzClientProvider client={client}>
      <Steps onDone={onDone} />
    </QrtzClientProvider>
  );
}

/** A module step's own client (its view's identity and capabilities), as SubAppHost gives its view. */
const moduleClient = (id: 'talk' | 'snap') =>
  createClient(window.qrtzTransport ?? noTransport, id);

function Steps({ onDone }: { onDone: () => void }) {
  const qrtz = useQrtz();
  const talkClient = useMemo(() => moduleClient('talk'), []);
  const snapClient = useMemo(() => moduleClient('snap'), []);
  const [perms, setPerms] = useState<PermissionsStatus | null>(null);
  const [asked, setAsked] = useState<{ p: OsPermission[]; at: number }>({
    p: [],
    at: 0,
  });
  const [error, setError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const live = useQrtzEvent('permissions:changed');
  // Which apps are installed and on decides the steps and rows, live as the host syncs qrtz.lock.
  const [cfg, setCfg] = useState<Record<string, unknown> | null>(null);
  const liveCfg = useQrtzEvent('config:changed');
  const fail = (e: Error) => setError(e.message);
  const [cal, setCal] = useState<CalendarAccess | null>(null);
  const calShown = showCalendarRow(cfg);
  const [flow, setFlow] = useState<FlowStep>('start');
  const [snap, setSnap] = useState<SnapStep>('try');
  const [snapNow, setSnapNow] = useState(false);

  const read = useCallback(
    () => void qrtz.invoke('permissions:get').then(setPerms, fail),
    [qrtz],
  );
  useEffect(() => {
    read();
    // Granted in System Settings while qrtz was in the background: re-read when the window regains focus.
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read]);
  useEffect(() => {
    if (live) setPerms(live);
  }, [live]);
  useEffect(() => {
    void qrtz.invoke('config:get').then(setCfg, fail);
  }, [qrtz]);
  useEffect(() => {
    if (liveCfg) setCfg(liveCfg);
  }, [liveCfg]);
  // Reads only (calendar:access never prompts); the ask is the row's allow. ADR 0217 H1: the shell holds no
  // calendar.read, so it reads the access state alone, again when the window regains focus (System Settings).
  const readCal = useCallback(() => {
    if (calShown)
      void qrtz.invoke('calendar:access').then(setCal, () => setCal(null));
  }, [qrtz, calShown]);
  useEffect(() => {
    readCal();
    window.addEventListener('focus', readCal);
    return () => window.removeEventListener('focus', readCal);
  }, [readCal]);
  const connectCalendar = () => {
    setError(null);
    void qrtz.invoke('calendar:connect').then(setCal, fail);
  };
  const calState = calendarSetupState(cal);
  const shown = onboardingPermissions(cfg);
  // After an ask, re-read every second until the grant shows (System Settings may still be in front).
  const watching = asked.p.some(
    (p) => shown.some((d) => d.id === p) && perms?.[p] !== 'granted',
  );
  useEffect(() => {
    if (!watching) return;
    const id = setInterval(() => {
      if (Date.now() - asked.at > WATCH_MS) clearInterval(id);
      else read();
    }, 1000);
    return () => clearInterval(id);
  }, [watching, asked.at, read]);

  const markAsked = (p: OsPermission) =>
    setAsked((a) => ({ p: [...new Set([...a.p, p])], at: Date.now() }));
  const allow = (p: OsPermission) => {
    setError(null);
    markAsked(p);
    void qrtz
      .invoke('permissions:request', { permission: p })
      .then(setPerms, fail);
  };
  const open = (p: OsPermission, pane: SettingsPane) => {
    setError(null);
    markAsked(p);
    void qrtz
      .invoke('permissions:open-settings', { pane })
      .then(() => read(), fail);
  };
  // flow's and snap's asks: macOS's own prompt, or System Settings at the pane once macOS won't ask again.
  const ask = (p: SetupPermission) =>
    askAction(p, perms?.[p]) === 'open' ? open(p, p) : allow(p);
  const waitingFor = (p: SetupPermission) =>
    asked.p.includes(p) &&
    perms?.[p] !== 'granted' &&
    Date.now() - asked.at <= WATCH_MS;
  const restart = () =>
    void qrtz.invoke('app:restart').then(() => undefined, fail);
  const finish = () => {
    setError(null);
    setFinishing(true);
    void qrtz.invoke('onboarding:finish').then(onDone, (e: Error) => {
      setFinishing(false);
      fail(e);
    });
  };

  const c = cfg == null ? null : loadConfig(cfg);
  const flowOn = !!c && isModuleOn(c, 'echo');
  const snapOn = !!c && isModuleOn(c, 'snap');
  // nano's rows (dev builds with nano installed): system audio and the optional calendar, as before.
  const nanoRows = shown
    .filter((d) => d.id !== 'microphone' && d.id !== 'accessibility')
    .map((d) => ({
      ...d,
      state: setupState(perms?.[d.id], d.id, asked.p.includes(d.id)),
    }));
  const through = finishLabel(flowOn ? flow : 'off', snapOn ? snap : 'off');

  return (
    <OnboardingFrame title="set up qrtz" data-testid="onboarding">
      <Text muted data-testid="onboarding-intro">
        two quick steps. skip either one and finish later in qrtz settings ›
        permissions.
      </Text>
      {error ? (
        <Callout tone="danger" title={error} data-testid="onboarding-error" />
      ) : null}
      {c == null ? null : (
        <>
          <QrtzClientProvider client={talkClient}>
            <FlowSetup
              n={1}
              on={flowOn}
              pushKey={c.talk.pushKey}
              toggleHotkey={c.talk.toggleHotkey}
              mic={perms?.microphone}
              ax={perms?.accessibility}
              waitingFor={
                waitingFor('microphone')
                  ? 'microphone'
                  : waitingFor('accessibility')
                    ? 'accessibility'
                    : null
              }
              onAsk={ask}
              onStep={setFlow}
            />
          </QrtzClientProvider>
          <QrtzClientProvider client={snapClient}>
            <SnapSetup
              n={flowOn ? 2 : 1}
              on={snapOn}
              ax={perms?.accessibility}
              waiting={waitingFor('accessibility')}
              later={
                flowOn &&
                !snapNow &&
                (flow === 'start' ||
                  flow === 'microphone' ||
                  flow === 'accessibility')
              }
              onNow={() => setSnapNow(true)}
              onAskAccessibility={() => ask('accessibility')}
              onStep={setSnap}
            />
          </QrtzClientProvider>
        </>
      )}
      {nanoRows.length || calShown ? (
        <PermissionSetupList aria-label="nano permissions">
          {nanoRows.map((r) => (
            <PermissionSetupRow
              key={r.id}
              id={r.id}
              icon={r.icon}
              label={r.label}
              reason={r.reason}
              state={r.state}
              {...(r.state === 'not-granted'
                ? { onAllow: () => allow(r.id) }
                : {})}
              {...(r.state === 'not-granted' || r.state === 'needs-restart'
                ? { onOpenSettings: () => open(r.id, r.pane) }
                : {})}
              {...(r.state === 'needs-restart' ? { onRestart: restart } : {})}
            />
          ))}
          {calShown ? (
            <PermissionSetupRow
              id="calendar"
              icon="calendar"
              label="calendar (optional)"
              reason={
                cal?.access === 'denied'
                  ? 'turned off: allow qrtz in system settings › privacy › calendars'
                  : "nano names notes after your meetings and lists what's next; read only, never leaves your mac"
              }
              state={calState}
              {...(calState === 'not-granted' && cal?.access !== 'denied'
                ? { onAllow: connectCalendar }
                : {})}
            />
          ) : null}
        </PermissionSetupList>
      ) : null}
      <Stack dir="row" justify="end" gap={2}>
        {/* Hidden until config is read: the steps (and so the label) depend on it. */}
        {cfg == null ? null : (
          <Button
            variant={through === 'open qrtz' ? 'primary' : 'secondary'}
            onClick={finish}
            disabled={finishing}
            data-testid="onboarding-continue"
          >
            {through}
          </Button>
        )}
      </Stack>
    </OnboardingFrame>
  );
}

/**
 * How a step asks for a permission: macOS's own prompt (`request`: the microphone sheet, or accessibility's prompt
 * plus its System Settings pane), or System Settings at the pane (`open`) once the microphone was refused (macOS
 * never asks twice).
 */
export function askAction(
  p: SetupPermission,
  live: string | undefined,
): 'request' | 'open' {
  return p === 'microphone' && live === 'denied' ? 'open' : 'request';
}
