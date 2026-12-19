// The props of a data table row: the caller's `rowProps`, its link from `getRowHref`, and the pointer cursor
// FEATURE: clicking anywhere in a table row opens the item
import { cn } from '@heroui/react';
import type { DataTableRowProps } from './types';

/** The attribute naming a row's link, read by the middle-click handler that opens it in a new tab. */
export const ROW_HREF_ATTRIBUTE = 'data-row-href';

const ACTIONABLE_ROW_CLASS = 'cursor-pointer';

/**
 * The props of a data table row. The default row uses them; a `renderRow` row spreads them on its own `TableRow` to
 * become a link (`dataTableRowProps(props, href)`) or to run an action (`dataTableRowProps({ onAction })`).
 *
 * A row with an `href` is a link; one with only `onAction` runs it. Either gets the pointer cursor (HeroUI already
 * shades a hovered row). react-aria runs both when a row has both, so `href` wins and `onAction` is dropped with a
 * warning in development.
 */
export function dataTableRowProps(
  rowProps: DataTableRowProps | undefined,
  href: string | undefined,
): DataTableRowProps {
  const { onAction, className, ...rest } = rowProps ?? {};
  if (href !== undefined && onAction && process.env.NODE_ENV !== 'production') {
    console.warn(
      `DataTable: a row has both an href from getRowHref (${href}) and rowProps.onAction; only the href is used.`,
    );
  }
  const action = href === undefined ? onAction : undefined;
  const extraClass = href !== undefined || action ? ACTIONABLE_ROW_CLASS : undefined;
  return {
    ...rest,
    ...(href !== undefined && { href, [ROW_HREF_ATTRIBUTE]: href }),
    onAction: action,
    className:
      typeof className === 'function'
        ? (values) => cn(className(values), extraClass)
        : cn(className, extraClass) || undefined,
  };
}
