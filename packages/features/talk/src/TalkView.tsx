import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  DictionaryTerm,
  EmptyState,
  Input,
  Page,
  PlainList,
  SettingsSection,
  SettingRow,
  Stack,
  TalkHistoryRow,
  TermList,
  Text,
  TextArea,
  useToast,
  useUserError,
  ErrorCallout,
  SpeechRequired,
  ModuleSettingsModal,
} from '@qrtz/ui';
import type { DictionaryEntry, TalkEntry } from '@qrtz/core';
import {
  useQrtz,
  useQrtzEvent,
  useSpeechSetup,
  useSubAppRoute,
} from '@qrtz/core/react';
import {
  SETTINGS_PATH,
  isModuleOn,
  isOnBundledFallback,
  loadConfig,
  type Config,
} from '@qrtz/core';
import {
  entryMeta,
  importSummary,
  importTerms,
  matchesSearch,
  dictateWith,
  parseTerm,
  startHint,
  statsLine,
  teachFix,
  todayStats,
} from './format';
import TalkSettings from './TalkSettings';
import { SnippetsSection, type Snippet } from './Snippets';

const CONSENT_NOTE =
  'parakeet downloads once from hugging face, is checked against the fingerprint built into qrtz, and stays on this mac.';

/**
 * ADR 0174: echo ships in qrtz.app, so its view is always in the sidebar. It's switched on and off on the apps page
 * (packages:set-enabled), not here. ADR 0175: while echo is on and Parakeet is configured but not installed, the page
 * offers the download in place (SpeechRequired, with the consent note).
 */
function useEcho() {
  const qrtz = useQrtz();
  const changed = useQrtzEvent('config:changed');
  const [cfg, setCfg] = useState<Config | null>(null);
  useEffect(() => {
    if (changed) setCfg(loadConfig(changed));
  }, [changed]);
  useEffect(() => {
    void qrtz.invoke('config:get').then(
      (c) => setCfg(loadConfig(c)),
      () => {},
    );
  }, [qrtz]);
  const err = useUserError();
  const fail = err.fail('change flow');
  // The host reports echo is running the copy inside qrtz.app (its store version couldn't start). Stub: the
  // host doesn't write `modules.echo.bundledFallback` yet, so this stays hidden until the self-update work does.
  const notice =
    cfg && isOnBundledFallback(cfg, 'echo') ? (
      <Text variant="caption" muted data-testid="echo-bundled-notice">
        flow is using the copy built into qrtz: its update couldn't start
      </Text>
    ) : null;
  return {
    notice,
    on: !!cfg && isModuleOn(cfg, 'echo'),
    loaded: !!cfg,
    error: (
      <ErrorCallout
        error={err.error}
        onDismiss={err.clear}
        data-testid="echo-error"
      />
    ),
    snippets: (cfg?.talk.snippets ?? []) as Snippet[],
    // QRT-404: your own hold key and toggle shortcut, for the "how to start" words.
    keys: {
      pushKey: cfg?.talk.pushKey,
      toggleHotkey: cfg?.talk.toggleHotkey,
    },
    // QRT-426: the whole list goes to the host's own channel (flow's view can't write config).
    saveSnippets: (next: Snippet[]) =>
      void qrtz
        .invoke('talk:set-snippets', { snippets: next })
        .then(
          (saved) =>
            setCfg((c) =>
              c
                ? loadConfig({ ...c, talk: { ...c.talk, snippets: saved } })
                : c,
            ),
          err.fail('save the snippets'),
        ),
    download: () =>
      void qrtz.invoke('speech:download', { extensions: ['echo'] }).catch(fail),
    cancel: () =>
      void qrtz.invoke('speech:pause', { extensions: ['echo'] }).catch(fail),
  };
}

export default function TalkView() {
  const echo = useEcho();
  if (echo.loaded && !echo.on)
    return (
      <Page data-testid="talk-off">
        <SettingRow
          description={`flow is off: turn it on in apps to ${dictateWith(echo.keys)}`}
        />
        {echo.notice}
      </Page>
    );
  return (
    <TalkOn
      keys={echo.keys}
      snippets={echo.snippets}
      onSaveSnippets={echo.saveSnippets}
      error={echo.error}
      notice={echo.notice}
      onDownload={echo.download}
      onCancel={echo.cancel}
    />
  );
}

