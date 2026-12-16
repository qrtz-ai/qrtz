import { useId, useState, type ReactNode } from 'react';
import { ActionMenu } from './ActionMenu';
import { useTheme } from './theme';
import { transition, tokens } from './tokens';
import { Text } from './Text';
import { Icon } from './Icon';

/**
 * One dictation in the talk history: the text at full width and a quiet meta line. A click (or Enter/Space)
 * copies it; right-click (or Shift+F10 / the Menu key) opens an ActionMenu with copy and delete (and "fix a word"
 * when `onFix` is given, QRT-428). `children` render under the row, inside its list item (the fix panel).
 */
export function TalkHistoryRow({
  text,
  meta,
  flag,
  onCopy,
  onDelete,
  onFix,
  children,
}: {
  text: string;
  meta: ReactNode;
  /** Short warning shown in the meta line (e.g. "copied to clipboard"). */
  flag?: string;
  onCopy: () => void;
  onDelete: () => void;
  /** QRT-428: "fix a word" in the menu (correct a misheard word and teach flow the spelling). */
  onFix?: () => void;
  children?: ReactNode;
}) {
  const t = useTheme();
  const hint = useId();
  const [hover, setHover] = useState(false);
  return (
    // QRT-453: no hairline between rows. The rounded hover fill ran flush into the lines above and below it; the
    // rows' own padding separates them (text over a quiet meta line), like an Apple list.
    <li style={{ listStyle: 'none' }}>
      <ActionMenu
        label="entry actions"
        data-testid="talk-entry"
        actions={[
          { id: 'copy', label: 'copy', icon: 'copy', onSelect: onCopy },
          ...(onFix
            ? [
                {
                  id: 'fix',
                  label: 'fix a word',
                  icon: 'edit' as const,
                  onSelect: onFix,
                },
              ]
            : []),
          {
            id: 'delete',
            label: 'delete',
            icon: 'trash',
            danger: true,
            onSelect: onDelete,
          },
        ]}
      >
        <div
          role="button"
          tabIndex={0}
          aria-haspopup="menu"
          aria-describedby={hint}
          data-testid="talk-entry"
          onClick={onCopy}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onCopy();
            }
          }}
          style={{
            display: 'grid',
            gap: t.space[1],
            minWidth: 0,
            // QRT-433: a click copies, so the row answers the pointer like the apps page's rows: its inset is
            // pulled back out (negative margin) so the text stays on the column's edge and the fill bleeds into
            // the gutter.
            padding: `${t.space[3]} ${t.space[2]}`,
            margin: `0 -${t.space[2]}`,
            borderRadius: t.radius.md,
            background: hover ? t.color.surfaceHover : 'transparent',
            cursor: 'pointer',
            transition: transition('background', 'hover', t),
          }}
        >
          <Text data-testid="talk-entry-text">{text}</Text>
          <Text variant="caption" muted data-testid="talk-entry-meta">
            {meta}
            {flag ? ` · ${flag}` : ''}
          </Text>
          <span id={hint} hidden>
            click to copy, right-click for more
          </span>
        </div>
      </ActionMenu>
      {children}
    </li>
  );
}

/** Plain list container for TalkHistoryRow / DictionaryTerm. */
export function PlainList({
  children,
  label,
  'data-testid': testId,
}: {
  children: ReactNode;
  label: string;
  'data-testid'?: string;
}) {
  return (
    <ul
      aria-label={label}
      data-testid={testId}
      style={{ margin: 0, padding: 0, display: 'grid' }}
    >
      {children}
    </ul>
  );
}

/** A personal-dictionary term as a removable chip ("qrtz ← cue arts"). */
export function DictionaryTerm({
  term,
  aliases,
  onRemove,
}: {
  term: string;
  aliases: string[];
  onRemove: () => void;
}) {
  const t = useTheme();
  return (
    <li
      data-testid="talk-term"
      style={{
        listStyle: 'none',
        display: 'inline-flex',
        alignItems: 'center',
        gap: t.space[2],
        padding: `${tokens.space[0.5]} ${t.space[1]} ${tokens.space[0.5]} ${t.space[2]}`,
        border: `${tokens.border.hairline} solid ${t.color.border}`,
        borderRadius: t.radius.sm,
      }}
    >
      <Text variant="caption">{term}</Text>
      {aliases.length ? (
        <Text variant="caption" muted>
          {`← ${aliases.join(', ')}`}
        </Text>
      ) : null}
      <button
        type="button"
        aria-label={`remove ${term}`}
        onClick={onRemove}
        data-q-quiet=""
        style={{
          all: 'unset',
          cursor: 'pointer',
          display: 'inline-flex',
          borderRadius: t.radius.sm,
          color: t.color.textMuted,
          transition: transition('color', 'hover', t),
        }}
      >
        <Icon name="close" size="sm" />
      </button>
    </li>
  );
}

/**
 * QRT-426: one flow snippet: the cue you say, an arrow, and the saved text flow types (kept on its own lines), with a
 * remove button. Rows go in a PlainList.
 */
export function SnippetRow({
  say,
  text,
  onRemove,
}: {
  say: string;
  text: string;
  onRemove: () => void;
}) {
  const t = useTheme();
  return (
    <li
      data-testid="talk-snippet"
      style={{
        listStyle: 'none',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        alignItems: 'start',
        gap: t.space[2],
        padding: `${t.space[2]} 0`,
        borderBottom: `${tokens.border.hairline} solid ${t.color.border}`,
      }}
    >
      <span style={{ display: 'grid', gap: tokens.space[0.5], minWidth: 0 }}>
        <Text variant="caption">say “{say}”</Text>
        <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <Text variant="caption" muted>
            {text}
          </Text>
        </span>
      </span>
      <button
        type="button"
        aria-label={`remove snippet ${say}`}
        onClick={onRemove}
        data-q-quiet=""
        style={{
          all: 'unset',
          cursor: 'pointer',
          display: 'inline-flex',
          borderRadius: t.radius.sm,
          color: t.color.textMuted,
          transition: transition('color', 'hover', t),
        }}
      >
        <Icon name="close" size="sm" />
      </button>
    </li>
  );
}

/** Wrapping row of DictionaryTerm chips. */
export function TermList({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <ul
      aria-label="dictionary"
      style={{
        margin: 0,
        padding: 0,
        display: 'flex',
        flexWrap: 'wrap',
        gap: t.space[2],
      }}
    >
      {children}
    </ul>
  );
}
