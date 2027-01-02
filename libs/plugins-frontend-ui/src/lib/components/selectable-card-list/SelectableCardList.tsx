// A grid of cards to pick one or several items from; the selection shows as the card's border
// FEATURE: one standard control for grids whose purpose is to select items
import { cn, ListBox, ListBoxItem, type Selection } from '@heroui/react';
import type { SelectableCardListProps } from './types';

// Unselected: the normal border. Selected: accent border and a light accent background, readable in light and dark.
// A disabled card is muted by the ListBox item's own disabled style.
// min-w-0: long text wraps instead of widening a column.
// m-0: the ListBox item adds a top margin to every item after the first, which would push the cards of a grid's first
// row (but its first card) 4 px down and make them shorter than the first card.
// transform-none: the ListBox item shrinks while pressed; up and down find the card of the next row by its exact
// position, so a card still shrinking from a press would make them miss it.
const CARD_CLASS_NAME =
  'm-0 min-w-0 flex-col items-stretch gap-1 rounded-2xl border-2 border-separator p-3 ' +
  'active:transform-none data-[pressed=true]:transform-none ' +
  'data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft ' +
  'data-[selected=true]:hover:bg-accent-soft-hover';

/** The narrowest a card gets before the grid drops a column: two columns from about 30 rem, one on a phone. */
const DEFAULT_MIN_CARD_WIDTH = '14rem';

/**
 * A responsive grid of cards to select one item (`selectionMode="single"`, `selectedId`) or several (`"multiple"`,
 * `selectedIds`), controlled by the caller. A click or tap anywhere on a card selects it; there is no radio or checkbox,
 * the selected card has an accent border. The cards fill the width in as many columns as fit (`minCardWidth` each, one
 * on a narrow screen), all of a row equally high. Built on a react-aria ListBox in grid layout: arrow keys move between
 * cards (left and right along a row, up and down between rows), Space or Enter select, Tab leaves the grid, and the
 * selection is exposed as `aria-selected`.
 *
 * Single mode keeps one card selected once chosen (`allowEmptySelection` lets a second click clear it); multiple mode
 * toggles a card per click. Use it for choices whose purpose is picking, not for lists of items to open or manage (those
 * are a `DataTable`).
 */
export function SelectableCardList<T>(props: Readonly<SelectableCardListProps<T>>) {
  const { items, getItemId, renderItem, isItemDisabled, getItemTextValue, getItemDataCy, maxHeight, className } = props;
  const minCardWidth = props.minCardWidth ?? DEFAULT_MIN_CARD_WIDTH;
  const selectedKeys: ReadonlySet<string> =
    props.selectionMode === 'single' ? new Set(props.selectedId === null ? [] : [props.selectedId]) : props.selectedIds;
  const disabledKeys = new Set(items.filter((item) => isItemDisabled?.(item)).map(getItemId));

  const onSelectionChange = (selection: Selection) => {
    // 'all' (Ctrl/Cmd+A) means every card that can be selected, as in react-aria: never a disabled one.
    const ids =
      selection === 'all'
        ? new Set(items.map(getItemId).filter((id) => !disabledKeys.has(id)))
        : new Set([...selection].map(String));
    if (props.selectionMode === 'multiple') props.onSelectionChange(ids);
    else props.onSelectionChange([...ids][0] ?? null);
  };

  return (
    <ListBox
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      data-cy={props['data-cy']}
      selectionMode={props.selectionMode}
      selectedKeys={selectedKeys}
      onSelectionChange={onSelectionChange}
      disabledKeys={disabledKeys}
      disallowEmptySelection={props.selectionMode === 'single' && !props.allowEmptySelection}
      escapeKeyBehavior={props.selectionMode === 'multiple' ? props.escapeKeyBehavior : undefined}
      layout="grid"
      // auto-rows-max: with a limited height, grid rows would otherwise shrink below their cards, which then overlap.
      className={cn('grid gap-2', maxHeight !== undefined && 'auto-rows-max overflow-y-auto', className)}
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minCardWidth}), 1fr))`,
        ...(maxHeight === undefined ? {} : { maxHeight }),
      }}
    >
      {items.map((item) => {
        const id = getItemId(item);
        const isDisabled = disabledKeys.has(id);
        const isSelected = selectedKeys.has(id);
        return (
          <ListBoxItem
            key={id}
            id={id}
            textValue={getItemTextValue?.(item) ?? id}
            className={CARD_CLASS_NAME}
            data-cy={getItemDataCy?.(item)}
          >
            {renderItem(item, { isSelected, isDisabled })}
          </ListBoxItem>
        );
      })}
    </ListBox>
  );
}
