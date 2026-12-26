import type { ReactNode } from 'react';

export interface SelectableCardState {
  isSelected: boolean;
  isDisabled: boolean;
}

interface SelectableCardListBaseProps<T> {
  items: readonly T[];
  /** A stable id per item; the value of the selection. */
  getItemId: (item: T) => string;
  /** The content of one card. The card draws its own border and background; do not add a radio or checkbox. */
  renderItem: (item: T, state: SelectableCardState) => ReactNode;
  /** Disabled cards look muted and cannot be selected. */
  isItemDisabled?: (item: T) => boolean;
  /** The text type-ahead matches; the item's id by default. */
  getItemTextValue?: (item: T) => string;
  /** A per-card `data-cy`. */
  getItemDataCy?: (item: T) => string | undefined;
  /** The list's `data-cy`. */
  'data-cy'?: string;
  /** Scrolls the grid inside this height (a CSS length, or pixels for a number). */
  maxHeight?: number | string;
  /** The narrowest a card gets (a CSS length, 14rem by default); the grid fits as many columns as that allows. */
  minCardWidth?: string;
  className?: string;
}

/** The list needs a name for assistive tech: a label, or the id of a visible heading. */
type SelectableCardListName =
  { 'aria-label': string; 'aria-labelledby'?: never } | { 'aria-label'?: never; 'aria-labelledby': string };

export interface SingleSelectableCardListProps<T> extends SelectableCardListBaseProps<T> {
  selectionMode: 'single';
  /** The selected item's id, or null for none. */
  selectedId: string | null;
  /** Clicking the selected card keeps it selected, unless `allowEmptySelection` is set, then it passes null. */
  onSelectionChange: (id: string | null) => void;
  allowEmptySelection?: boolean;
}

export interface MultipleSelectableCardListProps<T> extends SelectableCardListBaseProps<T> {
  selectionMode: 'multiple';
  /** The ids of the selected items. */
  selectedIds: ReadonlySet<string>;
  /** What Escape does in the grid; by default it clears the selection, as in react-aria. */
  escapeKeyBehavior?: 'clearSelection' | 'none';
  /** Clicking a card toggles it; receives the new selection. */
  onSelectionChange: (ids: Set<string>) => void;
}

export type SelectableCardListProps<T> = (SingleSelectableCardListProps<T> | MultipleSelectableCardListProps<T>) &
  SelectableCardListName;
