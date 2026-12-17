import { tokens } from './tokens';
import type { ReactNode } from 'react';
import { Badge, type BadgeTone } from './Badge';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { Tooltip } from './Overlay';
import { DragStrip, Page } from './Layout';
import { Heading } from './Heading';
import { Spinner } from './Spinner';
import { Text } from './Text';
import { useTheme } from './theme';
import { typeStyle } from './tokens';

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

/** QRT-385: where one setup moment stands. `done` turns the glyph into a check. */
export type SetupStepState = 'todo' | 'active' | 'done';

/**
 * QRT-385: one moment of the first-run setup. Icon-first: a large glyph (a progress ring around it while a
 * download is running), a 1–3 word label, and at most one button. When it's done the glyph becomes a check.
 * Longer "why" and consent copy lives on the optional info tooltip, not on the page.
 */
export function SetupMoment({
  icon,
  label,
  state = 'active',
  progress,
  info,
  action,
  waiting,
  children,
  'data-testid': testId,
  askId,
  labelTestId,
  glyphTestId,
  showInfo,
}: {
  /** The moment's glyph. Ignored once `state` is `done` (a check takes its place). */
  icon: IconName | ReactNode;
  /** 1–3 words under the glyph. */
  label: string;
  state?: SetupStepState;
  /** 0..1 draws a determinate ring around the glyph; true draws an indeterminate one. */
  progress?: number | true | null;
  /** Longer why / consent, shown on the info mark next to the label. */
  info?: string;
  action?: ReactNode;
  /** Replaces the button while the step is waiting on macOS (the moment moves on by itself). */
  waiting?: string | null;
  children?: ReactNode;
  'data-testid'?: string;
  /** Prefix for the waiting status and the info button (`${askId}-waiting`, `${askId}-info`). Defaults to data-testid. */
  askId?: string;
  /** data-testid on the visible label (the try-it's 'hold fn', etc.). */
  labelTestId?: string;
  /** data-testid on the glyph (the try-it's keys). */
  glyphTestId?: string;
  /** Show the info button next to the label (consent). Other why-text uses the card's tooltip. */
  showInfo?: boolean;
}) {
  const t = useTheme();
  const done = state === 'done';
  const ids = askId ?? testId;
  const size = tokens.icon.moment;
  const stroke = tokens.icon.stroke;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ring =
    !done && progress != null
      ? (() => {
          const known = typeof progress === 'number';
          const pct = known ? Math.max(0, Math.min(1, progress)) : 0.25;
          return (
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              aria-hidden
              style={{
                position: 'absolute',
                inset: 0,
                ...(known
                  ? undefined
                  : { animation: `q-spin ${t.motion.spin} linear infinite` }),
              }}
            >
              <circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={t.color.border}
                strokeWidth={stroke}
              />
              <circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={t.color.primary}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={`${c}`}
                strokeDashoffset={c * (1 - pct)}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              />
            </svg>
          );
        })()
      : null;
  return (
    <section
      data-testid={testId}
      data-state={state}
      aria-label={label}
      title={info}
      style={{
        display: 'grid',
        justifyItems: 'center',
        gap: t.space[4],
        padding: t.space[6],
        borderRadius: t.radius.lg,
        border: `${tokens.border.hairline} solid ${state === 'active' ? t.color.borderStrong : t.color.border}`,
        background: t.color.card,
        boxShadow: state === 'active' ? t.shadow.raised : t.shadow.card,
        minWidth: 0,
      }}
    >
      <span
        aria-hidden={!glyphTestId}
        data-testid={glyphTestId}
        style={{
          position: 'relative',
          // QRT-460: at least the glyph's size, and as wide as a key cap ("⌥⌘ left") that is wider, so the cap
          // stays centred instead of spilling out of a 48px box to the right.
          minWidth: size,
          height: size,
          display: 'grid',
          placeItems: 'center',
          color: done ? t.color.primary : t.color.text,
        }}
      >
        {ring}
        {done ? (
          <Icon name="check" size="2xl" />
        ) : typeof icon === 'string' ? (
          <Icon name={icon as IconName} size="2xl" />
        ) : (
          icon
        )}
      </span>
      {/* QRT-460: label in the middle column, the info mark in the right one, so the label is centred on the card
          like every other moment's and the mark hangs off its end instead of pulling it left. */}
      <span
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
          alignItems: 'center',
          columnGap: t.space[1],
          justifySelf: 'stretch',
          minWidth: 0,
        }}
      >
        <Heading
          level={2}
          variant="h3"
          data-testid={labelTestId}
          style={{ gridColumn: 2 }}
        >
          {label}
        </Heading>
        {info && showInfo ? (
          <span style={{ justifySelf: 'start', display: 'inline-flex' }}>
            <Tooltip label={info}>
              <button
                type="button"
                aria-label="info"
                title={info}
                data-testid={ids ? `${ids}-info` : undefined}
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  padding: 0,
                  margin: 0,
                  border: 'none',
                  background: 'transparent',
                  color: t.color.textMuted,
                  cursor: 'pointer',
                }}
              >
                <Icon name="info" size="xs" />
              </button>
            </Tooltip>
          </span>
        ) : null}
      </span>
      {waiting ? (
        <span
          role="status"
          data-testid={ids ? `${ids}-waiting` : undefined}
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
      {children}
    </section>
  );
}

/** QRT-384/385: a key or shortcut the user presses ("fn", "⌥⌘ left"), set off from the sentence around it. */
export function Keys({
  children,
  size = 'md',
}: {
  children: ReactNode;
  /** `lg` is the first-run try-it's glyph. */
  size?: 'md' | 'lg';
}) {
  const t = useTheme();
  const lg = size === 'lg';
  return (
    <kbd
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: lg ? `${t.space[2]} ${t.space[3]}` : `0 ${t.space[2]}`,
        margin: lg ? 0 : `0 ${t.space[0.5]}`,
        minHeight: lg ? t.space[8] : undefined,
        borderRadius: t.radius.sm,
        border: `${tokens.border.hairline} solid ${t.color.borderStrong}`,
        background: t.color.accent,
        color: t.color.text,
        boxShadow: t.shadow.card,
        whiteSpace: 'nowrap',
        ...(lg ? typeStyle('h3', t) : null),
      }}
    >
      {children}
    </kbd>
  );
}
