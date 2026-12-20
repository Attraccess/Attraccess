// A list of cards to pick one or several items from; the selection shows as the card's border
// FEATURE: one standard control for lists whose purpose is to select items
import { cn, ListBox, ListBoxItem, type Selection } from '@heroui/react';
import type { SelectableCardListProps } from './types';

// Unselected: the normal border. Selected: accent border and a light accent background, readable in light and dark.
// A disabled card is muted by the ListBox item's own disabled style.
// shrink-0: in a scrolling list the flex column would otherwise squash the cards to the ListBox item's minimum height.
const CARD_CLASS_NAME =
  'shrink-0 flex-col items-stretch gap-1 rounded-2xl border-2 border-separator p-3 ' +
  'data-[selected=true]:border-accent data-[selected=true]:bg-accent-soft ' +
  'data-[selected=true]:hover:bg-accent-soft-hover';

/**
 * Cards to select one item (`selectionMode="single"`, `selectedId`) or several (`"multiple"`, `selectedIds`), controlled
 * by the caller. A click or tap anywhere on a card selects it; there is no radio or checkbox, the selected card has an
 * accent border. Built on a react-aria ListBox: arrow keys move between cards, Space or Enter select, Tab leaves the
 * list, and the selection is exposed as `aria-selected`.
 *
 * Single mode keeps one card selected once chosen (`allowEmptySelection` lets a second click clear it); multiple mode
 * toggles a card per click. Use it for a list whose purpose is picking, not for lists of items to open or manage (those
 * are a `DataTable`).
 */
export function SelectableCardList<T>(props: Readonly<SelectableCardListProps<T>>) {
  const { items, getItemId, renderItem, isItemDisabled, getItemTextValue, getItemDataCy, maxHeight, className } = props;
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
      className={cn('flex flex-col gap-2', maxHeight !== undefined && 'overflow-y-auto', className)}
      style={maxHeight === undefined ? undefined : { maxHeight }}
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
