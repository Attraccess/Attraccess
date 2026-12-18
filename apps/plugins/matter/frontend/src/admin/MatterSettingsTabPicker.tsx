import {
  ListBox,
  ListBoxItem,
  Select,
  SelectIndicator,
  SelectPopover,
  SelectTrigger,
  SelectValue,
} from '@heroui/react';

export interface MatterSettingsTabPickerProps {
  /** The visible tabs, in display order. */
  tabs: readonly { key: string; label: string }[];
  selectedKey: string;
  onSelect: (key: string) => void;
  'aria-label': string;
}

/**
 * The tabs of the plugin's Settings section as a picker, for screens below `sm` where six tabs (German ones above all)
 * do not fit in one row. The same fallback the shared `RoutedTabs` offers; that one follows the path, this section's tab
 * is a URL param of the host's Settings page.
 */
export function MatterSettingsTabPicker({
  tabs,
  selectedKey,
  onSelect,
  'aria-label': ariaLabel,
}: MatterSettingsTabPickerProps) {
  return (
    <Select
      aria-label={ariaLabel}
      value={selectedKey}
      onChange={(key) => {
        if (key !== null) onSelect(String(key));
      }}
      fullWidth
      data-cy="matter-tabs-mobile-picker"
    >
      <SelectTrigger>
        <SelectValue />
        <SelectIndicator />
      </SelectTrigger>
      <SelectPopover>
        <ListBox>
          {tabs.map((tab) => (
            <ListBoxItem key={tab.key} id={tab.key} textValue={tab.label} data-cy={`select-item-${tab.key}`}>
              {tab.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </SelectPopover>
    </Select>
  );
}
