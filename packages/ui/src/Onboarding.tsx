import { tokens } from './tokens';
import type { ReactNode } from 'react';
import { Badge, type BadgeTone } from './Badge';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { DragStrip, Page } from './Layout';
import { Heading } from './Heading';
import { Spinner } from './Spinner';
import { Text } from './Text';
import { useTheme } from './theme';

/**
 * ADR 0184: the first-run permissions onboarding's window. It takes the whole window (no sidebar: it shows before
 * the qrtz page), keeps the window drag strip, and holds one shared-geometry `Page` (880px column, 32px gutters,
 * 40px top, 24px between sections) whose first row is the step's heading and its actions. It scrolls vertically
 * only.
 */
export function OnboardingFrame({
  title,
  actions,
  children,
  'data-testid': testId,
}: {
  title: string;
  /** Right of the heading (skip). */
  actions?: ReactNode;
  children: ReactNode;
  'data-testid'?: string;
}) {
  const t = useTheme();
  return (
    <div
      style={{
        height: '100%',
        background: t.color.bg,
        overflow: 'hidden',
        display: 'grid',
      }}
    >
      <DragStrip />
      <main
        data-scroll-root=""
        data-testid={testId}
        style={{
          minWidth: 0,
          minHeight: 0,
          overflowX: 'hidden',
          overflowY: 'auto',
          overscrollBehavior: 'none',
          scrollbarGutter: 'stable',
        }}
      >
        <Page>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: t.space[2],
              minWidth: 0,
            }}
          >
            <Heading>{title}</Heading>
            {actions ? (
              <div
                style={{
                  marginLeft: 'auto',
                  display: 'flex',
                  alignItems: 'center',
                  gap: t.space[2],
                }}
              >
                {actions}
              </div>
            ) : null}
          </div>
          {children}
        </Page>
      </main>
    </div>
  );
}

/** What a permission row says about its grant. */
export type PermissionSetupState =
  | 'granted'
  | 'not-granted'
  | 'needs-restart'
  | 'checking'
  | 'not-needed';

const STATE: Record<PermissionSetupState, { text: string; tone: BadgeTone }> = {
  granted: { text: 'granted', tone: 'success' },
  'not-granted': { text: 'not granted', tone: 'warning' },
  'needs-restart': { text: 'needs restart', tone: 'warning' },
  checking: { text: 'checking…', tone: 'neutral' },
  'not-needed': { text: 'not needed', tone: 'neutral' },
};

/** The permission rows of the onboarding, one per line. */
export function PermissionSetupList({
  children,
  'aria-label': label,
}: {
  children: ReactNode;
  'aria-label'?: string;
}) {
  const t = useTheme();
  return (
    <ul
      aria-label={label}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'grid',
        gap: t.space[2],
        minWidth: 0,
      }}
    >
      {children}
    </ul>
  );
}

/**
 * One permission in the onboarding: its glyph, name and what qrtz uses it for, the live state, and its actions.
 * "allow" asks macOS (the real system prompt, or System Settings at the pane when macOS has no prompt for it);
 * "settings" opens the pane; "restart qrtz" is for a grant a running qrtz only sees after a relaunch. Each
 * button's accessible name contains its visible text plus the permission (WCAG 2.5.3).
 */
export function PermissionSetupRow({
  id,
  icon,
  label,
  reason,
  state,
  onAllow,
  onOpenSettings,
  onRestart,
}: {
  id: string;
  icon: IconName;
  label: string;
  reason: string;
  state: PermissionSetupState;
  onAllow?: () => void;
  onOpenSettings?: () => void;
  onRestart?: () => void;
}) {
  const t = useTheme();
  const s = STATE[state];
  const name = label.toLowerCase();
  return (
    <li
      data-testid={`onboarding-perm-${id}`}
      data-state={state}
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr) auto',
        alignItems: 'center',
        columnGap: t.space[3],
        rowGap: t.space[2],
        minHeight: tokens.size.row.lg,
        padding: `${t.space[2]} ${t.space[3]}`,
        borderRadius: t.radius.md,
        border: `${tokens.border.hairline} solid ${t.color.border}`,
        minWidth: 0,
      }}
    >
      <Icon name={icon} tone="muted" />
      <span style={{ display: 'grid', gap: 0, minWidth: 0 }}>
        <Text truncate>{name}</Text>
        <Text variant="caption" muted>
          {reason.toLowerCase()}
        </Text>
      </span>
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          flexWrap: 'wrap',
          gap: t.space[2],
          minWidth: 0,
        }}
      >
        <Badge
          tone={s.tone}
          role="status"
          data-testid={`onboarding-perm-${id}-state`}
        >
          {s.text}
        </Badge>
        {onAllow ? (
          <Button
            size="sm"
            variant="primary"
            onClick={onAllow}
            aria-label={`allow ${name}`}
            data-testid={`onboarding-perm-${id}-allow`}
          >
            allow
          </Button>
        ) : null}
        {onOpenSettings ? (
          <Button
            size="sm"
            variant="ghost"
            icon="open"
            onClick={onOpenSettings}
            aria-label={`${name} settings`}
            data-testid={`onboarding-perm-${id}-open`}
          >
            settings
          </Button>
        ) : null}
        {onRestart ? (
          <Button
            size="sm"
            variant="secondary"
            icon="restart"
            onClick={onRestart}
            data-testid={`onboarding-perm-${id}-restart`}
          >
            restart qrtz
          </Button>
        ) : null}
      </span>
    </li>
  );
}