function TalkOn({
  keys,
  snippets,
  onSaveSnippets,
  error: echoError,
  notice,
  onDownload,
  onCancel,
}: {
  keys: { pushKey?: string; toggleHotkey?: string };
  snippets: Snippet[];
  onSaveSnippets: (next: Snippet[]) => void;
  error: ReactNode;
  notice: ReactNode;
  onDownload: () => void;
  onCancel: () => void;
}) {
  // ADR 0146 M1.4: this module's own settings open here, not in the global settings.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // ADR 0161: the module manager's "settings" opens this view at `settings`.
  const route = useSubAppRoute();
  useEffect(() => {
    if (route.path === SETTINGS_PATH) setSettingsOpen(true);
  }, [route.path]);
  const closeSettings = () => {
    setSettingsOpen(false);
    if (route.path === SETTINGS_PATH) route.navigate('', { replace: true });
  };
  const qrtz = useQrtz();
  const speechSetup = useSpeechSetup({ check: false, extensions: ['echo'] });
  const toast = useToast();
  const { error, fail: failed, clear } = useUserError();
  const changed = useQrtzEvent('talk:history-changed');
  const [history, setHistory] = useState<TalkEntry[]>([]);
  const [dict, setDict] = useState<DictionaryEntry[]>([]);
  // QRT-452: every dictionary write sends the whole list, so nothing writes until the list has loaded: an add after
  // a failed (or unfinished) load would otherwise replace every saved word with just the new one.
  const [dictLoaded, setDictLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  // QRT-405: paste a whole list (from another dictation app, or a notes file) instead of one word at a time.
  const [importing, setImporting] = useState(false);
  const [pasted, setPasted] = useState('');
  const preview = pasted.trim() ? importTerms(pasted, dict) : null;
  const applyImport = () => {
    if (!dictLoaded || !preview || (!preview.added && !preview.updated)) return;
    const n = preview.added + preview.updated;
    void qrtz
      .invoke('talk:set-dictionary', { entries: preview.entries })
      .then((saved) => {
        setDict(saved);
        setPasted('');
        setImporting(false);
        toast(
          `added ${n} ${n === 1 ? 'word' : 'words'} to the dictionary`,
          'success',
        );
      }, failed('import those words'));
  };
  // QRT-394: search the history, and today's words / speed / time saved over it.
  const [query, setQuery] = useState('');
  const shown = history.filter((e) => matchesSearch(e, query));
  const today = todayStats(history);
  // QRT-428: fix a misheard word in one dictation; flow learns the spelling for every dictation after it.
  const [fixing, setFixing] = useState<{
    id: string;
    heard: string;
    written: string;
  } | null>(null);
  const startFix = (e: TalkEntry) => {
    // A word selected in that dictation fills "heard" in.
    const sel = window.getSelection?.()?.toString().trim() ?? '';
    const heard = sel && sel.length <= 80 && e.text.includes(sel) ? sel : '';
    setFixing({ id: e.id, heard, written: '' });
  };
  const fixEntry = fixing ? history.find((e) => e.id === fixing.id) : undefined;
  const fixResult =
    fixing && fixEntry
      ? teachFix(fixEntry.text, fixing.heard, fixing.written, dict)
      : null;
  const fixReady = dictLoaded && !!fixResult && !('reason' in fixResult);
  const applyFix = () => {
    if (!fixReady || !fixing || !fixResult || 'reason' in fixResult) return;
    const written = fixing.written.trim().replace(/\s+/g, ' ');
    const done = () => {
      setFixing(null);
      toast(`flow will write "${written}" from now on`, 'success');
    };
    if (fixResult.known) return done();
    void qrtz
      .invoke('talk:set-dictionary', { entries: fixResult.entries })
      .then((saved) => {
        setDict(saved);
        done();
      }, failed('teach flow that word'));
  };

  useEffect(() => {
    void qrtz.invoke('talk:dictionary').then((d) => {
      setDict(d);
      setDictLoaded(true);
    }, failed('load the dictionary'));
  }, [qrtz]);
  // QRT-457: a failed load used to be swallowed, and the empty list then read "nothing dictated yet", as if every
  // dictation were gone. Now it says so; a later load that works clears that message.
  const [historyFailed, setHistoryFailed] = useState(false);
  const historyFailedNow = useRef(false);
  // QRT-460: "try again" on that empty state loads it once more.
  const [historyTry, setHistoryTry] = useState(0);
  useEffect(() => {
    let live = true;
    void qrtz.invoke('talk:history').then(
      (h) => {
        if (!live) return;
        setHistory(h);
        if (historyFailedNow.current) {
          historyFailedNow.current = false;
          setHistoryFailed(false);
          clear();
        }
      },
      (e: unknown) => {
        if (!live) return;
        historyFailedNow.current = true;
        setHistoryFailed(true);
        failed('load history')(e);
      },
    );
    return () => {
      live = false;
    };
    // `failed` and `clear` are stable (useCallback in useUserError).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrtz, changed, historyTry]);

  const saveDict = (next: DictionaryEntry[]) => {
    if (!dictLoaded) return;
    void qrtz
      .invoke('talk:set-dictionary', { entries: next })
      .then(setDict, failed('save the dictionary'));
  };
  const addTerm = () => {
    const t = parseTerm(draft);
    if (!t || !dictLoaded) return;
    setDraft('');
    saveDict([...dict, t]);
  };

  // QRT-464: the first miss, with nothing listed, says so once in the empty state (the reason, and try again).
  // The callout would repeat "couldn't load history". It comes back if try again fails, or a reload fails while
  // rows are already on screen.
  const initialHistoryMiss =
    history.length === 0 &&
    historyTry === 0 &&
    error?.title === "couldn't load history";

  const optsModal = (
    <ModuleSettingsModal
      open={settingsOpen}
      module="flow"
      onClose={closeSettings}
      data-testid="talk-settings"
    >
      <TalkSettings />
    </ModuleSettingsModal>
  );
  return (
    <Page data-testid="talk">
      {echoError}
      {initialHistoryMiss ? null : (
        <ErrorCallout
          error={error}
          onDismiss={clear}
          data-testid="talk-error"
        />
      )}
      {optsModal}
      {notice}
      {/* ADR 0175: echo can't dictate without its speech model, so until it's here the page shows only the
          download (with the consent note) over the blurred page. */}
      <SpeechRequired
        app="flow"
        status={speechSetup.speech}
        note={CONSENT_NOTE}
        onDownload={onDownload}
        onCancel={onCancel}
        data-testid="echo-offer"
        testIds={{ download: 'echo-download', retry: 'echo-download' }}
      >
        <SettingsSection
          title="history"
          description={today ? statsLine(today) : startHint(keys)}
          data-testid="talk-history"
        >
          {history.length ? (
            <Input
              type="search"
              aria-label="search history"
              placeholder="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="talk-history-search"
            />
          ) : null}
          {history.length && !shown.length ? (
            <EmptyState title="no dictations match" />
          ) : null}
          {shown.length ? (
            <PlainList label="dictation history">
              {shown.map((e) => (
                <TalkHistoryRow
                  key={e.id}
                  text={e.text}
                  meta={entryMeta(e)}
                  {...(e.error ? { flag: e.error } : {})}
                  onCopy={() =>
                    void qrtz
                      .invoke('talk:copy', { id: e.id })
                      .then(
                        () => toast('copied', 'success'),
                        failed('copy that dictation'),
                      )
                  }
                  onDelete={() =>
                    void qrtz
                      .invoke('talk:delete-entry', { id: e.id })
                      .catch(failed('delete that dictation'))
                  }
                  onFix={() => startFix(e)}
                >
                  {fixing?.id === e.id ? (
                    <Stack
                      as="form"
                      gap={2}
                      onSubmit={applyFix}
                      data-testid="talk-fix"
                    >
                      <Stack dir="row" gap={2}>
                        <Input
                          aria-label="flow heard"
                          placeholder="flow heard"
                          value={fixing.heard}
                          maxLength={80}
                          onChange={(ev) =>
                            setFixing({ ...fixing, heard: ev.target.value })
                          }
                          data-testid="talk-fix-heard"
                        />
                        <Input
                          aria-label="you said"
                          placeholder="you said"
                          value={fixing.written}
                          maxLength={80}
                          autoFocus
                          onChange={(ev) =>
                            setFixing({ ...fixing, written: ev.target.value })
                          }
                          data-testid="talk-fix-written"
                        />
                      </Stack>
                      <Stack dir="row" gap={2} align="center" justify="between">
                        <Text
                          variant="caption"
                          muted
                          aria-live="polite"
                          data-testid="talk-fix-preview"
                        >
                          {fixResult && 'reason' in fixResult
                            ? fixResult.reason
                            : fixResult
                              ? fixResult.fixed
                              : ''}
                        </Text>
                        <Stack dir="row" gap={2}>
                          <Button
                            variant="ghost"
                            type="button"
                            onClick={() => setFixing(null)}
                            data-testid="talk-fix-cancel"
                          >
                            cancel
                          </Button>
                          <Button
                            variant="secondary"
                            type="submit"
                            disabled={!fixReady}
                            data-testid="talk-fix-apply"
                          >
                            teach flow
                          </Button>
                        </Stack>
                      </Stack>
                    </Stack>
                  ) : null}
                </TalkHistoryRow>
              ))}
            </PlainList>
          ) : null}
          {history.length ? null : (
            <EmptyState
              title={
                historyFailed ? "couldn't load history" : 'nothing dictated yet'
              }
              {...(historyFailed
                ? {
                    ...(initialHistoryMiss && error
                      ? { description: error.next }
                      : {}),
                    action: (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setHistoryTry((n) => n + 1)}
                        data-testid="talk-history-retry"
                      >
                        try again
                      </Button>
                    ),
                  }
                : {})}
            />
          )}
        </SettingsSection>
        <SnippetsSection snippets={snippets} onSave={onSaveSnippets} />
        <SettingsSection
          title="dictionary"
          description="names and words flow should always spell your way."
          data-testid="talk-dictionary"
        >
          <Stack as="form" dir="row" gap={2} onSubmit={addTerm}>
            <Input
              aria-label="add a word"
              placeholder="qrtz = cue arts"
              value={draft}
              maxLength={200}
              onChange={(e) => setDraft(e.target.value)}
              data-testid="talk-term-input"
            />
            <Button
              variant="secondary"
              type="submit"
              disabled={!dictLoaded || !parseTerm(draft)}
              data-testid="talk-term-add"
            >
              add
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => setImporting((v) => !v)}
              data-testid="talk-term-import"
            >
              {importing ? 'cancel' : 'import a list'}
            </Button>
          </Stack>
          {importing ? (
            <Stack gap={2} data-testid="talk-import">
              <TextArea
                aria-label="paste words"
                placeholder={
                  'paste your words, one per line:\nqrtz = cue arts\ncue arts -> qrtz\nparakeet'
                }
                value={pasted}
                rows={6}
                onChange={(e) => setPasted(e.target.value)}
                data-testid="talk-import-text"
              />
              <Stack dir="row" gap={2} align="center" justify="between">
                <Text variant="caption" muted data-testid="talk-import-summary">
                  {preview
                    ? importSummary(preview)
                    : 'written = heard, heard -> written, or plain words'}
                </Text>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={
                    !dictLoaded ||
                    !preview ||
                    (!preview.added && !preview.updated)
                  }
                  onClick={applyImport}
                  data-testid="talk-import-apply"
                >
                  add to dictionary
                </Button>
              </Stack>
            </Stack>
          ) : null}
          {dict.length ? (
            <TermList>
              {dict.map((d) => (
                <DictionaryTerm
                  key={d.term}
                  term={d.term}
                  aliases={d.aliases}
                  onRemove={() =>
                    saveDict(dict.filter((x) => x.term !== d.term))
                  }
                />
              ))}
            </TermList>
          ) : null}
        </SettingsSection>
      </SpeechRequired>
    </Page>
  );
}
