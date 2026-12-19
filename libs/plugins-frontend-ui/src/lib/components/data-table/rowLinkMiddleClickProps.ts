// Opens a data table row's link in a new tab on a middle click, which react-aria's press handling ignores
// FEATURE: clicking anywhere in a table row opens the item
import type { MouseEvent } from 'react';
import { ROW_HREF_ATTRIBUTE } from './dataTableRowProps';

const MIDDLE_BUTTON = 1;

/** Controls inside a cell that keep their own click; a middle click on one does not open the row. */
const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="link"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="menuitem"]',
  '[role="option"]',
].join(',');

function rowHrefOf(event: MouseEvent): string | undefined {
  if (event.button !== MIDDLE_BUTTON || !(event.target instanceof Element)) return undefined;
  const row = event.target.closest(`[${ROW_HREF_ATTRIBUTE}]`);
  if (!row) return undefined;
  const control = event.target.closest(INTERACTIVE_SELECTOR);
  if (control && control !== row && row.contains(control)) return undefined;
  return row.getAttribute(ROW_HREF_ATTRIBUTE) ?? undefined;
}

/**
 * Handlers for an element around the table. A middle click on a row with a link opens that link in a new tab, as it
 * would on an `<a>`; the mouse down is cancelled so the browser does not start auto-scrolling instead.
 */
export const rowLinkMiddleClickProps = {
  onMouseDown(event: MouseEvent) {
    if (rowHrefOf(event) !== undefined) event.preventDefault();
  },
  onAuxClick(event: MouseEvent) {
    const href = rowHrefOf(event);
    if (href === undefined) return;
    event.preventDefault();
    // A table nested in a cell of another one would otherwise open the same link again.
    event.stopPropagation();
    window.open(href, '_blank', 'noopener');
  },
};
