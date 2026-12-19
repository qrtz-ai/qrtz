import type { ReactNode } from 'react';
import { useTheme } from './theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

/** Quiet centered placeholder: optional glyph, one short title, an optional caption, optional action. */
export function EmptyState({
  title,
  description,
  action,
  icon,
  fill,
}: {
  title: string;
  /** A quieter line under the title (a load error's reason, beside try again). */
  description?: string;
  action?: ReactNode;
  icon?: IconName;
  /** A detail pane with nothing selected: centre it in the pane's height (about half the window), like Mail's
   * "no message selected", instead of near the pane's top. */
  fill?: boolean;
}) {
  const t = useTheme();
  return (
    <div
      data-testid="empty-state"
      style={{
        display: 'grid',
        justifyItems: 'center',
        textAlign: 'center',
        gap: t.space[3],
        padding: t.space[12],
        ...(fill ? { minHeight: '50vh', alignContent: 'center' } : null),
      }}
    >
      {icon ? <Icon name={icon} size="xl" tone="muted" /> : null}
      <Text muted>{title.toLowerCase()}</Text>
      {description ? (
        <Text variant="caption" muted>
          {description.toLowerCase()}
        </Text>
      ) : null}
      {action}
    </div>
  );
}
