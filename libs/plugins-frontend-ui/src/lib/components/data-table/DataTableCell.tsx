// A data table cell whose plain links and buttons do not also open the cell's row
// FEATURE: clicking anywhere in a table row opens the item
import { TableCell } from '@heroui/react';
import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode } from 'react';

/**
 * Plain links and buttons, not react-aria ones: those stop their own events before they reach the row. A plain control
 * does not, so the row's press handling would open the row as well on its Enter or Space and on the click a keyboard or
 * screen reader sends it, and a link row would cancel the browser's own handling of a Cmd/Ctrl/Shift-click on a link.
 */
const NATIVE_CONTROL_SELECTOR = 'a[href]:not([data-react-aria-pressable]), button:not([data-react-aria-pressable])';

/** The keys that activate a link or button. Other keys, such as Tab, arrows and Escape, still reach the table. */
const ACTIVATION_KEYS = new Set(['Enter', ' ', 'Spacebar']);

function stopForNativeControl(event: MouseEvent | KeyboardEvent) {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest(NATIVE_CONTROL_SELECTOR);
  if (control && event.currentTarget.contains(control)) event.stopPropagation();
}

function stopActivationKeyForNativeControl(event: KeyboardEvent) {
  if (ACTIVATION_KEYS.has(event.key)) stopForNativeControl(event);
}

type Props = Omit<ComponentProps<typeof TableCell>, 'children'> & { children?: ReactNode };

/**
 * A `TableCell` for a data table row. A click, Enter or Space on a plain link or button in it runs that control (and
 * the browser's handling of it, such as opening a link in a new tab) without also opening the row. The default row
 * uses it for every cell; a `renderRow` row uses it for cells that hold plain links or buttons.
 *
 * react-aria's cell passes on mouse and pointer handlers but not key handlers, so the handlers sit on a
 * `display: contents` wrapper around the cell's content, which leaves the layout unchanged. Plain text, which holds no
 * control, is left as the cell's own text, so react-aria still reads it for typeahead on rows.
 */
export function DataTableCell({ children, ...props }: Readonly<Props>) {
  if (children === null || children === undefined || typeof children !== 'object') {
    return <TableCell {...props}>{children}</TableCell>;
  }
  return (
    <TableCell {...props}>
      <div
        className="contents"
        onClick={stopForNativeControl}
        onKeyDown={stopActivationKeyForNativeControl}
        onKeyUp={stopActivationKeyForNativeControl}
      >
        {children}
      </div>
    </TableCell>
  );
}
