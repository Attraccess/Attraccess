// Keeps the events of plain links and buttons in a data table cell from also opening the cell's row
// FEATURE: clicking anywhere in a table row opens the item
import type { KeyboardEvent, MouseEvent } from 'react';

/**
 * Plain links and buttons, not react-aria ones: those stop their own events before they reach the row. A plain control
 * does not, so the row's press handling would open the row as well on its Enter or Space and on the click a keyboard or
 * screen reader sends it, and a link row would cancel the browser's own handling of a Cmd/Ctrl/Shift-click on a link.
 */
const NATIVE_CONTROL_SELECTOR = 'a[href]:not([data-react-aria-pressable]), button:not([data-react-aria-pressable])';

function stopAtCellForNativeControl(event: MouseEvent | KeyboardEvent) {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest(NATIVE_CONTROL_SELECTOR);
  if (control && control !== event.currentTarget && event.currentTarget.contains(control)) event.stopPropagation();
}

/**
 * Props for a data table cell. A click, Enter or Space on a plain link or button in the cell runs that control (and the
 * browser's handling of it, such as opening a link in a new tab) without also opening the row. The default row uses
 * them on every cell; a `renderRow` row spreads them on cells that hold plain links or buttons.
 */
export const dataTableCellProps = {
  onClick: stopAtCellForNativeControl,
  onKeyDown: stopAtCellForNativeControl,
  onKeyUp: stopAtCellForNativeControl,
};
