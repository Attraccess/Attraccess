// The parts the reader's screens are made of.
import type { ReaderUiButtonNode, ReaderUiNode } from '@attraccess/plugins-backend-sdk';
import { LINE_LENGTH, text, type Lang } from './texts';

export const button = (
  id: string,
  label: string,
  variant: ReaderUiButtonNode['variant'] = 'secondary',
  extra: Partial<ReaderUiButtonNode> = {},
): ReaderUiButtonNode => ({ t: 'button', id, text: label.slice(0, 48), variant, ...extra });

/** Readers cut at 48 characters; names often differ only at their end, so the middle goes. */
export const shortName = (name: string) => (name.length <= 48 ? name : `${name.slice(0, 29)}...${name.slice(-16)}`);

export const line = (value: string, style?: 'small' | 'large' | 'title'): ReaderUiNode => ({
  t: 'text',
  text: value.slice(0, LINE_LENGTH),
  ...(style ? { style } : {}),
});

export const column = (nodes: ReaderUiNode[]): ReaderUiNode => ({ t: 'col', gap: 8, c: nodes });

export const row = (nodes: ReaderUiNode[]): ReaderUiNode => ({ t: 'row', gap: 8, c: nodes });

/** Buttons in rows of `width`. */
export const grid = (cells: ReaderUiButtonNode[], width: number): ReaderUiNode[] =>
  Array.from({ length: Math.ceil(cells.length / width) }, (_, at) => row(cells.slice(at * width, (at + 1) * width)));

export interface Paged<T> {
  shown: T[];
  current: number;
  /** Previous and next; nothing when all fits on one page. */
  paging: ReaderUiNode[];
}

/** One page of a list. `id` is the action of the buttons that turn the page, with the page as their value. */
export function paged<T>(lang: Lang, id: string, items: readonly T[], page: number, perPage: number): Paged<T> {
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(Math.max(0, page), pages - 1);
  const turn = (label: 'previous' | 'next', to: number) =>
    button(id, text(lang, label), 'secondary', {
      value: Math.min(Math.max(0, to), pages - 1),
      disabled: to < 0 || to >= pages,
    });
  return {
    shown: items.slice(current * perPage, (current + 1) * perPage),
    current,
    paging: pages > 1 ? [row([turn('previous', current - 1), turn('next', current + 1)])] : [],
  };
}