/** QRT-384: where one setup step stands. `active` is the one the user is on; `done` shows its check. */
export type SetupStepState = 'todo' | 'active' | 'done';

/**
 * QRT-384: one step of the first-run setup (flow, snap): its number (a check once done), its name, a one-line
 * "what it does", and its body: the one thing to do now (a button, a waiting line or a try-it). A done step folds
 * to its header and its last line; the screen is one column of these.
 */
export function SetupStep({
  n,
  title,
  summary,
  state,
  children,
  'data-testid': testId,
}: {
  n: number;
  title: string;
  /** What the app does, one line under the title. */
  summary: string;
  state: SetupStepState;
  children?: ReactNode;
  'data-testid'?: string;
}) {
  const t = useTheme();
  const done = state === 'done';
  return (
    <section
      data-testid={testId}
      data-state={state}
      aria-label={title}
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        columnGap: t.space[3],
        rowGap: t.space[3],
        padding: t.space[5],
        borderRadius: t.radius.lg,
        border: `${tokens.border.hairline} solid ${state === 'active' ? t.color.borderStrong : t.color.border}`,
        background: t.color.card,
        boxShadow: state === 'active' ? t.shadow.raised : t.shadow.card,
        minWidth: 0,
      }}
    >
      <span
        aria-hidden
        style={{
          width: t.space[6],
          height: t.space[6],
          borderRadius: t.radius.full,
          display: 'grid',
          placeItems: 'center',
          background: done ? t.color.primary : 'transparent',
          color: done ? t.color.primaryText : t.color.textMuted,
          border: `${tokens.border.hairline} solid ${done ? t.color.primary : t.color.border}`,
        }}
      >
        {done ? (
          <Icon name="check" size="sm" />
        ) : (
          <Text variant="caption">{n}</Text>
        )}
      </span>
      <span style={{ display: 'grid', gap: t.space[0.5], minWidth: 0 }}>
        <Heading level={2} variant="h3">
          {title}
        </Heading>
        <Text variant="caption" muted>
          {summary.toLowerCase()}
        </Text>
      </span>
      {children ? (
        <div
          style={{
            gridColumn: '2',
            display: 'grid',
            gap: t.space[3],
            minWidth: 0,
          }}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** QRT-384: a key or shortcut the user presses ("fn", "⌥⌘ left"), set off from the sentence around it. */
export function Keys({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <kbd
      style={{
        display: 'inline-block',
        padding: `0 ${t.space[2]}`,
        margin: `0 ${t.space[0.5]}`,
        borderRadius: t.radius.sm,
        border: `${tokens.border.hairline} solid ${t.color.borderStrong}`,
        background: t.color.accent,
        color: t.color.text,
        boxShadow: t.shadow.card,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </kbd>
  );
}

/**
 * QRT-384: a step's one next thing: a sentence (why, or what to do) and at most one button. `waiting` shows a
 * spinner line instead of the button: the step moves on by itself when the live state changes.
 */
export function SetupAsk({
  text,
  action,
  waiting,
  'data-testid': testId,
}: {
  text: ReactNode;
  action?: ReactNode;
  waiting?: string | null;
  'data-testid'?: string;
}) {
  const t = useTheme();
  return (
    <div
      data-testid={testId}
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: t.space[3],
        minWidth: 0,
      }}
    >
      <Text style={{ flex: 1, minWidth: tokens.layout.cardMin }}>{text}</Text>
      {waiting ? (
        <span
          role="status"
          data-testid={testId ? `${testId}-waiting` : undefined}
          style={{ display: 'flex', alignItems: 'center', gap: t.space[2] }}
        >
          <Spinner size={tokens.icon.size.sm} />
          <Text variant="caption" muted>
            {waiting}
          </Text>
        </span>
      ) : (
        action
      )}
    </div>
  );
}
