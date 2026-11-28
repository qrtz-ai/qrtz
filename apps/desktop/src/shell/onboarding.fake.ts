import type { QrtzTransport } from '@qrtz/core';

type Perms = Record<string, string>;

/** A fake host for the onboarding tests: config, permissions and the calls it saw. */
export function fakeHost(
  opts: {
    done?: boolean;
    perms?: Perms;
    nanoInstalled?: boolean;
    /** QRT-384: flow's speech model is already on this mac (default: missing, a fresh install). */
    speechInstalled?: boolean;
    /** QRT-384: config overrides (flow's push key, modules switched off). */
    config?: Record<string, unknown>;
  } = {},
) {
  const state = {
    done: opts.done ?? false,
    /** The host's `modules.nano.installed` (ADR 0169; default installed, like a config the host never synced). */
    nanoInstalled: opts.nanoInstalled ?? true,
    perms: {
      microphone: 'not-determined',
      'screen-recording': 'not-determined',
      accessibility: 'denied',
      ...opts.perms,
    } as Perms,
    calls: [] as { channel: string; payload: unknown; subApp: string }[],
    speech: {
      configured: true,
      installed: opts.speechInstalled ? '1.0.0' : null,
      bytes: 0,
      latest: '1.0.0',
      latestBytes: 412_000_000,
      waiting: null,
      listExpired: false,
      download: { state: 'idle', done: 0, total: 0 },
    } as Record<string, unknown> & { download: Record<string, unknown> },
    snapRunning: true,
    listeners: new Map<string, Set<(p: unknown) => void>>(),
    /** What the next permissions:request grants (default: the asked one). */
    grantOnRequest: true,
  };
  const data = (channel: string, payload: unknown): unknown => {
    switch (channel) {
      case 'config:get':
        return {
          onboarding: { done: state.done },
          // QRT-375: nano rows need a dev build (?dev=1) with experimental apps on.
          app: { experimentalApps: true },
          modules: { nano: { installed: state.nanoInstalled } },
          ...opts.config,
        };
      case 'permissions:get':
        return { ...state.perms };
      case 'permissions:request': {
        const p = (payload as { permission: string }).permission;
        if (state.grantOnRequest) state.perms[p] = 'granted';
        return { ...state.perms };
      }
      case 'permissions:open-settings':
        return {
          opened: true,
          restart: (payload as { pane: string }).pane === 'screen-recording',
        };
      case 'app:restart':
        return { restarting: true };
      case 'speech:status':
        return state.speech;
      case 'speech:download':
        state.speech = {
          ...state.speech,
          download: { state: 'downloading', done: 0, total: 412_000_000 },
        };
        return state.speech;
      case 'snap:status':
        return {
          running: state.snapRunning,
          axTrusted: state.perms.accessibility === 'granted',
          registered: { leftHalf: 'alt+cmd+left' },
          refused: {},
        };
      case 'onboarding:finish':
        state.done = true;
        return { done: true };
      default:
        throw new Error(`unexpected ${channel}`);
    }
  };
  const transport: QrtzTransport = {
    invoke: async (e) => {
      state.calls.push({
        channel: e.channel,
        payload: e.payload,
        subApp: e.subApp,
      });
      try {
        return { ok: true, id: e.id, data: data(e.channel, e.payload) };
      } catch (err) {
        return {
          ok: false,
          id: e.id,
          error: {
            name: 'AppError',
            code: 'E_INTERNAL',
            message: (err as Error).message,
            retryable: false,
          },
        };
      }
    },
    on: (_sub, event, cb) => {
      let s = state.listeners.get(event);
      if (!s) state.listeners.set(event, (s = new Set()));
      s.add(cb);
      return () => s.delete(cb);
    },
  };
  const emit = (event: string, payload: unknown) => {
    for (const cb of state.listeners.get(event) ?? []) cb(payload);
  };
  const seen = (ch: string) => state.calls.filter((c) => c.channel === ch);
  return { state, transport, emit, seen };
}
