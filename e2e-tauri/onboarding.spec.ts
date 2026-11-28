import { openQrtz } from './nav';
import { expect, test, type Page } from '@playwright/test';
import { axe } from './axe';

// ADR 0184, QRT-384: the first-run setup (flow then snap, and system audio with nano installed) before the qrtz page,
// against the mocked backend. Also the qrtz page's app rows under axe (each row's "details" button is named by
// the row's visible text, WCAG 2.5.3).

const invoke = (
  page: Page,
  subApp: string,
  channel: string,
  payload?: unknown,
) =>
  page.evaluate(
    ([subApp, channel, payload]) =>
      window.qrtzTransport!.invoke({
        v: 1,
        id: `t-${Math.random()}`,
        channel: channel as string,
        version: 1,
        subApp: subApp as string,
        payload,
      }),
    [subApp, channel, payload] as const,
  ) as Promise<{
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code: string };
  }>;

const calls = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as {
        __qrtzMock: { calls: { channel: string; subApp: string }[] };
      }
    ).__qrtzMock.calls.map((c) => c.channel),
  );

async function clean(page: Page, name: string) {
  if (test.info().project.name !== 'chromium') return;
  expect(await axe(page, name)).toEqual([]);
}

test('first launch: one setup screen, flow then snap, each moving on by itself; reopened from qrtz settings', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(
    '/?dev=1&onboarding=1&mockPerms=denied&mockSpeech=missing&mockSpeed=60',
  );
  const ob = page.getByTestId('onboarding');
  await expect(ob).toBeVisible();
  // Before the qrtz page: no sidebar, no app view.
  await expect(page.getByTestId('nav-apps')).toHaveCount(0);
  await expect(ob.getByRole('heading', { level: 1 })).toHaveText('set up qrtz');
  await expect(page.getByTestId('setup-flow')).toHaveAttribute(
    'data-state',
    'active',
  );
  await expect(page.getByTestId('setup-snap')).toHaveAttribute(
    'data-state',
    'todo',
  );
  // nano's system audio row (dev build, nano installed) sits below the steps.
  await expect(
    page.getByTestId('onboarding-perm-screen-recording-state'),
  ).toHaveText('not granted');
  // All text lowercase, no sideways scroll.
  const text = await ob.innerText();
  expect(text).toBe(text.toLowerCase());
  expect(
    await page.evaluate(() => {
      const m = document.querySelector('[data-scroll-root]')!;
      return m.scrollWidth <= m.clientWidth;
    }),
  ).toBe(true);
  await clean(page, 'onboarding');
  // Opening the screen downloads nothing and asks nothing.
  let seen = await calls(page);
  for (const ch of ['speech:download', 'permissions:request', 'packages:apply'])
    expect(seen, ch).not.toContain(ch);

  // One press: the model starts downloading (as flow) and macOS asks for the microphone (the mock grants).
  await page.getByTestId('setup-flow-start').click();
  await expect(page.getByTestId('setup-flow-ax')).toBeVisible();
  await expect(page.getByTestId('setup-flow-model')).toBeVisible();
  const mine = await page.evaluate(() =>
    (
      window as unknown as {
        __qrtzMock: { calls: { channel: string; subApp: string }[] };
      }
    ).__qrtzMock.calls.filter(
      (c) =>
        c.channel === 'speech:download' || c.channel === 'permissions:request',
    ),
  );
  expect(mine).toEqual([
    { channel: 'speech:download', subApp: 'talk' },
    { channel: 'permissions:request', subApp: 'shell' },
  ]);
  // Accessibility: the step moves on by itself once it's granted.
  await page.getByTestId('setup-flow-ax-allow').click();
  // Snap opens as soon as flow's permissions are through, while the model is still coming.
  await expect(page.getByTestId('setup-snap-try')).toContainText('⌥⌘ left');
  // The download finishes in the background: try it.
  await expect(page.getByTestId('setup-flow-try')).toContainText('hold fn', {
    timeout: 15_000,
  });
  await expect(page.getByTestId('setup-flow-try-box')).toBeFocused();
  await clean(page, 'onboarding-try');
  // A dictation lands: the step ticks itself off.
  await page.evaluate(() =>
    (
      window as unknown as {
        __qrtzMock: { emit: (e: string, p: unknown) => void };
      }
    ).__qrtzMock.emit('talk:state', {
      phase: 'idle',
      text: '',
      partial: '',
      level: 0,
      last: {
        id: 'x',
        at: Date.now() + 1000,
        raw: 'hello',
        text: 'hello',
        cleanup: 'rules',
        engine: 'on-device',
        failover: false,
        insert: 'paste',
        inserted: true,
        durationMs: 900,
        latency: { insertedMs: 300 },
      },
    }),
  );
  await expect(page.getByTestId('setup-flow')).toHaveAttribute(
    'data-state',
    'done',
  );
  // Snap resizes this window: its step ticks itself off too.
  await page.setViewportSize({ width: 700, height: 700 });
  await expect(page.getByTestId('setup-snap')).toHaveAttribute(
    'data-state',
    'done',
  );
  await expect(page.getByTestId('onboarding-continue')).toHaveText('open qrtz');

  // A renderer can't mark onboarding done through config: only the host writes it.
  const forged = await invoke(page, 'settings', 'config:set', {
    patch: { onboarding: { done: true } },
  });
  expect(forged.ok).toBe(false);
  expect(forged.error?.code).toBe('E_VALIDATION');

  await page.getByTestId('onboarding-continue').click();
  await expect(ob).toHaveCount(0);
  await expect(page.getByTestId('nav-apps')).toBeVisible();
  // QRT-269: the default page is the top sidebar app (echo), not the apps page.
  await expect(page).toHaveURL(/#\/talk$/);
  await expect(page.locator('[data-subapp="talk"]')).toBeVisible();
  const cfg = await invoke(page, 'settings', 'config:get');
  expect(cfg.data?.onboarding).toEqual({ done: true });

  // qrtz settings → permissions reopens it; finish later goes back to settings.
  await page.getByTestId('nav-opts').click();
  await expect(page.getByTestId('permissions-note')).toContainText(
    'system audio',
  );
  await page.getByTestId('onboarding-reopen').click();
  await expect(page.getByTestId('onboarding')).toBeVisible();
  // Everything granted and the model here: flow is straight at try it.
  await expect(page.getByTestId('setup-flow-try')).toBeVisible();
  await page.getByTestId('onboarding-continue').click();
  await expect(page.getByTestId('onboarding')).toHaveCount(0);
  await expect(page.getByTestId('settings')).toBeVisible();
  seen = await calls(page);
  expect(seen.filter((c) => c === 'speech:download')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('without nano installed, the setup and settings never list system audio (ADR 0184 amendment)', async ({
  page,
}) => {
  await page.goto(
    '/?dev=1&onboarding=1&mockPerms=denied&mockSpeech=missing&mockNano=missing',
  );
  const ob = page.getByTestId('onboarding');
  await expect(ob).toBeVisible();
  await expect(page.getByTestId('setup-flow-start')).toBeVisible();
  await expect(
    page.getByTestId('onboarding-perm-screen-recording-state'),
  ).toHaveCount(0);
  await expect(ob).not.toContainText('system audio');
  await clean(page, 'onboarding-no-nano');
  await page.getByTestId('onboarding-continue').click();
  await expect(ob).toHaveCount(0);
  await page.getByTestId('nav-opts').click();
  const note = page.getByTestId('permissions-note');
  await expect(note).toContainText('microphone and accessibility');
  await expect(note).not.toContainText('system audio');
  // Reopened: still no system audio row.
  await page.getByTestId('onboarding-reopen').click();
  await expect(page.getByTestId('setup-flow')).toBeVisible();
  await expect(
    page.getByTestId('onboarding-perm-screen-recording-state'),
  ).toHaveCount(0);
  const seen = await calls(page);
  expect(seen).not.toContain('permissions:request');
});

test('after onboarding qrtz opens on the top sidebar app; the apps page rows pass axe', async ({
  page,
}) => {
  await page.goto('/?dev=1');
  await expect(page.getByTestId('onboarding')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/talk$/);
  await openQrtz(page);
  const rows = page.locator('[data-app-row]');
  await expect(rows.first()).toBeVisible();
  // Each row's details button is named by what the row shows.
  const echo = page.getByTestId('app-open-echo');
  const name = await echo.evaluate((b) => b.getAttribute('aria-label'));
  expect(name).toBeNull();
  await expect(echo).toHaveAccessibleName(/^flow .* details$/);
  await clean(page, 'qrtz-page');
});
